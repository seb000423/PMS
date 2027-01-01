import { h, api, shell, failed, num, inState, tidy, setEveryone } from './common.js';
import { calendarCard, showTask } from './calendar.js';
import { addTask } from './edit.js';

const { main } = await shell({ current: 'calendar' });
const state = { people: saved('people-view', 'board', 'week'), month: null, view: saved('calendar-view', 'people', 'month'), project: '', status: '', who: '', q: '', done: false };
/** 프로젝트를 나누는 색. 지연의 빨강과 완료의 초록은 쓰지 않는다. */
const COLORS = ['#3b78b5', '#8a5cc0', '#c2731c', '#0f8a86', '#b5487f', '#77812b', '#5b6b8c', '#8c5a3c'];
await load();

async function load() {
  try {
    const { projects, everyone, colors } = await api('GET', '/api/projects');
    setEveryone(everyone, colors);
    render(projects.map(tidy).sort((a, b) => a.name.localeCompare(b.name, 'ko')));
  } catch (e) { failed(main, e); }
}

function render(all) {
  const top = h('div', { class: 'top' }, h('div', {}, h('h1', {}, '전체 일정'), h('p', { class: 'sub' }, all.length ? `프로젝트 ${all.length}개` : '등록된 프로젝트 없음')));
  if (!all.length) return main.replaceChildren(top, h('section', { class: 'card empty' }, h('p', {}, '프로젝트를 등록하면 일정이 달력에 표시됩니다.')));
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p })));
  const people = [...new Set(tasks.map((t) => t.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const mine = (p) => !state.project || String(p.id) === state.project;
  const found = () => tasks.filter((t) => mine(t.p) && inState(t, state.status) && (!state.who || (t.assignee || '없음') === state.who) && `${t.name} ${t.group ?? ''} ${t.p.name}`.toLowerCase().includes(state.q));
  const shown = (t) => state.done || state.status === '완료' || t.state !== '완료', hit = () => found().filter(shown);
  const colors = new Map(all.map((p, i) => [p.id, COLORS[i % COLORS.length]]));
  // 기준일을 고정한 프로젝트가 있어도 달력의 오늘은 실제 날짜를 쓴다.
  const today = num(all.find((p) => !p.fixedDate)?.today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()));
  const holidays = [...new Map(all.flatMap((p) => p.holidays).sort((a, b) => (a.name === '휴일' ? -1 : 0) - (b.name === '휴일' ? -1 : 0)).map((x) => [x.date, x])).values()];
  const select = (name, key, options, draw) => h('select', { 'aria-label': name, onchange: (e) => { state[key] = e.target.value; draw(); } }, h('option', { value: '' }, `${name} 전체`), options.map(([v, text]) => h('option', { value: v, selected: state[key] === v }, text)));
  const filters = (draw) => h('div', { class: 'filters' },
    h('input', { type: 'search', placeholder: '작업 찾기', 'aria-label': '작업 찾기', value: state.q, oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } }),
    select('프로젝트', 'project', all.map((p) => [String(p.id), p.name]), draw), select('상태', 'status', ['예정', '진행 중', '승인 요청', '반려', '지연', '완료'].map((x) => [x, x]), draw), select('담당자', 'who', [...people.map((x) => [x, x]), ...(tasks.some((t) => !t.assignee) ? [['없음', '미지정']] : [])], draw),
    h('button', { class: 'btn', 'aria-pressed': String(state.done), onclick: (e) => { state.done = !state.done; e.currentTarget.setAttribute('aria-pressed', String(state.done)); draw(); } }, '완료 보기'));
  main.replaceChildren(top, calendarCard({ state, today, holidays, filters, lanes: 8, tasks: hit, colors, solo: people.length < 2 && tasks.every((t) => t.assignee),
    note: () => { const n = found().filter((t) => !shown(t)).length; return n ? `완료 ${n}건 숨김` : ''; }, projects: () => all.filter(mine),
    start: Math.min(...all.map((p) => num(p.start))), end: Math.max(...all.map((p) => Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline)))),
    dues: () => all.filter(mine).map((project) => ({ at: num(project.deadline), project })), sub: (t) => t.p.name, open: (t) => showTask(t, t.p, { link: true, onDone: load }),
    add: () => addTask({ all, p: all.find((p) => String(p.id) === state.project), onDone: load }),
    byPerson: () => [...people, ...(tasks.some((t) => !t.assignee) ? [''] : [])] }));
}

/** 마지막에 고른 보기 방식 */
function saved(name, other, first) { try { return localStorage.getItem(name) === other ? other : first; } catch { return first; } }
