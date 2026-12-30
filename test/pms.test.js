import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { make } from './make.js';
import { parseGantt } from '../src/gantt.js';
import { compute, diff } from '../src/schedule.js';
import { parseDate } from '../src/dates.js';
import { createApp } from '../src/app.js';
import { createServer } from '../server.js';

const head = { H5: '시험 프로젝트', H6: '2027-01-03', L5: '2027-04-16' };
const at = (d, cells = {}) => compute(parseGantt(make({ ...head, ...cells })), parseDate(d));

test('양식 그대로면 엑셀 요약 탭과 같은 값이 나온다', () => {
  const r = at('2026-12-30');
  assert.equal(r.status, '시작 전'); assert.equal(r.daysLeft, 107); assert.equal(r.expectedEnd, '2027-04-07'); assert.equal(r.slip, -9);
  assert.equal(r.tasks.length, 21); assert.equal(r.counts['예정'], 21);
  assert.deepEqual(r.phases.map((p) => [p.name, p.start, p.end, p.remaining]), [['기획', '2027-01-03', '2027-01-14', 2], ['설계', '2027-01-15', '2027-01-28', 2], ['구현', '2027-01-29', '2027-03-26', 14], ['테스트', '2027-03-29', '2027-04-06', 2], ['배포', '2027-04-07', '2027-04-07', 1]]);
});
test('설정 시트의 휴일은 이름과 함께 나온다', () => {
  const p = at('2027-01-04');
  assert.deepEqual(p.holidays[0], { date: '2027-01-01', name: '신정' });
});
test('날짜가 지나면 엑셀을 다시 올리지 않아도 지연이 된다', () => {
  assert.equal(at('2027-01-03').status, '주의');
  const r = at('2027-01-10');
  assert.equal(r.status, '지연'); assert.equal(r.tasks[0].overdue, true); assert.ok(r.tasks[1].start > '2027-01-10');
});
test('소요 기간을 적으면 뒤 일정이 당겨진다', () => {
  assert.equal(at('2027-01-05', { G15: '완료', L15: 2 }).tasks[1].start, '2027-01-05');
});
test('S-커브의 오늘 값은 진행률과 같고 계획은 100%로 끝난다', () => {
  const r = at('2027-01-12', { G15: '완료', G16: '승인 요청' });
  const now = r.curve.find((c) => c.date === '2027-01-12');
  assert.equal(now.actual, r.actual); assert.equal(now.plan, r.plan); assert.equal(r.curve.at(-1).plan, 1); assert.equal(r.awaiting, 1);
  const seen = r.curve.filter((c) => c.actual !== null).map((c) => c.actual);
  assert.ok(seen.every((v, i) => !i || v >= seen[i - 1] - 1e-9));
});
// 담당(F) 왼쪽에 열을 하나 넣고 F열에 값을 쓴다.
const addColumn = (cells, added) => {
  const letters = (n) => (n > 26 ? String.fromCharCode(64 + Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
  const number = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  return make({ ...head, ...cells }, (xml) => xml.replace(/<c r="([A-Z]+)(\d+)"/g, (_, c, r) => `<c r="${number(c) >= 6 ? letters(number(c) + 1) : c}${r}"`)
    .replace(/<row r="(\d+)"[^>]*>/g, (row, r) => row + (added[r] ? `<c r="F${r}" t="inlineStr"><is><t>${added[r]}</t></is></c>` : '')));
};
test('추가한 열은 제목과 값이 그대로 웹에 나오고, 열만 추가해도 변경으로 잡힌다', () => {
  const file = addColumn({ F15: '담당자 2' }, { 13: '우선순위', 15: '높음' });
  const m = parseGantt(file);
  assert.equal(m.name, '시험 프로젝트'); assert.equal(m.rows[1].assignee, '담당자 2'); assert.equal(compute(m, parseDate('2026-12-30')).expectedEnd, '2027-04-07');
  assert.deepEqual(m.columns, ['우선순위']); assert.deepEqual(m.rows[1].extra, { 우선순위: '높음' });
  const d = diff(parseGantt(make({ ...head, F15: '담당자 2' })), m);
  assert.deepEqual(d.columns, { added: ['우선순위'], removed: [] }); assert.deepEqual(d.changed[0].fields, [{ label: '우선순위', from: '비어 있음', to: '높음' }]);
  const untitled = parseGantt(addColumn({}, { 15: '높음' }));
  assert.match(untitled.warnings[0], /열에 제목이 없어/);
});
test('빈 줄에 직접 쓴 작업도 일정에 넣고 알려준다', () => {
  const blank = Object.fromEntries('DEFGHIKL'.split('').map((c) => [`${c}24`, null]));
  const m = parseGantt(make({ ...head, ...blank, C24: '직접 쓴 작업', J24: 4, BV24: null }));
  const r = compute(m, parseDate('2026-12-30')), t = r.tasks.find((x) => x.name === '직접 쓴 작업');
  assert.equal(r.tasks.length, 21); assert.equal(t.group, '[기능 그룹 1]'); assert.equal(t.days, 4); assert.equal(t.state, '예정');
  assert.equal(r.tasks[r.tasks.indexOf(t) + 1].start > t.end, true);
  assert.equal(m.warnings.length, 1); assert.match(m.warnings[0], /24행/);
  const memo = parseGantt(make({ ...head, ...blank, C24: '메모', J24: null, BV24: null }));
  assert.equal(compute(memo, parseDate('2026-12-30')).tasks.length, 20); assert.match(memo.warnings[0], /작업으로 보지 않고/);
});
test('작업 순서만 바꿔도 변경으로 잡힌다', () => {
  const d = diff(parseGantt(make(head)), parseGantt(make({ ...head, C15: 'SRS 작성', C16: 'PRD 작성' })));
  assert.equal(d.order, true); assert.ok(d.count >= 1); assert.deepEqual([d.added, d.removed], [[], []]);
  assert.equal(diff(parseGantt(make(head)), parseGantt(make(head))).count, 0);
});
test('잘못된 파일은 이유를 알려준다', () => {
  assert.throws(() => parseGantt(Buffer.from('아님')), /열 수 없습니다/);
  assert.throws(() => parseGantt(make({})), /프로젝트명/);
  assert.throws(() => parseGantt(make({ ...head, L5: null })), /마감일/);
});
test('바뀐 작업만 골라낸다', () => {
  const d = diff(parseGantt(make(head)), parseGantt(make({ ...head, G15: '완료', C16: '새 이름' })));
  assert.deepEqual(d.changed, [{ key: '기획 > PRD 작성', fields: [{ label: '상태', from: '예정', to: '완료' }] }]);
  assert.deepEqual([d.added, d.removed], [['기획 > 새 이름'], ['기획 > SRS 작성']]);
});

test('로그인, 등록, 업데이트, 권한', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pms-'));
  const app = await createApp({ url: process.env.TEST_DATABASE_URL, dir, setupCode: 'open-sesame', now: () => parseDate('2027-01-05') });
  const server = createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await app.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (sid, method, path, body, headers = {}) => {
    const res = await fetch(url + path, { method, redirect: 'manual', headers: { 'x-requested-with': 'one-pms', cookie: sid ? `sid=${sid}` : '', ...headers }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) });
    const sidOut = /sid=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
    return { status: res.status, sid: sidOut, headers: res.headers, data: res.headers.get('content-type')?.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  assert.equal((await call(null, 'GET', '/dashboard')).status, 200);
  assert.equal((await call(null, 'GET', '/calendar')).status, 200);
  assert.equal((await call(null, 'GET', '/api/projects')).status, 401);
  assert.equal((await call(null, 'GET', '/..%2fserver.js')).status, 404);
  assert.equal((await call(null, 'POST', '/api/setup', { login: 'boss', name: '관리자', password: 'password-1' })).status, 403, '설치 코드가 없으면 못 만든다');
  assert.equal((await call(null, 'POST', '/api/setup', { code: 'open-sesame', login: 'boss', name: '관리자', password: 'short' })).status, 400);
  const admin = (await call(null, 'POST', '/api/setup', { code: 'open-sesame', login: 'boss', name: '관리자', password: 'password-1' })).sid;
  assert.ok(admin);
  assert.equal((await call(null, 'POST', '/api/setup', { code: 'open-sesame', login: 'evil', name: 'x', password: 'password-1' })).status, 409);
  assert.equal((await call(admin, 'POST', '/api/users', { login: 'member2', name: '담당자 2', password: 'password-2' })).status, 201);
  const member = (await call(null, 'POST', '/api/login', { login: 'member2', password: 'password-2' })).sid;
  assert.equal((await call(member, 'GET', '/api/users')).status, 403);

  const file = make(head), next = make({ ...head, G15: '완료' });
  assert.equal((await call(member, 'POST', '/api/projects', file, { 'x-requested-with': '' })).status, 403);
  assert.equal((await call(member, 'POST', '/api/projects', make({}))).status, 422);
  const { data: { id } } = await call(member, 'POST', '/api/projects', file, { 'x-filename': encodeURIComponent('일정.xlsx') });
  const path = `/api/projects/${id}`;
  const pre = await call(member, 'PUT', `${path}/file?preview`, next);
  assert.equal(pre.data.diff.count, 1);
  assert.equal((await call(member, 'GET', path)).data.actual, 0, '미리보기는 저장하지 않는다');
  assert.equal((await call(member, 'PUT', `${path}/file?version=${pre.data.version}`, next)).status, 200);
  assert.equal((await call(member, 'PUT', `${path}/file?version=${pre.data.version}`, file)).status, 409, '먼저 올린 내용을 덮어쓰지 않는다');
  const p = (await call(member, 'GET', path)).data;
  assert.equal(p.counts['완료'], 1); assert.equal(p.uploads.length, 2); assert.equal(p.uploads[0].user, '담당자 2');
  assert.deepEqual((await call(member, 'GET', `${path}/file`)).data, next);
  assert.deepEqual((await call(member, 'GET', `${path}/file?upload=${p.uploads[1].id}`)).data, file);
  assert.equal((await call(member, 'DELETE', path)).status, 403);
  assert.equal((await call(admin, 'DELETE', path)).status, 200);
  assert.equal((await call(member, 'GET', path)).status, 404);

  for (let i = 0; i < 10; i++) await call(null, 'POST', '/api/login', { login: 'member2', password: 'wrong' });
  assert.equal((await call(null, 'POST', '/api/login', { login: 'member2', password: 'password-2' })).status, 429);
  await call(member, 'POST', '/api/logout');
  assert.equal((await call(member, 'GET', '/api/projects')).status, 401);
});
