export function h(tag, props = {}, ...kids) {
  const svg = ['svg', 'path', 'line', 'text', 'circle', 'g', 'rect'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}
/** 아래에 항목이 더 있을 때만 끝을 흐리게 보여주는 목록 */
export function scrollList(...args) {
  const el = h(...args);
  const mark = () => el.classList.toggle('more', el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  el.addEventListener('scroll', mark, { passive: true });
  new ResizeObserver(mark).observe(el);
  return el;
}
/** 화면에서는 양식의 자리 표시용 대괄호를 뺀다. 엑셀과 저장된 값은 그대로 둔다. */
export const bare = (s) => (typeof s === 'string' ? s.replace(/\[([^[\]]*)\]/g, '$1') : s);
export function tidy(p) {
  for (const t of p.tasks) {
    for (const k of ['name', 'group', 'phase', 'criteria', 'output', 'assignee']) t[k] = bare(t[k]);
    for (const k in t.extra) t.extra[k] = bare(t.extra[k]);
  }
  for (const f of p.phases) { f.name = bare(f.name); for (const g of f.groups) g.name = bare(g.name); }
  p.people = p.people?.map(bare); p.warnings = p.warnings.map(bare);
  return p;
}
/** 담당자 이름표. 같은 사람은 어느 화면에서나 같은 색이다. 관리자가 고른 색이 먼저이고, 고르지 않으면 처음 여덟 색을 차례로 쓴다. */
export const PEOPLE = ['#4f46a5', '#0f6b6b', '#a8326a', '#7a5214', '#2f5597', '#7b3a96', '#4b661c', '#a0431f', '#005f80', '#1f6f43', '#2a6fb0', '#454b5a'];
let everyone = [], chosen = {};
export const setEveryone = (list, colors) => { everyone = (list ?? []).map(bare); chosen = Object.fromEntries(Object.entries(colors ?? {}).map(([k, v]) => [bare(k), v])); };
export const colorOf = (name) => chosen[name] ?? PEOPLE.slice(0, 8)[everyone.indexOf(name)] ?? '#5b5f6b';
export function person(name) {
  if (!name) return h('span', { class: 'person none' }, '미지정');
  return h('span', { class: 'person', title: name, style: { '--p': colorOf(name) } }, name);
}
export function toast(text, action, run) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, text, action && h('button', { onclick: () => { el.remove(); run(); } }, action));
  document.body.append(el); setTimeout(() => el.remove(), action ? 9000 : 4500);
}
/** 좁은 화면에서는 표의 한 줄이 카드 하나가 된다. 칸마다 제목을 붙여 둔다. */
export function cards(table) {
  const names = [...table.tHead.rows[0].cells].map((c) => c.textContent);
  table.classList.add('cards');
  for (const tr of table.tBodies[0].rows) if (tr.cells.length === names.length) [...tr.cells].forEach((c, i) => { c.dataset.label = names[i]; });
  return table;
}
export const $ = (s, root = document) => root.querySelector(s);

export async function api(method, path, body, headers = {}) {
  const isFile = body instanceof Blob;
  let res;
  try {
    res = await fetch(path, {
      method, headers: { 'x-requested-with': 'one-pms', ...(body && !isFile ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? (isFile ? body : JSON.stringify(body)) : undefined,
    });
  } catch { throw new Error('서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && location.pathname !== '/') { location.href = `/?next=${encodeURIComponent(location.pathname)}`; return new Promise(() => {}); }
  if (!res.ok) throw new Error(data.error ?? '요청을 처리하지 못했습니다.');
  return data;
}

export const pct = (n) => `${n > 0.99 && n < 1 ? 99 : n > 0 && n < 0.01 ? 1 : Math.round(n * 100)}%`;
export const when = (ms) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' }).format(ms);
export const num = (iso) => Date.parse(iso) / 864e5;
export const dday = (n) => (!Number.isFinite(n) ? '일정 없음' : n > 0 ? `D-${n}` : n === 0 ? 'D-DAY' : `${-n}일 지남`);
const TAG = { 완료: 'done', '진행 중': 'run', 정상: 'run', 지연: 'late', 반려: 'late', '입력 확인': 'late', 주의: 'warn', '승인 요청': 'warn' };
export const tag = (s) => h('span', { class: `tag ${TAG[s] ?? ''}` }, s);
export const barClass = (s) => ({ 완료: 'done', '진행 중': 'run', 지연: 'late' }[s] ?? 'todo');
/** 진행 중인 작업은 엑셀에서 고른 말(승인 요청, 반려)을 그대로 보여준다. */
export const label = (t) => (t.state === '진행 중' && t.input ? t.input : t.state);
/** 일정 상태와 승인 상태를 함께 보여준다. 늦어진 승인 요청은 한 배지에 둘 다 적는다. */
const asked = (t) => t.state !== '완료' && ['승인 요청', '반려'].includes(t.input);
export const tags = (t) => (asked(t) && t.state !== '진행 중' ? h('span', { class: `tag ${TAG[t.state] ?? 'warn'}` }, `${t.state} · ${t.input}`) : tag(label(t)));
/** 누가 무엇을 해야 하는지 고를 때 쓰는 목록. 전체 현황과 종합 현황이 같은 기준을 쓴다. */
export function risks(p) {
  const open = p.tasks.filter((t) => t.state !== '완료'), late = open.filter((t) => t.state === '지연').sort((a, b) => b.late - a.late);
  return { late, days: Math.max(0, ...late.filter((t) => t.overdue).map((t) => t.late)), waiting: open.filter((t) => t.input === '승인 요청'), nobody: open.filter((t) => !t.assignee), gap: Math.round(p.actual * 100) - Math.round(p.plan * 100) };
}
export const gapText = (n) => (n ? `${n > 0 ? '+' : '-'}${Math.abs(n)}%p` : '0%p');
/** 상태 조건. 승인 요청과 반려는 늦었거나 일정이 없어도 찾는다. */
export const inState = (t, s) => !s || t.state === s || (['승인 요청', '반려'].includes(s) && asked(t) && t.input === s);
export const meter = (v, plan) => h('span', { class: 'meter' }, h('i', { style: { width: `${v * 100}%` } }), plan !== undefined && h('b', { style: { left: `calc(${plan * 100}% - 1px)` } }));

/** 달력 눈금. from~to는 1970년부터의 일수 */
export function months(from, to, max = 9) {
  const out = []; const d = new Date(from * 864e5);
  let y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (d.getUTCDate() > 1) m++;
  for (;;) {
    const at = Date.UTC(y, m, 1) / 864e5;
    if (at > to) break;
    const x = new Date(at * 864e5);
    out.push({ at, month: x.getUTCMonth() + 1, year: x.getUTCFullYear() });
    m++;
  }
  const every = Math.ceil(out.length / max);
  return out.filter((_, i) => i % every === 0).map((o, i) => ({ ...o, text: i === 0 || o.month === 1 ? `${o.year}년 ${o.month}월` : `${o.month}월` }));
}
export const monthRow = (from, to) => h('div', { class: 'months' }, months(from, to, 5).map((m) => h('span', { style: { left: `${((m.at - from) / (to - from)) * 100}%` } }, m.text)));

export async function shell({ current, project, views, view }) {
  const { user } = await api('GET', '/api/session').catch((e) => { document.body.replaceChildren(h('p', { class: 'empty' }, e.message)); return new Promise(() => {}); });
  if (!user) { location.replace(`/?next=${encodeURIComponent(location.pathname)}`); return new Promise(() => {}); }
  const link = (href, text, on) => h('a', { href, 'aria-current': on ? 'page' : null }, text);
  const main = h('main', { class: 'main' });
  const side = h('aside', { class: 'side' }), toggle = h('button', { class: 'btn menu', 'aria-expanded': 'false', onclick: () => { const on = side.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(on)); } }, '메뉴');
  addEventListener('hashchange', () => { side.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); });
  const nav = h('nav', { 'aria-label': '프로젝트 메뉴' });
  const group = h('p', { class: 'group one' }, '프로젝트');
  side.append(...[
      h('a', { class: 'logo', href: '/dashboard' }, h('img', { src: '/assets/logo.png', alt: 'ONE AUTOMATION', width: 630, height: 65 })), toggle,
      h('nav', { 'aria-label': '주 메뉴' }, link('/dashboard', '전체 현황', current === 'dashboard'), link('/calendar', '전체 일정', current === 'calendar'), user.role === 'admin' && link('/accounts', '계정 관리', current === 'accounts')),
      project && group, project && nav,
      h('div', { class: 'foot' },
        h('div', { class: 'who' }, user.name),
        h('button', { class: 'btn text', onclick: changePassword }, '내 비밀번호 바꾸기'),
        h('button', { class: 'btn text', onclick: async () => { await api('POST', '/api/logout'); location.href = '/'; } }, '로그아웃'))].filter(Boolean));
  document.body.replaceChildren(h('div', { class: 'shell' }, side, main));
  return { user, main, setNav: (items, now, name) => { group.textContent = name; group.title = name; nav.replaceChildren(...items.map(([id, text]) => link(`#${id}`, text, id === now))); } };
}

export function dialog(title, build) {
  const box = h('div', { class: 'dlg' });
  const d = h('dialog', { 'aria-label': title }, box);
  const close = () => d.close();
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  build(box, close);
  d.showModal();
  return d;
}

export function formDialog(title, fields, submitText, run) {
  dialog(title, (box, close) => {
    const err = h('p', { class: 'error', role: 'alert', hidden: true });
    const ok = h('button', { class: 'btn primary' }, submitText);
    box.append(h('h2', {}, title), h('form', { onsubmit: async (e) => {
      e.preventDefault(); ok.disabled = true; err.hidden = true;
      try { await run(Object.fromEntries(new FormData(e.target))); close(); } catch (x) { err.textContent = x.message; err.hidden = false; }
      ok.disabled = false;
    } }, fields, err, h('footer', {}, h('button', { class: 'btn', type: 'button', onclick: close }, '취소'), ok)));
  });
}
export const field = (text, props) => h('label', {}, text, h('input', { required: true, ...props }));
function changePassword() {
  formDialog('내 비밀번호 바꾸기', [
    field('지금 비밀번호', { name: 'current', type: 'password', autocomplete: 'current-password' }),
    field('새 비밀번호 (8자 이상)', { name: 'password', type: 'password', minlength: 8, autocomplete: 'new-password' }),
  ], '바꾸기', (v) => api('PUT', '/api/me/password', v));
}
export const failed = (main, e) => main.replaceChildren(h('div', { class: 'card empty' }, h('p', {}, e.message), h('p', {}, h('a', { href: '/dashboard' }, '전체 현황으로 가기'))));
