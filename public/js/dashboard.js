import { h, api, shell, failed, pct, tag, num, dday, tidy, setEveryone, person, meter, risks, barClass, gapText } from './common.js';
import { openUpload } from './upload.js';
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
  main.append(h('div', { class: 'stack' }, summary(all, open), projects(all, open), crew(all)));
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
  const key = h('div', { class: 'key' }, [['done', '완료'], ['run', '진행 중'], ['late', '지연'], ['todo', '예정']].map(([c, t]) => h('span', {}, h('i', { class: `ev-key ${c}` }), t)));
  const go = (day, view = work.view) => { work.day = day; work.view = view; draw(); };
  const order = (list) => { const names = [...new Set(list.map((x) => x.t.assignee ?? ''))], n = (who) => list.filter((x) => (x.t.assignee ?? '') === who); return names.sort((a, b) => !a - !b || n(b).filter((x) => x.t.state === '지연').length - n(a).filter((x) => x.t.state === '지연').length || n(b).length - n(a).length || a.localeCompare(b)).map((who) => [who, n(who)]); };
  const head = (d) => h('button', { class: `wd ${off.has(d) || dow(d) % 6 === 0 ? 'rest' : ''} ${d === today ? 'today' : ''}`, 'aria-pressed': String(work.view === 'day' && d === work.day), title: off.get(d), 'aria-label': `${md(d)} 작업 ${on(d).length}건`, onclick: () => go(d, 'day') }, h('span', {}, '일월화수목금토'[dow(d)]), h('b', {}, String(new Date(d * 864e5).getUTCDate())), h('em', {}, on(d).length ? `${on(d).length}건` : ''));

  function draw() {
    const mon = work.day - (dow(work.day) + 6) % 7, week = Array.from({ length: 7 }, (_, i) => mon + i);
    seg.replaceChildren(...[['day', '일'], ['week', '주']].map(([k, name]) => h('button', { 'aria-pressed': String(work.view === k), onclick: () => go(work.day, k) }, name)));
    key.hidden = work.view === 'day';
    title.textContent = work.view === 'day' ? `${md(work.day)} (${'일월화수목금토'[dow(work.day)]})` : `${md(mon)} ~ ${md(mon + 6)}`;
    body.replaceChildren(...(work.view === 'day' ? [h('div', { class: 'wd-row' }, week.map(head)), dayView(work.day)] : [weekView(mon, week)]));
  }
  function dayView(d) {
    const list = on(d), rank = (x) => (x.done ? 4 : x.t.state === '지연' ? 0 : x.b === d ? 1 : x.a === d ? 2 : 3);
    const note = (x) => (x.done ? ['완료', 'ok'] : late(x) ? [`${num(x.t.p.today) - x.b}일 지남`, 'bad'] : x.t.state === '지연' && !x.t.progress ? [`시작 ${x.t.late}일 늦음`, 'bad'] : x.b === d ? [d === today ? '오늘 종료' : '이날 종료', 'ends'] : x.a === d ? [d === today ? '오늘 시작' : '이날 시작', ''] : [`${x.b - d}일 남음`, '']);
    if (!list.length) return h('p', { class: 'empty' }, off.get(d) ?? '이날 작업 없음');
    return h('div', { class: 'dv' }, h('div', { class: 'dv-row head' }, ['담당자', '작업', '프로젝트', '기간', '진행률', '상태'].map((x) => h('span', {}, x))),
      order(list).map(([who, mine]) => h('div', { class: 'dv-who' }, h('div', { class: 'dv-name' }, person(who)), h('div', {}, mine.sort((x, y) => rank(x) - rank(y) || x.b - y.b).map((x) => { const [text, cls] = note(x); return h('button', { class: `dv-row ${x.done ? 'fin' : ''}`, onclick: () => show(x.t) }, h('b', { title: x.t.name }, x.t.name), h('span', { class: 'muted' }, [x.t.p.name, x.t.phase].filter(Boolean).join(' · ')), h('span', { class: 'muted when' }, `${x.t.start.slice(5)} ~ ${x.t.end.slice(5)}`), h('span', { class: 'prog' }, meter(x.t.progress), pct(x.t.progress)), h('em', { class: cls }, text)); })))));
  }
  function weekView(mon, week) {
    const end = mon + 6, here = today >= mon && today <= end, old = here ? tasks.filter((x) => late(x) && x.b < mon) : [];
    const list = tasks.filter((x) => x.a <= end && x.b >= mon), cols = { 'grid-template-columns': `112px ${old.length ? '210px ' : ''}repeat(5, minmax(0, 1fr)) 44px 44px` }, c0 = old.length ? 3 : 2;
    const bar = (x, col, row) => h('button', { class: `ev ${barClass(x.t.state)} ${col === 2 && c0 === 3 ? '' : `${x.a < mon ? 'more-l' : ''} ${x.b > end ? 'more-r' : ''}`}`, title: `${x.t.name} · ${x.t.p.name} · ${x.t.start} ~ ${x.t.end} · ${x.t.state} ${pct(x.t.progress)}`, style: { 'grid-column': typeof col === 'number' ? String(col) : col, 'grid-row': row }, onclick: () => show(x.t) }, h('span', { class: 'what' }, x.t.name), h('small', {}, x.t.p.name));
    const line = ([who, mine]) => {
      const ends = [], cap = who ? 5 : 3, before = mine.filter((x) => x.b < mon), now = mine.filter((x) => x.b >= mon).sort((x, y) => (y.t.state === '지연') - (x.t.state === '지연') || x.a - y.a || y.b - x.b);
      const put = now.map((x) => { let i = ends.findIndex((l) => l.every(([a, b]) => x.a > b || x.b < a)); if (i < 0) i = ends.push([]) - 1; ends[i].push([x.a, x.b]); return { x, i }; });
      const rows = Math.max(1, Math.min(cap, Math.max(ends.length, before.length))), rest = put.filter((q) => q.i >= rows).length + Math.max(0, before.length - rows);
      return h('div', { class: 'wk-line', style: { ...cols, 'grid-template-rows': `${rows > 1 ? 8 : 13}px repeat(${rows}, 30px) ${rest ? 26 : rows > 1 ? 8 : 13}px` } },
        week.map((d, i) => h('i', { class: `wcell ${dow(d) % 6 === 0 || off.has(d) ? 'rest' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + c0 } })),
        h('div', { class: 'wname' }, person(who), h('span', { class: 'muted small' }, `${mine.length}건`)),
        before.slice(0, rows).map((x, i) => bar(x, 2, i + 2)),
        put.filter((q) => q.i < rows).map(({ x, i }) => bar(x, `${Math.max(x.a, mon) - mon + c0} / ${Math.min(x.b, end) - mon + c0 + 1}`, i + 2)),
        rest > 0 && h('button', { class: 'ev-more', style: { 'grid-column': `${c0} / span 2`, 'grid-row': rows + 2 }, onclick: () => openList(`${who || '담당자 미지정'} · ${md(mon)} ~ ${md(end)}`, mine.map((x) => x.t)) }, `외 ${rest}건 더 보기`));
    };
    const rows = order([...new Set([...old, ...list])]);
    return h('div', { class: 'wk-scroll' }, h('div', { class: 'wk-view' }, h('div', { class: 'wk-head', style: cols }, h('span', {}, '담당자'), old.length > 0 && h('span', {}, '지난주까지 못 끝낸 작업'), week.map(head)), rows.length ? rows.map(line) : h('p', { class: 'empty' }, '이 주에 작업 없음')));
  }
  draw();
  const step = (n) => go(work.day + n * (work.view === 'day' ? 1 : 7));
  return h('section', { class: 'card crew' }, h('header', {}, h('div', { class: 'crew-title' }, h('h2', {}, '담당자별 작업'), title),
    h('div', { class: 'cal-tools' }, key, seg,
      h('div', { class: 'cal-nav' }, h('button', { class: 'btn', 'aria-label': '이전', onclick: () => step(-1) }, '‹'), h('button', { class: 'btn', onclick: () => go(today) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음', onclick: () => step(1) }, '›')))), body);
}
