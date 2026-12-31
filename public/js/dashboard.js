import { h, api, shell, failed, pct, tag, num, dday, tidy, setEveryone, person, risks, barClass, gapText } from './common.js';
import { openUpload } from './upload.js';
import { showTask, showTasks } from './calendar.js';

const { main } = await shell({ current: 'dashboard' });
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '';
/** 건수를 누르면 그 작업들을 연다. 건수와 목록은 같은 배열이다. */
const LISTS = [['지연', (t) => t.state === '지연', 'bad'], ['승인 대기', (t) => t.input === '승인 요청', ''], ['담당자 미지정', (t) => !t.assignee, '']];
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
    main.append(h('section', { class: 'card empty' }, h('h2', {}, '등록된 프로젝트 없음'), h('p', {}, '엑셀 양식 작성 후 새 프로젝트로 등록')));
    return;
  }
  const open = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p }))).filter((t) => t.state !== '완료').sort((a, b) => (a.end ?? '9').localeCompare(b.end ?? '9'));
  main.append(h('div', { class: 'stack' }, summary(all, open), projects(all, open), people(open)));
}
function openList(title, list) { showTasks(title, list, (t) => t.p.name, (t) => showTask(t, t.p, { link: true, onDone: load })); }
function over(p) { return p.status !== '완료' && p.slip > 0; }

function summary(all, open) {
  const late = all.filter(over), cell = (label, n, unit, cls, onclick) => h(onclick ? 'button' : 'div', { class: 'kpi', disabled: onclick && !n ? true : null, onclick }, h('span', { class: 'label' }, label), h('span', { class: `num ${n ? cls : 'zero'}` }, n, h('small', {}, unit)));
  return h('section', { class: 'kpis sum', 'aria-label': '전체 요약' },
    cell('프로젝트', all.length, '개', ''), cell('마감 초과 예상', late.length, '개', 'bad'),
    LISTS.map(([k, of, cls]) => { const list = open.filter(of); return cell(k === '지연' ? '지연 작업' : k, list.length, '건', cls, () => openList(k, list)); }));
}

/** 한 줄이 프로젝트 하나. 단계는 칸 네 개로, 칸이 찬 만큼 진행된 것이다. */
function projects(all, open) {
  const body = h('div', { class: 'pj-body' }), pills = h('div', { class: 'people', role: 'group', 'aria-label': '상태' });
  const line = (p) => {
    const done = p.status === '완료', gap = risks(p).gap, mine = open.filter((t) => t.p.id === p.id);
    const checks = LISTS.map(([k, of, cls]) => [k, mine.filter(of), cls]).filter(([, list]) => list.length);
    return h('div', { class: 'pj' },
      h('div', { class: 'pj-name' }, h('a', { href: `/projects/${p.id}`, title: p.name }, p.name), tag(p.status)),
      h('div', { class: 'pj-pct' }, h('b', {}, pct(p.actual)), h('span', { class: 'small muted' }, done ? '' : `계획보다 ${gapText(gap)}`)),
      h('div', { class: 'pj-steps' }, p.phases.map((f) => h('div', { class: `step ${barClass(f.state)}`, title: `${f.name} · ${f.state} · ${pct(f.progress)}${f.start ? ` · ${f.start} ~ ${f.end}` : ''}` }, h('span', {}, f.name, h('em', {}, f.state === '완료' ? '완료' : f.progress > 0 || ['진행 중', '지연'].includes(f.state) ? pct(f.progress) : '')), h('i', {}, h('u', { style: { width: pct(f.progress) } }))))),
      h('div', { class: 'pj-due' }, h('b', { class: !done && p.daysLeft < 0 ? 'bad' : '' }, done ? '완료' : dday(p.daysLeft)), h('span', { class: `small ${over(p) ? 'bad' : 'muted'}` }, over(p) ? `${p.slip}일 초과 예상` : p.deadline.slice(5))),
      h('div', { class: 'pj-check' }, checks.length ? checks.map(([k, list, cls]) => h('button', { class: cls, onclick: () => openList(`${p.name} · ${k}`, list) }, k.replace('담당자 ', ''), h('b', {}, list.length))) : h('span', { class: 'muted' }, '없음')));
  };
  const search = h('input', { type: 'search', placeholder: '프로젝트 찾기', 'aria-label': '프로젝트 찾기', value: query, oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } });
  function draw() {
    const kinds = ORDER.filter((s) => all.some((p) => p.status === s)), n = (s) => all.filter((p) => p.status === s).length;
    if (filter && !kinds.includes(filter)) filter = null;
    pills.replaceChildren(...(kinds.length > 1 ? [null, ...kinds] : []).map((k) => h('button', { 'aria-pressed': String(filter === k), onclick: () => { filter = k; draw(); } }, k ?? '전체', h('span', {}, String(k ? n(k) : all.length)))));
    const list = all.filter((p) => (!filter || p.status === filter) && p.name.toLowerCase().includes(query));
    body.replaceChildren(...(list.length ? list.map(line) : [h('p', { class: 'empty' }, '검색 결과 없음')]));
  }
  draw();
  return h('section', { class: 'card pjs' }, h('header', {}, h('h2', {}, '프로젝트'), h('div', { class: 'filters' }, pills, all.length > 6 && search)),
    h('div', { class: 'pj head' }, h('span', {}, '프로젝트'), h('span', {}, '진행률'), h('span', {}, '단계'), h('span', {}, '마감'), h('span', {}, '확인할 작업')), body);
}

/** 사람마다 지금 하는 작업, 다음 작업, 남은 건수. 끝낸 작업은 세지 않는다. */
function people(open) {
  const names = [...new Set(open.map((t) => t.assignee).filter(Boolean))], none = open.filter((t) => !t.assignee);
  const rows = names.map((who) => { const mine = open.filter((t) => t.assignee === who), now = mine.filter((t) => ['지연', '진행 중', '입력 확인'].includes(t.state)).sort((a, b) => (b.state === '지연') - (a.state === '지연')); return { who, mine, now, late: now.filter((t) => t.state === '지연').length, next: mine.filter((t) => !now.includes(t)).sort((a, b) => (a.start ?? '9').localeCompare(b.start ?? '9'))[0] }; });
  rows.sort((a, b) => b.late - a.late || b.now.length - a.now.length || b.mine.length - a.mine.length);
  const task = (t, note, cls = '') => h('button', { class: 'job', title: `${t.name} · ${t.p.name}`, onclick: () => showTask(t, t.p, { link: true, onDone: load }) }, h('b', {}, t.name), h('span', { class: 'muted' }, t.p.name), h('em', { class: cls }, note));
  const when = (t) => { if (t.state === '지연') return t.overdue ? `${num(t.p.today) - num(t.end)}일 지남` : `시작 ${t.late}일 늦음`; return t.end ? `${t.end.slice(5)}까지` : ''; };
  return h('section', { class: 'card crew' }, h('header', {}, h('h2', {}, '담당자별 작업'), none.length > 0 && h('button', { class: 'btn text', onclick: () => openList('담당자 미지정', none) }, `담당자 미지정 ${none.length}건`)),
    h('div', { class: 'cr head' }, h('span', {}, '담당자'), h('span', {}, '지금 하는 작업'), h('span', {}, '다음 작업'), h('span', {}, '남은 작업')),
    rows.length ? rows.map((r) => h('div', { class: 'cr' }, person(r.who),
      h('div', { class: 'jobs' }, r.now.length ? r.now.slice(0, 2).map((t) => task(t, when(t), t.state === '지연' ? 'bad' : '')) : h('span', { class: 'muted' }, '없음'), r.now.length > 2 && h('button', { class: 'more', onclick: () => openList(`${r.who} · 지금 하는 작업`, r.now) }, `외 ${r.now.length - 2}건`)),
      h('div', { class: 'jobs' }, r.next ? task(r.next, r.next.start ? `${r.next.start.slice(5)} 시작` : '') : h('span', { class: 'muted' }, '없음')),
      h('button', { class: 'left', onclick: () => openList(`${r.who} · 남은 작업`, r.mine) }, `${r.mine.length}건`))) : h('p', { class: 'empty' }, '담당자가 지정된 남은 작업 없음'));
}
