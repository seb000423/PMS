import { h, api, shell, failed, pct, tag, num, dday, tidy, setEveryone, person, risks, barClass, gapText } from './common.js';
import { openUpload } from './upload.js';
import { showTask, showTasks } from './calendar.js';

const { main } = await shell({ current: 'dashboard' });
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '';
const work = {}, STEPS = new URLSearchParams(location.search).get('step') === 'dots' ? 'stops' : 'fill';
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
  main.append(h('div', { class: 'stack' }, summary(all), projects(all, open), crew(all)));
}
function openList(title, list) { showTasks(title, list, (t) => t.p.name, (t) => showTask(t, t.p, { link: true, onDone: load })); }
function why(k, t) { return k === '지연' ? (t.overdue ? `${t.late}일 지남` : `시작 ${t.late}일 늦음`) : k === '승인 대기' ? (t.end ? `${t.end.slice(5)}까지` : '일정 없음') : t.start ? `${t.start.slice(5)} 시작` : '일정 없음'; }
function over(p) { return p.status !== '완료' && p.slip > 0; }

/** 맨 위: 지금 진행 중인 프로젝트가 몇 개이고, 상태마다 어느 프로젝트인지. */
function summary(all) {
  const color = { 지연: 'var(--late)', 주의: 'var(--warn)', 정상: 'var(--run)', '시작 전': 'var(--todo)', 완료: 'var(--done)' };
  const groups = ORDER.map((k) => [k, all.filter((p) => p.status === k)]).filter(([k, list]) => list.length || k === '지연' || k === '정상' || k === '완료');
  const going = all.filter((p) => !['완료', '시작 전'].includes(p.status)).length, cap = 3;
  return h('section', { class: 'now-pj', 'aria-label': '프로젝트 진행 현황' },
    h('div', { class: 'card' }, ring(groups.map(([k, list]) => [list.length / all.length, color[k]]), `${going}개`, { label: `진행 중인 프로젝트 ${going}개`, cap: '진행 중' })),
    groups.map(([k, list]) => h('div', { class: 'card' }, h('h2', {}, k), h('b', { style: { color: list.length ? color[k] : 'var(--ink-3)' } }, `${list.length}개`),
      list.slice(0, cap).map((p) => h('a', { href: `/projects/${p.id}` }, p.name)), list.length > cap && h('span', { class: 'muted' }, `외 ${list.length - cap}개`))));
}
/** 고리 하나. parts는 [비율, 색]이고 차례로 이어 그린다. */
function ring(parts, text, { label, cap }) {
  const r = 58, c = 2 * Math.PI * r, live = parts.filter(([v]) => v > 0), gap = live.length > 1 ? 3 : 0; let at = 0;
  return h('svg', { class: 'ring', viewBox: '0 0 140 140', role: 'img', 'aria-label': label },
    h('circle', { cx: 70, cy: 70, r, fill: 'none', stroke: '#e6e6e2', 'stroke-width': 16 }),
    live.map(([v, stroke]) => { const len = Math.min(1, v) * c, el = h('circle', { cx: 70, cy: 70, r, fill: 'none', 'stroke-width': 16, 'stroke-dasharray': `${Math.max(1, len - gap)} ${c}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 70 70)', style: { stroke } }); at += len; return el; }),
    h('text', { x: 70, y: cap ? 74 : 82, 'text-anchor': 'middle' }, text), cap && h('text', { x: 70, y: 95, 'text-anchor': 'middle', class: 'cap' }, cap));
}

/** 한 줄이 프로젝트 하나. 단계마다 이름과 진행률을 적는다. */
function projects(all, open) {
  const body = h('div', { class: 'pj-body' }), pills = h('div', { class: 'people', role: 'group', 'aria-label': '상태' });
  const line = (p) => {
    const done = p.status === '완료', gap = risks(p).gap, mine = open.filter((t) => t.p.id === p.id);
    const checks = LISTS.map(([k, of, cls]) => [k, mine.filter(of), cls]).filter(([, list]) => list.length);
    return h('div', { class: 'pj' },
      h('div', { class: 'pj-name' }, h('a', { href: `/projects/${p.id}`, title: p.name }, p.name), tag(p.status)),
      h('div', { class: 'pj-pct' }, h('b', {}, pct(p.actual)), h('span', { class: 'small muted' }, done ? '' : `계획보다 ${gapText(gap)}`)),
      h('div', { class: `pj-steps ${STEPS}` }, p.phases.map((f) => h('div', { class: `step ${barClass(f.state)}`, style: { '--v': pct(f.progress) }, title: `${f.name} · ${f.state} · ${pct(f.progress)}${f.start ? ` · ${f.start} ~ ${f.end}` : ''}` }, h('i', { 'aria-hidden': 'true' }), h('span', {}, f.name), h('b', {}, f.state === '완료' ? '완료' : f.progress > 0 || ['진행 중', '지연'].includes(f.state) ? pct(f.progress) : '예정')))),
      h('div', { class: 'pj-due' }, h('b', { class: !done && p.daysLeft < 0 ? 'bad' : '' }, done ? '완료' : dday(p.daysLeft)), h('span', { class: `small ${over(p) ? 'bad' : 'muted'}` }, over(p) ? `${p.slip}일 초과 예상` : p.deadline.slice(5))),
      h('div', { class: 'pj-check' }, checks.length ? checks.map(([k, list, cls]) => h('button', { class: cls, 'aria-expanded': String(work.open === `${p.id} ${k}`), 'data-key': `${p.id} ${k}`, onclick: (e) => { const { key } = e.currentTarget.dataset; work.open = work.open === key ? null : key; draw(); body.querySelector(`[data-key="${key}"]`)?.focus(); } }, k.replace('담당자 ', ''), h('b', {}, list.length))) : h('span', { class: 'muted' }, '없음')),
      checks.filter(([k]) => work.open === `${p.id} ${k}`).map(([k, list]) => h('ul', { class: 'pj-open', 'aria-label': `${p.name} ${k}` }, list.map((t) => h('li', {}, h('button', { onclick: () => showTask(t, t.p, { link: true, onDone: load }) }, person(t.assignee), h('b', {}, t.name), h('span', { class: 'muted' }, t.phase), h('span', { class: k === '지연' ? 'bad' : '' }, why(k, t))))))));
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

/** 담당자별 작업을 하루나 한 주로 본다. 날짜 칸을 누르면 그날 목록으로 간다. */
function crew(all) {
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p }))).filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end), done: t.state === '완료' }));
  // 오늘은 실제 날짜다. 모든 프로젝트가 기준일을 고정했을 때만 그 기준일을 쓴다.
  const live = all.filter((p) => !p.fixedDate), today = num((live.length ? live : all).map((p) => p.today).sort().at(-1));
  const dow = (d) => (d + 4) % 7, md = (d) => { const x = new Date(d * 864e5); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일`; };
  const off = new Map(all.flatMap((p) => p.holidays.map((x) => [num(x.date), x.name])));
  work.day ??= today; work.view ??= matchMedia('(max-width: 820px)').matches ? 'day' : 'week';
  const show = (t) => showTask(t, t.p, { link: true, onDone: load }), late = (x) => x.t.state === '지연' && x.b < num(x.t.p.today);
  const on = (d) => tasks.filter((x) => (x.a <= d && x.b >= d) || (d === today && late(x)));
  const title = h('h2', { 'aria-live': 'polite' }), body = h('div', {}), seg = h('div', { class: 'seg', role: 'group', 'aria-label': '보기 방식' });
  const go = (day, view = work.view) => { work.day = day; work.view = view; draw(); };
  const order = (list) => { const names = [...new Set(list.map((x) => x.t.assignee ?? ''))], n = (who) => list.filter((x) => (x.t.assignee ?? '') === who); return names.sort((a, b) => !a - !b || n(b).filter((x) => x.t.state === '지연').length - n(a).filter((x) => x.t.state === '지연').length || n(b).length - n(a).length || a.localeCompare(b)).map((who) => [who, n(who)]); };
  const head = (d) => h('button', { class: `wd ${off.has(d) || dow(d) % 6 === 0 ? 'rest' : ''} ${d === today ? 'today' : ''}`, 'aria-pressed': String(work.view === 'day' && d === work.day), title: off.get(d), 'aria-label': `${d === today ? '오늘 ' : ''}${md(d)} 작업 ${on(d).length}건`, onclick: () => go(d, 'day') }, h('b', {}, `${new Date(d * 864e5).getUTCDate()}일 (${'일월화수목금토'[dow(d)]})`), d === today && h('strong', {}, '오늘'), h('em', {}, (off.has(d) && (off.get(d) || '휴일')) || (on(d).length ? `${on(d).length}건` : '없음')));

  function draw() {
    const mon = work.day - (dow(work.day) + 6) % 7, week = Array.from({ length: 7 }, (_, i) => mon + i);
    seg.replaceChildren(...[['day', '일'], ['week', '주']].map(([k, name]) => h('button', { 'aria-pressed': String(work.view === k), onclick: () => go(work.day, k) }, name)));
    title.textContent = work.view === 'day' ? `${md(work.day)} (${'일월화수목금토'[dow(work.day)]})` : `${md(mon)} ~ ${md(mon + 6)}`;
    const days = week.slice(5).some((d) => tasks.some((x) => x.a >= mon + 5 && x.a <= d && x.b >= d)) || work.day >= mon + 5 ? week : week.slice(0, 5);
    const list = work.view === 'day' ? on(work.day) : tasks.filter((x) => (x.a <= mon + 6 && x.b >= mon) || (today >= mon && today <= mon + 6 && late(x)));
    body.replaceChildren(h('div', { class: 'wd-row', style: { 'grid-template-columns': `repeat(${days.length}, minmax(0, 1fr))` } }, days.map(head)),
      list.length ? h('div', { class: 'pc-grid' }, order(list).map(card)) : h('p', { class: 'empty' }, work.view === 'day' ? '이날 작업 없음' : '이 주에 작업 없음'));
  }
  /** 언제까지인지를 날짜 대신 말로 적는다. */
  function when(x) {
    const day = (d) => (d === today ? '오늘' : d === today + 1 ? '내일' : `${md(d)}(${'일월화수목금토'[dow(d)]})`);
    if (late(x)) return `${num(x.t.p.today) - x.b}일 지남`;
    if (x.t.state === '지연') return `시작 ${x.t.late}일 늦음`;
    return x.t.state === '예정' ? `${day(x.a)} 시작` : `${day(x.b)}까지`;
  }
  /** 담당자 한 명이 카드 하나. 여러 프로젝트를 맡으면 프로젝트마다 묶고, 프로젝트는 하나도 감추지 않는다. */
  function card([who, mine]) {
    const rank = (x) => (x.t.state === '지연' ? 0 : x.t.state === '예정' ? 2 : 1), name = who || '담당자 미지정', cap = 4, open = mine.filter((x) => !x.done), done = mine.filter((x) => x.done);
    const left = open.sort((x, y) => rank(x) - rank(y) || (rank(x) === 2 ? x.a - y.a : x.b - y.b)), jobs = [...Map.groupBy(left, (x) => x.t.p.id).values()];
    const count = [['지연', 'bad'], ['진행 중', ''], ['예정', '']].map(([k, c]) => [k, c, left.filter((x) => x.t.state === k).length]).filter(([, , n]) => n);
    const row = (x) => h('li', {}, h('button', { onclick: () => show(x.t), title: `${x.t.name} · ${x.t.p.name}` }, tag(x.t.state), h('b', {}, x.t.name), h('span', { class: `pc-when ${x.t.state === '지연' ? 'late-text' : ''}` }, h('b', {}, when(x)), x.t.state !== '예정' && h('small', {}, pct(x.t.progress)))));
    return h('article', { class: 'pc' }, h('header', {}, h('div', {}, person(who), jobs.length > 1 && h('b', {}, `프로젝트 ${jobs.length}개`)), h('span', {}, count.length ? count.map(([k, c, n]) => h('span', { class: c }, `${k} ${n}`)) : h('span', {}, '남은 작업 없음'))),
      jobs.map((list) => { const { p } = list[0].t; return h('section', { class: 'pc-job' }, h('h3', {}, h('a', { href: `/projects/${p.id}` }, p.name), list.length > cap && h('button', { onclick: () => openList(`${name} · ${p.name}`, list.map((x) => x.t)) }, `외 ${list.length - cap}건`)), h('ul', {}, list.slice(0, cap).map(row))); }),
      done.length > 0 && h('footer', {}, h('button', { onclick: () => openList(`${name} · 완료`, done.map((x) => x.t)) }, `완료 ${done.length}건`)));
  }
  draw();
  const step = (n) => go(work.day + n * (work.view === 'day' ? 1 : 7));
  return h('section', { class: 'card crew' }, h('header', {}, h('div', { class: 'crew-title' }, h('h2', {}, '담당자별 작업'), title),
    h('div', { class: 'cal-tools' }, seg,
      h('div', { class: 'cal-nav' }, h('button', { class: 'btn', 'aria-label': '이전', onclick: () => step(-1) }, '‹'), h('button', { class: 'btn', onclick: () => go(today) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음', onclick: () => step(1) }, '›')))), body);
}
