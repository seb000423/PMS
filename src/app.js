// 웹 표준 Request를 받아 Response를 돌려준다. Vercel(api/index.js)과 내 PC(server.js)가 같이 쓴다.
import { readFile } from 'node:fs/promises';
import { openDb } from './db.js';
import { createAuth, hashPassword, checkPassword, sameText } from './auth.js';
import { parseGantt } from './gantt.js';
import { editGantt } from './edit.js';
import { XlsxError } from './xlsx.js';
import { compute, diff } from './schedule.js';
import { today } from './dates.js';

const TEMPLATE = new URL('../template/gantt-template.xlsx', import.meta.url);
const MAX_FILE = 4 * 1024 * 1024; // Vercel 함수가 받을 수 있는 크기(4.5MB)보다 작게
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

const send = (status, data, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const sendFile = (name, buf) => new Response(buf, { headers: { 'content-type': XLSX_TYPE, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'content-disposition': `attachment; filename="gantt.xlsx"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}` } });

async function body(req, limit) {
  const tooBig = () => new HttpError(413, `파일은 ${MAX_FILE / 1048576}MB까지 올릴 수 있습니다.`);
  if (Number(req.headers.get('content-length')) > limit) throw tooBig();
  const parts = []; let size = 0;
  for await (const c of req.body ?? []) { size += c.length; if (size > limit) throw tooBig(); parts.push(c); }
  return Buffer.concat(parts);
}
async function json(req, limit = 20000) {
  const raw = await body(req, limit);
  try { const v = JSON.parse(raw); if (v && typeof v === 'object') return v; } catch { /* 아래에서 알린다 */ }
  throw new HttpError(400, '요청 형식이 올바르지 않습니다.');
}
const checkNew = (pw) => { if (pw.length < 8 || pw.length > 200) throw new HttpError(400, '비밀번호는 8자 이상으로 정해 주세요.'); };
async function userInput(b) {
  const login = String(b.login ?? '').trim(), name = String(b.name ?? '').trim(), pw = String(b.password ?? '');
  if (!/^[\w.@-]{3,60}$/.test(login)) throw new HttpError(400, '아이디는 영문, 숫자, . _ - @ 로 3자 이상 적어 주세요.');
  if (!name || name.length > 40) throw new HttpError(400, '이름을 40자 안으로 적어 주세요.');
  checkNew(pw);
  return { login, name, hash: await hashPassword(pw) };
}
async function upload(req) {
  const file = await body(req, MAX_FILE);
  if (!file.length) throw new HttpError(400, '파일이 비어 있습니다.');
  let filename = '간트차트.xlsx';
  try { filename = decodeURIComponent(req.headers.get('x-filename') ?? '').replace(/[\\/\x00-\x1f]/g, '').slice(0, 150) || filename; } catch { /* 이름을 못 읽으면 기본 이름을 쓴다 */ }
  return { file, filename, model: parseGantt(file) };
}
/** 직접 고치지 않았는데 날짜가 바뀌는 작업의 수. 행 번호가 밀리므로 자리와 이름으로 짝을 찾는다. */
function moved(before, after, edits) {
  const touched = new Set((edits.tasks ?? []).map((t) => Number(t.row)));
  const keyed = (tasks) => { const seen = {}; return tasks.map((t) => { const k = JSON.stringify([t.phase, t.group, t.name]); seen[k] = (seen[k] ?? 0) + 1; return [`${k}${seen[k]}`, t]; }); };
  const old = new Map(keyed(before.tasks));
  return keyed(after.tasks).filter(([k, t]) => { const o = old.get(k); return o && !touched.has(o.row) && (o.start !== t.start || o.end !== t.end); }).length;
}
const brief = (r) => ({ name: r.name, start: r.start, deadline: r.deadline, expectedEnd: r.expectedEnd, status: r.status, actual: r.actual, tasks: r.tasks.length, phases: r.phases.map((p) => p.name) });

/** setupCode: 첫 관리자를 만들 때 필요한 코드. null이면 코드 없이 만들 수 있다(내 PC 전용) */
export async function createApp({ url, dir, setupCode = null, secureCookie = false, now = today }) {
  const db = await openDb({ url, dir });
  const auth = createAuth(db);
  const cookie = (token, age) => ({ 'set-cookie': `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secureCookie ? '; Secure' : ''}` });
  const token = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.get('cookie') ?? '')?.[1];
  const needsSetup = async (d = db) => !(await d.get('SELECT 1 AS x FROM users LIMIT 1'));
  const project = async (id) => {
    const p = await db.get('SELECT * FROM projects WHERE id = $1', id);
    if (!p) throw new HttpError(404, '프로젝트를 찾을 수 없습니다. 삭제되었을 수 있습니다.');
    return { ...p, model: JSON.parse(p.model) };
  };

  /** 담당자를 처음 등장한 순서로 적어 둔다. 사람이 늘어도 이름표 색이 바뀌지 않게 하는 데 쓴다. */
  const everyone = async (models) => {
    const list = async () => (await db.all('SELECT name FROM people ORDER BY id')).map((x) => x.name);
    const known = await list(), names = [...new Set(models.flatMap((m) => m.rows.map((r) => r.assignee).filter(Boolean)))].filter((n) => !known.includes(n));
    for (const n of names) await db.all('INSERT INTO people (name) VALUES ($1) ON CONFLICT DO NOTHING', n);
    return names.length ? list() : known;
  };

  const register = (up, user, web = false) => db.tx(async (t) => {
    const { id: pid } = await t.get('INSERT INTO projects (name, model, upload_id) VALUES ($1,$2,0) RETURNING id', up.model.name, JSON.stringify(up.model));
    const { id: uid } = await t.get('INSERT INTO uploads (project_id,filename,user_name,at,file,web) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', pid, up.filename, user.name, Date.now(), up.file, web);
    await t.all('UPDATE projects SET upload_id = $1 WHERE id = $2', uid, pid);
    return pid;
  });

  const routes = [
    ['GET', '/api/session', async ({ user }) => { const setup = !user && (await needsSetup()); return send(200, { user, needsSetup: setup, needsCode: setup && setupCode !== null }); }, 'open'],
    ['POST', '/api/setup', async ({ req, ip }) => {
      const b = await json(req);
      if (setupCode !== null) {
        if (!setupCode) throw new HttpError(403, '서버 환경 변수에 SETUP_CODE를 넣고 다시 배포해 주세요.');
        if (await auth.tooMany(`setup|${ip}`)) throw new HttpError(429, '여러 번 틀려 잠시 막았습니다. 10분 뒤에 다시 시도해 주세요.');
        if (!sameText(String(b.code ?? ''), setupCode)) throw new HttpError(403, '설치 코드가 맞지 않습니다.');
      }
      const u = await userInput(b);
      const id = await db.tx(async (t) => {
        await t.all('SELECT pg_advisory_xact_lock(726002)');
        if (!(await needsSetup(t))) throw new HttpError(409, '관리자 계정이 이미 있습니다. 로그인해 주세요.');
        return (await t.get("INSERT INTO users (login,name,role,hash) VALUES ($1,$2,'admin',$3) RETURNING id", u.login, u.name, u.hash)).id;
      });
      return send(200, { ok: true }, cookie(await auth.issue(id), auth.maxAge));
    }, 'open'],
    ['POST', '/api/login', async ({ req, ip }) => {
      const b = await json(req);
      const r = await auth.login(String(b.login ?? '').trim(), String(b.password ?? '').slice(0, 200), ip);
      if (r.locked) throw new HttpError(429, '여러 번 틀려 잠시 막았습니다. 10분 뒤에 다시 시도해 주세요.');
      if (!r.token) throw new HttpError(401, '아이디나 비밀번호가 맞지 않습니다.');
      return send(200, { ok: true }, cookie(r.token, auth.maxAge));
    }, 'open'],
    ['POST', '/api/logout', async ({ req }) => { await auth.logout(token(req)); return send(200, { ok: true }, cookie('', 0)); }, 'open'],

    ['GET', '/api/projects', async () => {
      const day = now();
      const rows = (await db.all('SELECT p.id, p.model, p.upload_id, u.at, u.user_name FROM projects p JOIN uploads u ON u.id = p.upload_id ORDER BY p.id')).map((p) => ({ ...p, model: JSON.parse(p.model) }));
      return send(200, { everyone: await everyone(rows.map((p) => p.model)), projects: rows.map((p) => { const { curve, ...r } = compute(p.model, day); return { id: p.id, version: p.upload_id, updatedAt: p.at, updatedBy: p.user_name, ...r }; }) });
    }],
    ['POST', '/api/projects', async ({ req, query, user }) => {
      const up = await upload(req);
      if (query.has('preview')) {
        const same = await db.get('SELECT id FROM projects WHERE name = $1 LIMIT 1', up.model.name);
        return send(200, { summary: brief(compute(up.model, now())), warnings: up.model.warnings, duplicate: Boolean(same) });
      }
      return send(201, { id: await register(up, user) });
    }],
    // 엑셀 없이 웹에서 만들기: 공통 양식에 이름과 날짜를 채워 등록한다.
    ['POST', '/api/projects/new', async ({ req, user }) => {
      const { name, start, deadline } = await json(req);
      const file = editGantt(await readFile(TEMPLATE), { project: { name: name ?? '', start: start ?? '', deadline: deadline ?? '' } }, { blank: true });
      const model = parseGantt(file);
      return send(201, { id: await register({ file, model, filename: `${model.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim() || '간트차트'}.xlsx` }, user, true) });
    }],
    ['GET', '/api/projects/:id', async ({ id }) => {
      const p = await project(id);
      const uploads = (await db.all('SELECT id, filename, user_name AS "user", at, changes, web FROM uploads WHERE project_id = $1 ORDER BY id DESC LIMIT 100', p.id))
        .map((u) => ({ ...u, changes: u.changes ? JSON.parse(u.changes) : null }));
      return send(200, { id: p.id, version: p.upload_id, uploads, everyone: await everyone([p.model]), ...compute(p.model, now()) });
    }],
    ['PUT', '/api/projects/:id/file', async ({ req, query, id, user }) => {
      const up = await upload(req);
      const p = await project(id);
      const d = diff(p.model, up.model);
      if (query.has('preview')) return send(200, { version: p.upload_id, diff: d, before: brief(compute(p.model, now())), summary: brief(compute(up.model, now())), warnings: up.model.warnings });
      await db.tx(async (t) => {
        const cur = await t.get('SELECT upload_id FROM projects WHERE id = $1 FOR UPDATE', p.id);
        if (!cur || cur.upload_id !== p.upload_id || cur.upload_id !== Number(query.get('version'))) throw new HttpError(409, '확인하는 사이 다른 사람이 먼저 업데이트했습니다. 파일을 다시 선택해 바뀌는 내용을 확인해 주세요.');
        const { id: uid } = await t.get('INSERT INTO uploads (project_id,filename,user_name,at,changes,file) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', p.id, up.filename, user.name, Date.now(), JSON.stringify(d), up.file);
        await t.all('UPDATE projects SET name = $1, model = $2, upload_id = $3 WHERE id = $4', up.model.name, JSON.stringify(up.model), uid, p.id);
      });
      return send(200, { ok: true });
    }],
    ['PATCH', '/api/projects/:id', async ({ req, id, user }) => {
      const { version, edits, preview } = await json(req, 200000);
      if (!edits || typeof edits !== 'object') throw new HttpError(400, '요청 형식이 올바르지 않습니다.');
      const conflict = () => new HttpError(409, '그사이 다른 사람이 먼저 고쳤습니다. 새로고침해 최신 내용을 확인한 뒤 다시 고쳐 주세요.');
      const p = await project(id);
      if (p.upload_id !== version) throw conflict();
      const cur = await db.get('SELECT * FROM uploads WHERE id = $1', p.upload_id);
      if (!cur) throw conflict();
      const file = editGantt(cur.file, edits), model = parseGantt(file);
      if (diff(p.model, model).count === 0) return send(200, { ok: true, changed: false });
      if (preview) { const a = compute(p.model, now()), b = compute(model, now()); return send(200, { changed: true, before: brief(a), after: brief(b), moved: moved(a, b, edits) }); }
      if (file.length > MAX_FILE) throw new HttpError(413, '파일이 너무 커져 저장하지 못했습니다.');
      // 같은 사람이 이어서 고친 것은 이력 한 줄로 모은다. 파일이 고칠 때마다 쌓이는 것도 막는다.
      const last = cur.web && cur.changes && cur.user_name === user.name && Date.now() - cur.at < 10 * 60 * 1000
        ? await db.get('SELECT file FROM uploads WHERE project_id = $1 AND id < $2 ORDER BY id DESC LIMIT 1', p.id, cur.id) : null;
      const d = diff(last ? parseGantt(last.file) : p.model, model);
      const before = brief(compute(p.model, now())), after = brief(compute(model, now()));
      let saved;
      await db.tx(async (t) => {
        const lock = await t.get('SELECT upload_id FROM projects WHERE id = $1 FOR UPDATE', p.id);
        if (lock?.upload_id !== version) throw conflict();
        const { id: uid } = await t.get('INSERT INTO uploads (project_id,filename,user_name,at,changes,file,web,undo) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7) RETURNING id', p.id, cur.filename, user.name, Date.now(), JSON.stringify(d), file, cur.file);
        if (last) await t.all('DELETE FROM uploads WHERE id = $1', cur.id);
        await t.all('UPDATE uploads SET undo = NULL WHERE project_id = $1 AND id <> $2 AND undo IS NOT NULL', p.id, uid);
        saved = uid;
        await t.all('UPDATE projects SET name = $1, model = $2, upload_id = $3 WHERE id = $4', model.name, JSON.stringify(model), uid, p.id);
      });
      return send(200, { ok: true, changed: true, version: saved, before, after });
    }],
    // undo: 방금 웹에서 고친 것을 되돌린다. upload: 이력의 그 엑셀로 되돌린다. preview면 바뀔 내용만 알려준다.
    ['POST', '/api/projects/:id/restore', async ({ req, id, user }) => {
      const { version, undo, upload: which, preview } = await json(req);
      const conflict = () => new HttpError(409, '그사이 내용이 바뀌어 되돌리지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.');
      const p = await project(id);
      if (p.upload_id !== version) throw conflict();
      const cur = await db.get('SELECT * FROM uploads WHERE id = $1', p.upload_id);
      if (!cur) throw conflict();
      const old = undo ? null : Number.isSafeInteger(which) && which < 2 ** 31 && (await db.get('SELECT filename, file FROM uploads WHERE id = $1 AND project_id = $2', which, p.id));
      const file = undo ? cur.user_name === user.name && cur.undo : old && old.file;
      if (!file) throw new HttpError(404, '되돌릴 내용을 찾을 수 없습니다.');
      const model = parseGantt(file), d = diff(p.model, model);
      if (preview) return send(200, { diff: d });
      if (!undo && d.count === 0) return send(200, { ok: true, changed: false });
      // 되돌리기로 앞의 기록과 똑같아지면 이력도 그 줄로 돌아간다.
      const prev = undo ? await db.get('SELECT id, file FROM uploads WHERE project_id = $1 AND id < $2 ORDER BY id DESC LIMIT 1', p.id, cur.id) : null;
      const since = prev && diff(parseGantt(prev.file), model);
      await db.tx(async (t) => {
        const lock = await t.get('SELECT upload_id FROM projects WHERE id = $1 FOR UPDATE', p.id);
        if (lock?.upload_id !== version) throw conflict();
        let uid = prev?.id;
        if (!prev || since.count) uid = (await t.get('INSERT INTO uploads (project_id,filename,user_name,at,changes,file,web) VALUES ($1,$2,$3,$4,$5,$6,TRUE) RETURNING id', p.id, old ? old.filename : cur.filename, user.name, Date.now(), JSON.stringify(since ?? d), file)).id;
        if (prev) await t.all('DELETE FROM uploads WHERE id = $1', cur.id);
        await t.all('UPDATE projects SET name = $1, model = $2, upload_id = $3 WHERE id = $4', model.name, JSON.stringify(model), uid, p.id);
      });
      return send(200, { ok: true, changed: true });
    }],
    ['GET', '/api/projects/:id/file', async ({ id, query }) => {
      const p = await project(id);
      const which = query.has('upload') ? Number(query.get('upload')) : p.upload_id;
      const f = Number.isSafeInteger(which) && which < 2 ** 31 && (await db.get('SELECT filename, file FROM uploads WHERE id = $1 AND project_id = $2', which, p.id));
      if (!f) throw new HttpError(404, '파일을 찾을 수 없습니다.');
      return sendFile(f.filename, f.file);
    }],
    ['DELETE', '/api/projects/:id', async ({ id }) => { await project(id); await db.all('DELETE FROM projects WHERE id = $1', id); return send(200, { ok: true }); }, 'admin'],
    ['GET', '/api/template', async () => sendFile('간트차트_공통양식.xlsx', await readFile(TEMPLATE))],

    ['PUT', '/api/me/password', async ({ req, user }) => {
      const b = await json(req);
      const row = await db.get('SELECT hash FROM users WHERE id = $1', user.id);
      if (!(await checkPassword(String(b.current ?? '').slice(0, 200), row.hash))) throw new HttpError(400, '지금 비밀번호가 맞지 않습니다.');
      const pw = String(b.password ?? ''); checkNew(pw);
      await db.all('UPDATE users SET hash = $1 WHERE id = $2', await hashPassword(pw), user.id);
      await db.all('DELETE FROM sessions WHERE user_id = $1', user.id);
      return send(200, { ok: true }, cookie(await auth.issue(user.id), auth.maxAge));
    }],
    ['GET', '/api/users', async () => send(200, { users: await db.all('SELECT id, login, name, role FROM users ORDER BY role, name') }), 'admin'],
    ['POST', '/api/users', async ({ req }) => {
      const b = await json(req); const u = await userInput(b);
      const made = await db.get('INSERT INTO users (login,name,role,hash) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id', u.login, u.name, b.role === 'admin' ? 'admin' : 'member', u.hash);
      if (!made) throw new HttpError(409, '이미 있는 아이디입니다.');
      return send(201, { ok: true });
    }, 'admin'],
    ['PUT', '/api/users/:id/password', async ({ req, id, user }) => {
      if (id === user.id) throw new HttpError(400, '내 비밀번호는 "내 비밀번호 바꾸기"에서 바꿔 주세요.');
      const pw = String((await json(req)).password ?? ''); checkNew(pw);
      if (!(await db.get('UPDATE users SET hash = $1 WHERE id = $2 RETURNING id', await hashPassword(pw), id))) throw new HttpError(404, '계정을 찾을 수 없습니다.');
      await db.all('DELETE FROM sessions WHERE user_id = $1', id);
      return send(200, { ok: true });
    }, 'admin'],
    ['DELETE', '/api/users/:id', async ({ id, user }) => {
      if (id === user.id) throw new HttpError(400, '지금 로그인한 계정은 삭제할 수 없습니다.');
      await db.all('DELETE FROM users WHERE id = $1', id); return send(200, { ok: true });
    }, 'admin'],
  ].map(([method, path, run, access = 'user']) => ({ method, run, access, re: new RegExp(`^${path.replace(':id', '(?<id>\\d{1,9})')}$`) }));

  async function handle(req, path, query, ip) {
    const route = routes.find((r) => r.method === req.method && r.re.test(path));
    if (!route) throw new HttpError(404, '없는 주소입니다.');
    // 다른 사이트가 로그인된 브라우저를 이용해 보낸 요청을 막는다.
    if (req.method !== 'GET' && req.headers.get('x-requested-with') !== 'one-pms') throw new HttpError(403, '허용되지 않은 요청입니다.');
    const user = await auth.user(token(req));
    if (route.access !== 'open' && !user) throw new HttpError(401, '로그인이 필요합니다.');
    if (route.access === 'admin' && user.role !== 'admin') throw new HttpError(403, '관리자만 할 수 있습니다.');
    return route.run({ req, query, user, ip, id: Number(route.re.exec(path).groups?.id) });
  }

  return {
    close: () => db.close(),
    async fetch(req, { path, ip }) {
      try { return await handle(req, path, new URL(req.url).searchParams, ip); } catch (e) {
        const status = e instanceof HttpError ? e.status : e instanceof XlsxError ? 422 : 500;
        if (status === 500) console.error(e);
        return send(status, { error: status === 500 ? '서버에서 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.' : e.message });
      }
    },
  };
}
