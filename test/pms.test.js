import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { make } from './make.js';
import { parseGantt } from '../src/gantt.js';
import { strFromU8, unzipSync } from 'fflate';
import { editGantt } from '../src/edit.js';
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
  // 구조가 그대로이고 이름만 새것이면 삭제와 추가가 아니라 이름 변경으로 본다.
  assert.deepEqual(d.changed, [{ key: 'SRS 작성', fields: [{ label: '작업 이름', from: 'SRS 작성', to: '새 이름' }] }, { key: '기획 > PRD 작성', fields: [{ label: '상태', from: '예정', to: '완료' }] }]);
  assert.deepEqual([d.added, d.removed], [[], []]);
});

const edit = (edits, cells = {}, file = make({ ...head, ...cells })) => { const out = editGantt(file, edits); return { file: out, model: parseGantt(out), p: compute(parseGantt(out), parseDate('2027-01-04')), xml: strFromU8(unzipSync(new Uint8Array(out))['xl/worksheets/sheet2.xml']) }; };

test('웹에서 고친 값이 엑셀에 들어가고 다시 읽힌다', () => {
  const { p, model } = edit({ project: { name: 'A & <B>', deadline: '2027-05-14' }, tasks: [{ row: 15, name: '요구 사항', assignee: '홍길동', status: '완료', actual: 3 }, { row: 16, start: '2027-01-20', duration: 2 }] });
  assert.deepEqual([p.name, p.deadline], ['A & <B>', '2027-05-14']);
  const [a, b] = p.tasks;
  assert.deepEqual([a.name, a.assignee, a.state, a.actual], ['요구 사항', '홍길동', '완료', 3]);
  assert.deepEqual([b.autoStart, b.start, b.end], [false, '2027-01-20', '2027-01-21']);
  assert.ok(model.people.includes('홍길동'), '새 담당자는 설정 시트 목록에도 들어간다');
});

test('시작일을 직접 정했다가 자동으로 되돌리면 처음과 같다', () => {
  const first = edit({ tasks: [{ row: 16, start: '2027-01-20' }] }), back = edit({ tasks: [{ row: 16, start: null }] }, {}, first.file);
  assert.deepEqual(back.model, parseGantt(make(head)));
});

test('작업, 기능 그룹, 단계를 넣고 빼도 수식이 깨지지 않는다', () => {
  const { p, xml } = edit({ add: [{ phase: 14, name: '추가 작업', duration: 3 }, { phase: 20, group: 22, name: '그룹 작업', duration: 2 }, { phase: null, newPhase: '교육', name: '교육 자료', duration: 1 }, { phase: 20, newGroup: '결제', name: '결제 연동', duration: 4 }], remove: [16, 18] });
  assert.equal(p.tasks.length, 21 + 4 - 2);
  assert.deepEqual(p.tasks.filter((t) => ['추가 작업', '그룹 작업', '교육 자료', '결제 연동'].includes(t.name)).map((t) => [t.phase, t.group, t.days]), [['기획', null, 3], ['구현', '[기능 그룹 1]', 2], ['구현', '결제', 4], ['교육', null, 1]]);
  assert.ok(!xml.includes('#REF!')); assert.deepEqual(p.warnings, []);
  assert.ok(xml.includes('$CC$14:$CC$47'), '합계 범위가 늘어난 행까지 덮는다');
  const cut = edit({ remove: [14] });
  assert.deepEqual([cut.p.phases[0].name, cut.p.tasks.length], ['설계', 19]); assert.ok(!cut.xml.includes('#REF!'));
});

test('작업을 다른 단계로 옮기면 적은 값을 그대로 가져간다', () => {
  const cells = { G15: '완료', G16: '진행 중', L16: 3 }, before = edit({}, cells), t = before.p.tasks.find((x) => x.row === 16);
  const { model, p, xml } = edit({ tasks: [{ row: 16, to: { phase: 20 }, assignee: '새 사람' }] }, cells), now = p.tasks.find((x) => x.name === t.name && x.phase === '구현');
  assert.ok(now && !p.tasks.some((x) => x.name === t.name && x.phase === t.phase));
  assert.deepEqual([now.input, now.duration, now.actual, now.criteria, now.output, now.assignee, now.autoStart], [t.input, t.duration, t.actual, t.criteria, t.output, '새 사람', t.autoStart]);
  assert.ok(!xml.includes('#REF!'));
  const d = diff(before.model, model);
  assert.deepEqual([d.added, d.removed, d.changed.find((c) => c.key === t.name).fields[0]], [[], [], { label: '단계', from: t.phase, to: '구현' }]);
  assert.equal(edit({ tasks: [{ row: 16, to: { phase: null, newPhase: '교육' } }] }, cells).p.phases.at(-1).name, '교육');
});

test('잘못된 편집은 이유를 알려준다', () => {
  for (const [e, why] of [[{ tasks: [{ row: 15, name: ' ' }] }, /작업 내용/], [{ tasks: [{ row: 15, duration: 0 }] }, /작업기간/], [{ tasks: [{ row: 14, name: 'x' }] }, /새로고침/], [{ tasks: [{ row: 18, status: '승인 요청' }] }, /승인/], [{ project: { deadline: '2020-01-01' } }, /마감일/], [{ remove: [14, 17, 20, 38, 41] }, /하나는/]])
    assert.throws(() => edit(e), why);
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

  // 웹 편집: 엑셀에 반영되고, 이어서 고친 것은 이력 한 줄로 모이고, 늦은 저장은 막는다.
  const save = (version, edits) => call(member, 'PATCH', path, { version, edits });
  const look = await call(member, 'PATCH', path, { version: p.version, edits: { add: [{ phase: 14, name: '끼운 작업', duration: 3 }] }, preview: true });
  assert.ok(look.data.moved > 0 && look.data.after.expectedEnd > look.data.before.expectedEnd);
  assert.equal((await call(member, 'GET', path)).data.version, p.version, '미리보기는 저장하지 않는다');
  const one = await save(p.version, { tasks: [{ row: 16, status: '완료' }] });
  assert.equal(one.status, 200); assert.equal(one.data.changed, true);
  assert.equal((await save(p.version, { tasks: [{ row: 16, status: '예정' }] })).status, 409);
  const mid = (await call(member, 'GET', path)).data;
  assert.equal((await save(mid.version, { tasks: [{ row: 18, assignee: '담당자 1' }] })).status, 200);
  const after = (await call(member, 'GET', path)).data;
  assert.equal(after.counts['완료'], 2); assert.equal(after.uploads.length, 3);
  assert.deepEqual([after.uploads[0].web, after.uploads[0].changes.changed.length, after.uploads[1].web], [true, 2, false]);
  const got = parseGantt((await call(member, 'GET', `${path}/file`)).data);
  assert.deepEqual([got.rows[2].status, got.rows[4].assignee], ['완료', '담당자 1']);
  assert.equal((await save(after.version, { tasks: [{ row: 16, status: '없는 상태' }] })).status, 422);
  assert.equal((await call(null, 'PATCH', path, { version: after.version, edits: {} })).status, 401);
  // 되돌리기: 방금 고친 것만 돌아가고, 다른 사람이나 지난 화면에서는 되돌리지 못한다.
  const redo = (who, body) => call(who, 'POST', `${path}/restore`, body), now = async () => (await call(member, 'GET', path)).data;
  assert.equal((await redo(admin, { version: after.version, undo: true })).status, 404);
  assert.equal((await redo(member, { version: p.version, undo: true })).status, 409);
  assert.equal((await redo(member, { version: after.version, undo: true })).status, 200);
  let back = await now();
  assert.deepEqual([back.counts['완료'], back.uploads.length, back.uploads[0].changes.changed.length], [2, 3, 1]);
  assert.equal((await redo(member, { version: back.version, undo: true })).status, 404);
  // 고친 것이 한 번뿐이면 되돌린 뒤 이력에도 남지 않는다.
  await call(admin, 'PATCH', path, { version: back.version, edits: { tasks: [{ row: 21, assignee: '새 사람' }] } });
  assert.equal((await redo(admin, { version: (await now()).version, undo: true })).status, 200);
  assert.equal((await now()).version, back.version);
  // 복원: 미리 보여주고, 새 이력으로 남는다.
  const first = back.uploads.at(-1).id;
  const seen = await redo(member, { version: back.version, upload: first, preview: true });
  assert.ok(seen.data.diff.count > 0); assert.equal((await now()).version, back.version);
  assert.equal((await redo(member, { version: back.version, upload: first })).status, 200);
  back = await now(); assert.deepEqual([back.uploads.length, back.uploads[0].web], [4, true]);
  assert.equal((await redo(member, { version: back.version, upload: first, preview: true })).data.diff.count, 0);
  assert.equal((await redo(member, { version: back.version, upload: 99999 })).status, 404);
  const made = await call(member, 'POST', '/api/projects/new', { name: '웹 프로젝트', start: '2027-02-01', deadline: '2027-06-30' });
  assert.equal(made.status, 201); assert.equal((await call(member, 'GET', `/api/projects/${made.data.id}`)).data.name, '웹 프로젝트');

  assert.equal((await call(member, 'DELETE', path)).status, 403);
  assert.equal((await call(admin, 'DELETE', path)).status, 200);
  assert.equal((await call(member, 'GET', path)).status, 404);

  for (let i = 0; i < 10; i++) await call(null, 'POST', '/api/login', { login: 'member2', password: 'wrong' });
  assert.equal((await call(null, 'POST', '/api/login', { login: 'member2', password: 'password-2' })).status, 429);
  await call(member, 'POST', '/api/logout');
  assert.equal((await call(member, 'GET', '/api/projects')).status, 401);
});

test('첨부한 산출물은 작업 이름과 순서가 바뀌거나 엑셀을 다시 올려도 같은 작업에 남는다', async (t) => {
  const app = await createApp({ now: () => parseDate('2027-01-10') }); t.after(() => app.close());
  const call = async (sid, method, path, data) => {
    const raw = data instanceof Uint8Array, r = await app.fetch(new Request(`http://x${path}`, { method, headers: { 'x-requested-with': 'one-pms', ...(sid ? { cookie: sid } : {}) }, body: data === undefined ? undefined : raw ? data : JSON.stringify(data) }), { path: path.split('?')[0], ip: '1' });
    const json = r.headers.get('content-type').includes('json');
    return { status: r.status, head: r.headers, sid: r.headers.get('set-cookie')?.split(';')[0], data: json ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const admin = (await call(null, 'POST', '/api/setup', { login: 'admin', name: '관리자', password: 'password-1' })).sid;
  for (const n of [1, 2]) await call(admin, 'POST', '/api/users', { login: `member${n}`, name: `담당 ${n}`, password: 'password-2' });
  const [m1, m2] = await Promise.all([1, 2].map(async (n) => (await call(null, 'POST', '/api/login', { login: `member${n}`, password: 'password-2' })).sid));
  const id = (await call(admin, 'POST', '/api/projects', make(head))).data.id, path = `/api/projects/${id}`, now = async () => (await call(m1, 'GET', path)).data;
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(7 * 1024 * 1024, 7)]);
  const attach = async (p, task, name, data, size = data.length) => {
    const a = await call(m1, 'POST', `${path}/attachments`, { version: p.version, task, filename: name, size }); if (a.status !== 201) return a;
    for (let n = 0; n * a.data.part < data.length; n++) { const r = await call(m1, 'PUT', `/api/attachments/${a.data.id}/part?n=${n}`, data.subarray(n * a.data.part, (n + 1) * a.data.part)); if (r.status !== 200) return r; }
    return { ...(await call(m1, 'POST', `/api/attachments/${a.data.id}/done`)), id: a.data.id };
  };
  let p = await now(); const one = p.tasks[1];
  const done = await attach(p, one.id, '요구사항 (최종).pdf', pdf); assert.equal(done.status, 200);
  const got = await call(m2, 'GET', `/api/attachments/${done.id}`);
  assert.ok(got.data.equals(pdf)); assert.equal(got.head.get('content-type'), 'application/pdf'); assert.match(got.head.get('content-disposition'), /^inline;.*%ED%95%9C?|^inline;/);
  // 막아야 하는 것들
  assert.equal((await call(null, 'GET', `/api/attachments/${done.id}`)).status, 401);
  assert.equal((await attach(p, one.id, '속임.pdf', Buffer.from('<script>'))).status, 400);
  assert.equal((await attach(p, one.id, '화면.html', Buffer.from('<p>'))).status, 400);
  assert.equal((await attach(p, one.id, '큰 파일.pdf', pdf, 21 * 1024 * 1024)).status, 413);
  assert.equal((await attach({ version: p.version + 9 }, one.id, 'a.pdf', pdf)).status, 409);
  const half = await call(m1, 'POST', `${path}/attachments`, { version: p.version, task: one.id, filename: 'b.pdf', size: 50 });
  assert.equal((await call(m1, 'POST', `/api/attachments/${half.data.id}/done`)).status, 400);
  assert.equal((await call(m1, 'GET', `/api/attachments/${half.data.id}`)).status, 404);
  assert.equal((await call(m2, 'DELETE', `/api/attachments/${done.id}`)).status, 403);
  const where = (x) => x.tasks.filter((k) => k.files.length).map((k) => `${k.name}:${k.files.map((f) => f.filename)}`);
  assert.deepEqual(where(await now()), [`${one.name}:요구사항 (최종).pdf`]);
  assert.deepEqual(where((await call(m1, 'GET', '/api/projects')).data.projects[0]), where(await now()));
  // 드라이브 링크: 구글 주소만 받고, 파일과 함께 보인다. 확인한 뒤 지운다.
  const link = (b, sid = m1, v = p.version) => call(sid, 'POST', `${path}/links`, { version: v, task: one.id, name: '설계서', kind: 'DOCX', ...b }), good = 'https://docs.google.com/document/d/abc/edit';
  for (const url of ['', 'javascript:alert(1)', 'http://drive.google.com/file/d/a', 'https://drive.google.com.evil.com/a', 'https://a@drive.google.com/a', 'https://example.com/a']) assert.equal((await link({ url })).status, 400, url);
  assert.deepEqual([(await link({ url: good, name: ' ' })).status, (await link({ url: good }, null)).status, (await link({ url: good }, m1, p.version + 9)).status], [400, 401, 409]);
  assert.equal((await link({ url: good, kind: 'EXE' })).status, 400);
  const l = await link({ url: good }); assert.equal(l.status, 201);
  assert.deepEqual((await now()).tasks[1].files.map((f) => [f.filename, f.url, f.kind]), [['요구사항 (최종).pdf', null, null], ['설계서', good, 'DOCX']]);
  assert.deepEqual([(await call(m1, 'GET', `/api/attachments/${l.data.id}`)).status, (await call(m2, 'DELETE', `/api/attachments/${l.data.id}`)).status, (await call(m1, 'DELETE', `/api/attachments/${l.data.id}`)).status], [404, 403, 200]);
  // 이름 바꾸기, 되돌리기
  assert.equal((await call(m1, 'PATCH', path, { version: p.version, edits: { tasks: [{ row: one.row, name: '새 이름' }] } })).status, 200);
  p = await now(); assert.deepEqual(where(p), ['새 이름:요구사항 (최종).pdf']);
  await call(m1, 'POST', `${path}/restore`, { version: p.version, undo: true });
  p = await now(); assert.deepEqual(where(p), [`${one.name}:요구사항 (최종).pdf`]);
  // 엑셀에서 그 작업이 사라지면 따로 남고, 다시 생기면 돌아온다.
  const put = async (file) => { p = await now(); assert.equal((await call(m1, 'PUT', `${path}/file?version=${p.version}`, file)).status, 200); p = await now(); };
  await put(editGantt(make(head), { remove: [one.row] }));
  assert.deepEqual([where(p), p.lostFiles.map((f) => [f.filename, f.task])], [[], [['요구사항 (최종).pdf', one.name]]]);
  await put(make(head)); assert.deepEqual([where(p), p.lostFiles.length], [[`${one.name}:요구사항 (최종).pdf`], 0]);
  assert.equal((await call(m1, 'DELETE', `/api/attachments/${done.id}`)).status, 200);
  assert.deepEqual(where(await now()), []);
  // 담당자 색은 관리자만 바꾸고 모든 화면에 함께 나온다.
  p = await now(); assert.equal((await call(m1, 'PATCH', path, { version: p.version, edits: { tasks: [{ row: p.tasks[1].row, assignee: '홍길동' }] } })).status, 200);
  const crew = (await call(admin, 'GET', '/api/people')).data.people, who = crew.find((x) => x.name === '홍길동');
  assert.equal((await call(m1, 'PUT', `/api/people/${who.id}`, { color: '#1f6f43' })).status, 403);
  assert.equal((await call(admin, 'PUT', `/api/people/${who.id}`, { color: 'red' })).status, 400);
  assert.equal((await call(admin, 'PUT', `/api/people/${who.id}`, { color: '#1f6f43' })).status, 200);
  assert.deepEqual((await now()).colors, { [who.name]: '#1f6f43' });
  assert.deepEqual((await call(m1, 'GET', '/api/projects')).data.colors, { [who.name]: '#1f6f43' });
  assert.equal((await call(admin, 'PUT', `/api/people/${who.id}`, { color: null })).status, 200);
  assert.deepEqual((await now()).colors, {});
});
