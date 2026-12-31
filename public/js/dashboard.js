import { h, api, shell, failed, pct, tag, num, dday, tidy, setEveryone, person, risks, barClass, gapText } from './common.js';
import { openUpload } from './upload.js';
import { donut } from './charts.js';
import { showTask, showTasks } from './calendar.js';

const { main } = await shell({ current: 'dashboard' });
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '';
const work = {};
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

/** 맨 위: 왼쪽은 전체 작업의 상태, 오른쪽은 생산성. 생산성은 오늘까지 계획한 작업일 가운데 실제로 해낸 비율이다. */
function summary(all) {
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p }))), states = ['완료', '진행 중', '지연', '예정', '입력 확인', '일정 없음'];
  const by = (s) => tasks.filter((t) => t.state === s), sum = (list, f) => list.reduce((n, t) => n + f(t), 0);
  const live = all.filter((p) => p.plan > 0 && p.status !== '완료'), mine = tasks.filter((t) => live.includes(t.p) && t.days);
  const rate = (actual, plan) => (plan > 0 ? actual / plan : null), days = sum(mine, (t) => t.days);
  const one = (name, actual, plan, late, href) => { const v = rate(actual, plan); return h(href ? 'a' : 'div', { class: `ring ${href ? '' : 'whole'}`, href }, ring(v, late), h('b', {}, name), h('span', {}, v === null ? '시작 전' : `계획 ${pct(plan)} · 실제 ${pct(actual)}`)); };
  const first = 4, item = (p) => one(p.name, p.actual, p.plan, p.status === '지연', `/projects/${p.id}`), rings = h('div', { class: 'rings' }, days > 0 && all.length > 1 && one('전체', sum(mine, (t) => t.done) / days, sum(mine, (t) => t.plan * t.days) / days, false), all.slice(0, first).map(item));
  const more = all.length > first && h('button', { class: 'rings-more', onclick: () => { rings.append(...all.slice(first).map(item)); more.remove(); } }, `외 프로젝트 ${all.length - first}개 더 보기`);
  return h('div', { class: 'over' },
    h('section', { class: 'card' }, h('h2', {}, '작업 현황'), donut(Object.fromEntries(states.map((k) => [k, by(k).length])), (k) => openList(k, by(k)))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '생산성'), h('span', { class: 'muted' }, '계획 대비 실적')), rings, more));
}
/** 고리 하나. 다 차면 계획만큼 한 것이다. */
function ring(v, late) {
  const r = 58, c = 2 * Math.PI * r;
  return h('svg', { viewBox: '0 0 140 140', role: 'img', 'aria-label': v === null ? '시작 전' : `계획 대비 ${pct(v)}` },
    h('circle', { cx: 70, cy: 70, r, fill: 'none', stroke: '#ebebe8', 'stroke-width': 15 }),
    v > 0 && h('circle', { cx: 70, cy: 70, r, fill: 'none', 'stroke-width': 15, 'stroke-dasharray': `${Math.min(1, v) * c} ${c}`, transform: 'rotate(-90 70 70)', style: { stroke: late ? 'var(--late)' : v >= 1 ? 'var(--done)' : 'var(--run)' } }),
    h('text', { x: 70, y: 80, 'text-anchor': 'middle' }, v === null ? '-' : pct(v)));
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
