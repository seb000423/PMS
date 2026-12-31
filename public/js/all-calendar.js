import { h, api, shell, failed, num, inState, tidy, setEveryone } from './common.js';
import { calendarCard, showTask } from './calendar.js';
import { addTask } from './edit.js';

const { main } = await shell({ current: 'calendar' });
const state = { month: null, view: 'month', project: '', status: '', who: '', q: '' };
await load();

async function load() {
  try {
    const { projects, everyone } = await api('GET', '/api/projects');
    setEveryone(everyone);
    render(projects.map(tidy).sort((a, b) => a.name.localeCompare(b.name, 'ko')));
  } catch (e) { failed(main, e); }
}

function render(all) {
  const top = h('div', { class: 'top' }, h('div', {}, h('h1', {}, '전체 일정'), h('p', { class: 'sub' }, all.length ? `프로젝트 ${all.length}개` : '등록된 프로젝트 없음')));
  if (!all.length) return main.replaceChildren(top, h('section', { class: 'card empty' }, h('p', {}, '프로젝트를 등록하면 일정이 달력에 표시됩니다.')));
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p })));
  const people = [...new Set(tasks.map((t) => t.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  const mine = (p) => !state.project || String(p.id) === state.project;
  const hit = () => tasks.filter((t) => mine(t.p) && inState(t, state.status) && (!state.who || (t.assignee || '없음') === state.who) && `${t.name} ${t.group ?? ''} ${t.p.name}`.toLowerCase().includes(state.q));
  // 기준일을 고정한 프로젝트가 있어도 달력의 오늘은 실제 날짜를 쓴다.
  const today = num(all.find((p) => !p.fixedDate)?.today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()));
  const holidays = [...new Map(all.flatMap((p) => p.holidays).sort((a, b) => (a.name === '휴일' ? -1 : 0) - (b.name === '휴일' ? -1 : 0)).map((x) => [x.date, x])).values()];
  const select = (name, key, options, draw) => h('select', { 'aria-label': name, onchange: (e) => { state[key] = e.target.value; draw(); } }, h('option', { value: '' }, `${name} 전체`), options.map(([v, text]) => h('option', { value: v, selected: state[key] === v }, text)));
  const filters = (draw) => h('div', { class: 'filters' },
    h('input', { type: 'search', placeholder: '작업 찾기', 'aria-label': '작업 찾기', value: state.q, oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } }),
    select('프로젝트', 'project', all.map((p) => [String(p.id), p.name]), draw), select('상태', 'status', ['예정', '진행 중', '승인 요청', '반려', '지연', '완료'].map((x) => [x, x]), draw), select('담당자', 'who', [...people.map((x) => [x, x]), ...(tasks.some((t) => !t.assignee) ? [['없음', '미지정']] : [])], draw));
  main.replaceChildren(top, calendarCard({ state, today, holidays, filters, lanes: 8, tasks: hit,
    start: Math.min(...all.map((p) => num(p.start))), end: Math.max(...all.map((p) => Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline)))),
    dues: () => all.filter(mine).map((project) => ({ at: num(project.deadline), project })), sub: (t) => t.p.name, open: (t) => showTask(t, t.p, { link: true, onDone: load }),
    add: () => addTask({ all, p: all.find((p) => String(p.id) === state.project), onDone: load }),
    byPerson: () => [...people, ...(tasks.some((t) => !t.assignee) ? [''] : [])] }));
}
