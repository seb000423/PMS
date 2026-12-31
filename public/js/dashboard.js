import { h, api, shell, failed, pct, tag, num, dday, tidy, scrollList, setEveryone, person, risks, meter, months, barClass, gapText } from './common.js';
import { openUpload } from './upload.js';
import { showTask, showTasks } from './calendar.js';

const { main } = await shell({ current: 'dashboard' });
const LOAD = [['완료', 'done', ['완료']], ['진행 중', 'run', ['진행 중']], ['지연', 'late', ['지연', '입력 확인']], ['예정', 'todo', ['예정', '일정 없음']]];
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '', picked = '지연';
await load();
async function load() { try {
  const { projects, everyone } = await api('GET', '/api/projects');
  setEveryone(everyone);
  projects.forEach(tidy);
  projects.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || risks(b).days - risks(a).days || b.slip - a.slip || risks(a).gap - risks(b).gap || a.daysLeft - b.daysLeft);
  render(projects);
} catch (e) { failed(main, e); } }

function render(all) {
  const add = () => openUpload({ onDone: ({ id }) => { location.href = `/projects/${id}`; } });
  main.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('h1', {}, '전체 현황'), h('p', { class: 'sub' }, all.length ? `프로젝트 ${all.length}개` : '등록된 프로젝트 없음')),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/api/template' }, '엑셀 양식'), h('button', { class: 'btn primary', onclick: add }, '새 프로젝트'))));
  if (!all.length) {
    main.append(h('section', { class: 'card empty' }, h('h2', {}, '등록된 프로젝트 없음'),
      h('p', {}, '엑셀 양식 작성 후 새 프로젝트로 등록')));
    return;
  }
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p, left: t.end ? num(t.end) - num(p.today) : NaN }))), open = tasks.filter((t) => t.state !== '완료');
  const n = (list, s) => list.filter((x) => (Array.isArray(s) ? s.includes(x.state ?? x.status) : (x.state ?? x.status) === s)).length;
  // 숫자를 누르면 아래 목록이 그 작업들로 바뀐다. 숫자와 목록은 같은 배열에서 나온다.
  const groups = [
    ['지연', '종료일이 지났거나 제때 시작하지 않은 작업', open.filter((t) => t.state === '지연'), 'bad'],
    ['승인 대기', '승인을 요청하고 기다리는 작업', open.filter((t) => t.input === '승인 요청')],
    ['7일 안에 종료', '오늘부터 7일 안에 끝나야 하는 작업', open.filter((t) => t.left >= 0 && t.left <= 7)],
    ['담당자 미지정', '아직 담당자가 없는 작업', open.filter((t) => !t.assignee)],
  ];
  groups.forEach((g) => g[2].sort((a, b) => (a.left || 0) - (b.left || 0)));
  if (!groups.some(([k, , list]) => k === picked && list.length)) picked = (groups.find((g) => g[2].length) ?? groups[0])[0];
  const strip = h('section', { class: 'kpis six', 'aria-label': '전체 요약' }), below = h('div', { class: 'charts under' }), plan = timeline(all);
  main.append(h('div', { class: 'stack' }, strip, plan, below));
  draw();

  function draw() {
    const box = (label, value, unit, note, cls = '') => [h('span', { class: 'label' }, label), h('span', { class: `num ${cls}` }, value, h('small', {}, unit)), h('span', { class: 'note' }, note)];
    const late = all.filter((p) => p.status === '지연').length, done = n(tasks, '완료');
    strip.replaceChildren(
      h('div', { class: 'kpi' }, box('프로젝트', all.length, '개', [late && `지연 ${late}`, n(all, '주의') && `주의 ${n(all, '주의')}`, n(all, ['정상', '시작 전']) && `정상 ${n(all, ['정상', '시작 전'])}`, n(all, '완료') && `완료 ${n(all, '완료')}`].filter(Boolean).join(' · '))),
      h('div', { class: 'kpi' }, box('완료한 작업', done, ` / ${tasks.length}건`, `진행 중 ${n(tasks, '진행 중')} · 예정 ${n(tasks, '예정')}`)),
      ...groups.map(([k, , list, cls]) => h('button', { class: 'kpi', 'aria-pressed': String(k === picked), disabled: !list.length, onclick: () => { picked = k; draw(); } }, box(k, list.length, '건', list.length ? `프로젝트 ${new Set(list.map((t) => t.p.id)).size}개` : '없음', list.length ? cls : ''))));
    const [name, rule, list] = groups.find((g) => g[0] === picked);
    below.replaceChildren(
      h('section', { class: 'card first' }, h('header', {}, h('h2', {}, `${name} ${list.length}건`), h('span', { class: 'muted small' }, rule)),
        list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': name }, list.map(row)) : h('p', { class: 'empty' }, '해당 작업 없음')),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '담당자별 업무량'), h('div', { class: 'key' }, LOAD.map(([k, c]) => h('span', {}, h('i', { class: `sq ${c}` }), k)))), people(tasks)));
  }
}
function row(t) {
  const left = !Number.isFinite(t.left) ? '일정 없음' : t.state === '지연' && !t.overdue ? `시작 ${t.late}일 늦음` : dday(t.left);
  return h('li', {},
    h('span', { class: 'who-what' }, person(t.assignee), h('button', { class: 'name one', title: t.name, onclick: () => showTask(t, t.p, { link: true, onDone: load }) }, t.name)),
    h('span', { class: 'muted one', title: t.p.name }, [t.p.name, t.phase].filter(Boolean).join(' · ')),
    h('span', { class: 'st' }, t.start ? `${t.start.slice(5)} ~ ${t.end.slice(5)}` : ''), h('b', { class: t.state === '지연' ? 'bad' : '' }, left));
}
/** 여러 프로젝트에 걸친 한 사람의 일을 모아 보여준다. */
function people(tasks) {
  const names = [...new Set(tasks.map((t) => t.assignee ?? ''))].map((who) => ({ who, mine: tasks.filter((t) => (t.assignee ?? '') === who) })).filter((r) => r.mine.length);
  const late = (r) => r.mine.filter((t) => t.state === '지연').length, max = Math.max(...names.map((r) => r.mine.length));
  names.sort((a, b) => !a.who - !b.who || late(b) - late(a) || b.mine.length - a.mine.length);
  return scrollList('div', { class: 'load' }, names.map((r) => h('div', { class: `load-row ${r.who ? '' : 'nobody'}` }, person(r.who),
    h('span', { class: 'load-bar' }, LOAD.map(([k, c, of]) => { const list = r.mine.filter((t) => of.includes(t.state)); return list.length > 0 && h('button', { class: c, title: `${r.who || '미지정'} · ${k} ${list.length}건`, 'aria-label': `${r.who || '미지정'} ${k} 작업 ${list.length}건 보기`, style: { width: `${(list.length / max) * 100}%` }, onclick: () => showTasks(`${r.who || '미지정'} · ${k}`, list, (t) => t.p.name, (t) => showTask(t, t.p, { link: true, onDone: load })) }, String(list.length)); })),
    h('b', {}, `${r.mine.length}건`))));
}

/** 모든 프로젝트를 같은 날짜 축에 놓는다. 한 줄이 프로젝트 하나, 막대 하나가 단계 하나다. */
function timeline(all) {
  const from = Math.min(...all.flatMap((p) => [num(p.start), ...p.phases.filter((f) => f.start).map((f) => num(f.start))])) - 1;
  const to = Math.max(...all.flatMap((p) => [num(p.deadline), num(p.today) <= num(p.deadline) + 60 ? num(p.today) : 0, num(p.expectedEnd ?? p.deadline)])) + 2;
  const at = (d) => `${((d - from) / (to - from)) * 100}%`, wide = to - from;
  const ticks = []; const gap = wide > 400 ? 0 : wide > 130 ? 14 : 7;
  if (gap) for (let d = Math.ceil((from - 4) / 7) * 7 + 4; d < to; d += gap) if (d >= from) ticks.push(d);
  const name = (d) => new Date(d * 864e5).toISOString().slice(5, 10);
  const marks = gap ? ticks.map((d) => [d, name(d)]) : months(from, to, 12).map((m) => [m.at, m.text]);
  const body = h('div', { class: 'port-body' });
  const pills = h('div', { class: 'people', role: 'group', 'aria-label': '상태' });
  const search = h('input', { type: 'search', placeholder: '프로젝트 찾기', 'aria-label': '프로젝트 찾기', value: query, oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } });
  const line = (p) => {
    const r = risks(p), done = p.status === '완료', lanes = [];
    const bars = p.phases.filter((f) => f.start && f.end).map((f) => { const a = num(f.start), b = num(f.end) + 1; let k = lanes.findIndex((end) => end <= a); if (k < 0) k = lanes.push(0) - 1; lanes[k] = b; return { f, a, b, k }; });
    const count = (v, cls = '') => h('span', { class: `n ${v ? cls : 'zero'}` }, String(v));
    return h('div', { class: 'port-row' },
      h('div', { class: 'port-name' }, h('a', { href: `/projects/${p.id}`, title: p.name }, p.name), tag(p.status)),
      h('div', { class: 'port-lane', style: { height: `${lanes.length * 26 + 14}px` } }, marks.map(([d]) => h('i', { class: 'wk', style: { left: at(d) } })),
        bars.map(({ f, a, b, k }) => h('span', { class: `port-bar ${barClass(f.state)}`, title: `${f.name} ${f.start} ~ ${f.end} · ${f.state} · ${pct(f.progress)}`, style: { left: at(a), width: `calc(${((b - a) / wide) * 100}% - 2px)`, top: `${k * 26 + 9}px` } }, h('i', { style: { width: pct(f.progress) } }), h('span', {}, f.name))),
        h('i', { class: 'now', style: { left: at(num(p.today) + .5) }, title: `${p.fixedDate ? '고정한 기준일' : '오늘'} ${p.today}` }), h('i', { class: 'due', style: { left: at(num(p.deadline) + 1) }, title: `마감일 ${p.deadline}` })),
      h('div', { class: 'pace' }, h('b', {}, pct(p.actual)), meter(p.actual, p.plan || undefined), h('span', { class: `small ${r.gap < 0 ? '' : 'muted'}` }, gapText(r.gap))),
      count(r.late.length, 'bad'), count(r.waiting.length), count(r.nobody.length),
      h('div', { class: 'port-due' }, h('b', { class: !done && p.daysLeft < 0 ? 'bad' : '' }, done ? '완료' : dday(p.daysLeft)), h('span', { class: `small ${p.slip > 0 && !done ? 'bad' : 'muted'}` }, p.slip > 0 && !done ? `${p.slip}일 초과 예상` : p.deadline.slice(5))));
  };
  const draw = () => {
    const n = (s) => all.filter((p) => s.includes(p.status)).length;
    const pill = (key, text, s) => (key === null || n(s) > 0) && h('button', { 'aria-pressed': String(filter === key), onclick: () => { filter = key; draw(); } }, text, h('span', {}, String(key === null ? all.length : n(s))));
    pills.replaceChildren(...[pill(null, '전체'), pill('지연', '지연', ['지연']), pill('주의', '주의', ['주의']), pill('진행', '정상 · 시작 전', ['정상', '시작 전']), pill('완료', '완료', ['완료'])].filter(Boolean));
    const list = all.filter((p) => (!filter || p.status === filter || (filter === '진행' && ['정상', '시작 전'].includes(p.status))) && p.name.toLowerCase().includes(query));
    body.replaceChildren(...(list.length ? list.map(line) : [h('p', { class: 'empty' }, '검색 결과 없음')]));
  };
  draw();
  return h('section', { class: 'card port' },
    h('header', {}, h('h2', {}, '프로젝트별 일정과 진행'), h('div', { class: 'filters' }, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'dash' }), '오늘'), h('span', {}, h('i', { class: 'v' }), '마감일')), pills, search)),
    h('div', { class: 'port-scroll' }, h('div', { class: 'port-row head' }, h('span', {}, '프로젝트'), h('div', { class: 'port-ticks' }, marks.map(([d, text]) => h('span', { style: { left: at(d) } }, text))), h('span', {}, '실제 / 계획 대비'), h('span', { class: 'n' }, '지연'), h('span', { class: 'n' }, '승인 대기'), h('span', { class: 'n' }, '미지정'), h('span', { class: 'n' }, '마감')), body));
}
