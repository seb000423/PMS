import { h, api, shell, failed, dialog, pct, tag, tags, inState, label, barClass, meter, num, dday, when, monthRow, tidy, scrollList, person, setEveryone } from './common.js';
import { openUpload, changeList, changeText } from './upload.js';
import { sCurve, donut } from './charts.js';
import { calendarCard, showTask, showTasks } from './calendar.js';
import { addTask, editProject, quickStatus } from './edit.js';

const id = Number(location.pathname.split('/').pop());
const LOAD = [['완료', 'done'], ['진행 중', 'run'], ['지연', 'late'], ['예정', 'todo']];
const VIEWS = [['overview', '종합 현황'], ['schedule', '일정 (간트)'], ['calendar', '일정 (캘린더)'], ['people', '담당자별 작업'], ['history', '업데이트 이력']];
const { user, main, setNav } = await shell({ project: true });
let p, state = { status: '', who: '', q: '', person: '전체', month: null, open: new Set() };
addEventListener('hashchange', () => { if (p) render(); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { if (e.defaultPrevented) return; e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && p && !document.querySelector('dialog')) update(f); });

async function load() { try { p = tidy(await api('GET', `/api/projects/${id}`)); setEveryone(p.everyone); render(); } catch (e) { failed(main, e); } }
function update(file) { openUpload({ project: p, file, onDone: load }); }

function render() {
  const view = VIEWS.find(([v]) => v === location.hash.slice(1))?.[0] ?? 'overview';
  setNav(VIEWS, view, p.name); document.title = `${p.name} · ONE PMS`;
  const up = p.uploads[0];
  main.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('div', { class: 'title' }, h('h1', {}, p.name), tag(p.status)),
        h('p', { class: 'sub' }, `최근 업데이트 ${when(up.at)}`, p.fixedDate && ` · 기준일 ${p.today} 고정`,
          p.warnings.length > 0 && [' · ', h('button', { class: 'linkish', onclick: showWarnings }, `엑셀 확인 필요 ${p.warnings.length}건`)])),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => editProject({ p, onDone: load }) }, '프로젝트 편집'),
        h('a', { class: 'btn', href: `/api/projects/${id}/file` }, '지금 엑셀 받기'), h('button', { class: 'btn', onclick: () => update() }, '엑셀로 업데이트'), view !== 'schedule' && view !== 'calendar' && addButton())),
    h('div', { class: 'stack' },
      { overview, schedule, calendar, people, history }[view]()));
}

function showWarnings() {
  dialog('엑셀 확인 필요', (box, close) => box.append(h('h2', {}, '엑셀 확인 필요'), h('ul', { class: 'plain' }, p.warnings.map((w) => h('li', {}, w))), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}

function kpi(name, value, unit, note, tone, isDate, open) {
  return h(open ? 'button' : 'div', { class: 'kpi', onclick: open || null }, h('span', { class: 'label' }, name), h('span', { class: `num ${isDate ? 'date' : ''}` }, value, unit && h('small', {}, unit)), h('span', { class: `note ${tone ?? ''}` }, note));
}
function detail(t) { showTask(t, p, { onDone: load }); }
function taskName(t) { return h('button', { class: 'name', onclick: () => detail(t) }, t.name); }
function status(t) { return quickStatus({ p, t, onDone: load }); }
const addButton = () => h('button', { class: 'btn primary', onclick: () => addTask({ p, onDone: load }) }, '작업 추가');
function whoTask(t) { return h('span', { class: 'who-what' }, person(t.assignee), taskName(t)); }
function left(end) { return end ? dday(num(end) - num(p.today)) : '일정 없음'; }

function overview() {
  const gap = Math.round(p.actual * 100) - Math.round(p.plan * 100), c = p.counts, rest = p.tasks.length - c['완료'];
  const overdue = p.tasks.filter((t) => t.overdue).length;
  const lateTasks = p.tasks.filter((t) => t.state === '지연').sort((x, y) => y.late - x.late);
  const doing = p.tasks.filter((t) => t.state === '진행 중').sort((x, y) => num(x.end) - num(y.end));
  const urgent = [...new Set([...lateTasks, ...p.tasks.filter((t) => ['입력 확인', '일정 없음'].includes(t.state) || (t.state !== '완료' && ['승인 요청', '반려'].includes(t.input)))])];
  const doingNow = doing.filter((t) => !urgent.includes(t));
  const next = p.tasks.filter((t) => t.state === '예정').sort((x, y) => num(x.start) - num(y.start));
  return [
    h('div', { class: 'kpis' },
      kpi('실제 진행률', pct(p.actual), '', `계획 ${pct(p.plan)}${gap ? `보다 ${Math.abs(gap)}%p ${gap > 0 ? '빠름' : '느림'}` : '와 같음'}`, gap < 0 ? 'bad' : gap > 0 ? 'good' : ''),
      kpi('지연 작업', String(c['지연']), '건', c['지연'] ? [overdue && `종료일 지남 ${overdue}건`, c['지연'] - overdue && `시작 늦음 ${c['지연'] - overdue}건`].filter(Boolean).join(', ') : '늦어진 작업 없음', c['지연'] ? 'bad' : 'good', false, lateTasks.length && (() => openList('지연 작업', lateTasks))),
      kpi('남은 작업', String(rest), '건', `진행 중 ${c['진행 중']}건, 승인 대기 ${p.awaiting}건`, '', false, rest && (() => openList('남은 작업', p.tasks.filter((t) => t.state !== '완료')))),
      kpi('완료 예정일', p.expectedEnd ?? '-', '', !p.expectedEnd ? '일정이 있는 작업 없음' : p.slip > 0 ? `마감보다 ${p.slip}일 늦음` : p.slip ? `마감보다 ${-p.slip}일 빠름` : '마감일에 맞게 끝남', p.slip > 0 ? 'bad' : 'good', true),
      kpi('마감까지', dday(p.daysLeft), '', `마감일 ${p.deadline}`, p.daysLeft < 0 && p.status !== '완료' ? 'bad' : '')),
    h('div', { class: 'three' },
      taskBox('지연 · 확인할 작업', urgent, (t) => (!t.end ? '' : t.overdue || t.state !== '지연' ? `${md(t.end)} 종료` : `${md(t.start)} 시작`), (t) => (t.state === '지연' ? (t.overdue ? `${t.late}일 지남` : t.late ? `시작 ${t.late}일 지남` : '오늘 시작') : left(t.end)), '확인할 작업 없음', 'bad'),
      taskBox('진행 중 작업', doingNow, (t) => `${md(t.start)} ~ ${md(t.end)}`, (t) => left(t.end), '진행 중인 작업 없음'),
      taskBox('예정 작업', next, (t) => `${md(t.start)} ~ ${md(t.end)}`, (t) => `${num(t.start) - num(p.today)}일 뒤`, '예정 작업 없음')),
    h('div', { class: 'charts flip' },
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '상태별 작업')), donut(c, pickState())),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '담당자별 업무량'), h('div', { class: 'key' }, LOAD.map(([k, c]) => h('span', {}, h('i', { class: `sq ${c}` }), k)))), workload())),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 계획과 실제'), h('div', { class: 'key' }, h('span', {}, h('i', { class: 'bplan' }), '계획'), h('span', {}, h('i', { class: 'bact' }), '실제'))), phaseTable(p.phases, p.tasks)),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '계획 대비 진행률'), h('div', { class: 'key' }, h('span', {}, h('i', { class: 'lineplan' }), '계획 ', h('b', {}, pct(p.plan))), h('span', {}, h('i', { class: 'lineact' }), '실제 ', h('b', {}, pct(p.actual))), h('button', { class: 'tool', 'aria-label': '계획 대비 진행률 크게 보기', title: '크게 보기', onclick: () => wide('계획 대비 진행률', () => sCurve(p)) }, expandIcon()))), sCurve(p)),
  ];
}

function openList(title, list) { if (list.length) showTasks(title, list, (t) => t.phase, detail); }
/** 차트의 상태를 누르면 그 작업만 모아 보여준다. */
function pickState(list = p.tasks) { return (s) => openList(`${s} 작업`, list.filter((t) => t.state === s)); }
function expandIcon() { return h('svg', { viewBox: '0 0 20 20', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, h('path', { d: 'M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6' })); }
function wide(title, build) {
  dialog(title, (box, close) => box.append(h('div', { class: 'title' }, h('h2', {}, title)), h('div', { class: 'wide-body' }, build()), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))).classList.add('wide');
}
function workload() {
  const of = (n) => p.tasks.filter((t) => (t.assignee || '') === n);
  const rows = [...new Set([...p.people, ...p.tasks.map((t) => t.assignee).filter(Boolean)]), ''].map((n) => ({ n, mine: of(n) })).filter((r) => r.mine.length), max = Math.max(...rows.map((r) => r.mine.length));
  const part = (r, k) => r.mine.filter((t) => (k === '예정' ? ['예정', '입력 확인', '일정 없음'].includes(t.state) : t.state === k));
  return h('div', { class: 'load' }, rows.map((r) => h('div', { class: 'load-row' },
    h('button', { class: 'load-name', 'aria-label': `${r.n || '미지정'} 작업 ${r.mine.length}건 보기`, onclick: () => { state.person = r.n || '없음'; location.hash = 'people'; } }, person(r.n)),
    h('span', { class: 'load-bar' }, LOAD.map(([k, c]) => { const list = part(r, k); return list.length > 0 && h('button', { class: c, title: `${r.n || '미지정'} · ${k} ${list.length}건`, 'aria-label': `${r.n || '미지정'} ${k} 작업 ${list.length}건 보기`, style: { width: `${(list.length / max) * 100}%` }, onclick: () => openList(`${r.n || '미지정'} · ${k}`, list) }, String(list.length)); })),
    h('b', {}, `${r.mine.length}건`))));
}
function md(iso) { return iso.slice(5).replace('-', '.'); }
function taskBox(title, list, date, remain, none, tone) {
  return h('section', { class: 'card taskbox' }, h('header', {}, h('h2', {}, title), h('b', { class: list.length ? tone ?? '' : '' }, `${list.length}건`)),
      list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': title }, list.map((t) => h('li', {},
        h('div', { class: 'r' }, h('span', { class: 'who-what' }, person(t.assignee), h('button', { class: 'name one', title: t.name, onclick: () => detail(t) }, t.name)), status(t)),
        h('div', { class: 'r small' }, h('span', { class: 'muted one', title: [t.phase, t.group].filter(Boolean).join(' · ') }, [date(t), t.phase].filter(Boolean).join(' · ')), h('span', { class: tone ?? '' }, remain(t)))))) : h('p', { class: 'empty' }, none));
}

/** 위는 오늘까지 했어야 할 만큼, 아래는 실제로 한 만큼 */
function planBars(x) {
  const bar = (cls, v) => h('span', { class: `pbar ${cls}` }, h('i', { style: { width: `${v * 100}%` } }));
  return h('div', { class: 'pa', role: 'img', 'aria-label': `계획 ${pct(x.plan)}, 실제 ${pct(x.progress)}` }, bar('', x.plan), h('span', {}, pct(x.plan)), bar(barClass(x.state), x.progress), h('b', {}, pct(x.progress)));
}
/** 단계와 세부 작업을 한 표에 두어 열이 어긋나지 않게 한다. */
function phaseTable(list, tasks) {
  const body = h('tbody', {}), extra = p.columns, base = 836, wide = base + extra.length * 110;
  const cols = [24, 20.5, 22, 9, 9.5, 15].map((w) => (w * base) / wide).concat(extra.map(() => 11000 / wide));
  const period = (x) => (x.start && x.end ? `${x.start} ~ ${x.end}` : '-');
  const row = (cls, first, x, st, last, more, props) => h('tr', { class: cls, ...props }, h('td', {}, first), h('td', { class: 'nw' }, period(x)), h('td', { class: 'nw' }, planBars(x)),
    h('td', {}, typeof st === 'string' ? tag(st) : st), h('td', { class: 'nw' }, x.progress >= 1 ? '완료' : left(x.end)), h('td', {}, last), more);
  const details = (f) => {
    const mine = tasks.filter((t) => t.phaseId === f.id), seen = new Set(), groups = p.phases.find((x) => x.id === f.id).groups;
    if (!mine.length) return [h('tr', { class: 'sub' }, h('td', { colspan: 6 + extra.length, class: 'muted' }, '등록된 작업 없음'))];
    return mine.flatMap((t) => {
      const g = t.groupId !== null && !seen.has(t.groupId) && groups.find((x) => x.id === t.groupId); if (g) seen.add(g.id);
      const line = row(`sub ${t.groupId === null ? '' : 'in'}`, whoTask(t), t, status(t), t.criteria || '-', extra.map((k) => h('td', {}, t.extra[k] ?? '-')));
      return g ? [h('tr', { class: 'sub grp' }, h('td', { colspan: 6 + extra.length }, g.name)), line] : [line];
    });
  };
  const draw = () => body.replaceChildren(...list.flatMap((f) => {
    const on = state.open.has(f.id);
    const flip = () => { state.open[on ? 'delete' : 'add'](f.id); draw(); body.querySelector(`[data-phase="${f.id}"]`).focus({ preventScroll: true }); };
    return [row(`phase ${on ? 'on' : ''}`, h('button', { class: 'fold', 'data-phase': f.id, 'aria-expanded': String(on) }, `${f.no}. ${f.name}`), f, f.state, `${f.remaining} / ${f.total}건`, extra.map(() => h('td', {})), { onclick: flip }), ...(on ? details(f) : [])];
  }));
  draw();
  return h('div', { class: 'scroll' }, h('table', { class: 'phases', style: { 'min-width': `${wide}px` } }, h('colgroup', {}, cols.map((w) => h('col', { style: { width: `${w}%` } }))),
    h('thead', {}, h('tr', {}, ['단계 / 담당 · 작업', '기간', '계획 · 실제', '상태', '남은 기간', '남은 작업 · 완료 기준', ...extra].map((t) => h('th', {}, t)))), body));
}
function taskTable(list, none) {
  if (!list.length) return h('p', { class: 'empty' }, none);
  return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['담당', '작업', '단계', '종료일', '상태', '남은 기간', '완료 기준', ...p.columns].map((t) => h('th', {}, t)))),
    h('tbody', {}, list.map((t) => h('tr', {}, h('td', { class: 'nw' }, person(t.assignee)), h('td', {}, taskName(t), t.group && h('div', { class: 'muted small' }, t.group)), h('td', { class: 'nw' }, t.phase), h('td', { class: 'nw' }, t.end ?? '-'), h('td', {}, status(t)),
      h('td', { class: 'nw' }, t.progress >= 1 ? '완료' : left(t.end)), h('td', {}, t.criteria || '-'), p.columns.map((c) => h('td', {}, t.extra[c] ?? '-')))))));
}

/** 간트와 캘린더가 같은 조건을 함께 쓴다. */
function matched() {
  return p.tasks.filter((t) => inState(t, state.status) && (!state.who || (t.assignee || '없음') === state.who) && `${t.name} ${t.group ?? ''}`.toLowerCase().includes(state.q));
}
function filters(draw) {
  const select = (name, key, options) => h('select', { 'aria-label': name, onchange: (e) => { state[key] = e.target.value; draw(); } }, h('option', { value: '' }, `${name} 전체`), options.map((o) => h('option', { value: o, selected: state[key] === o }, o)));
  return h('div', { class: 'filters' },
    h('input', { type: 'search', placeholder: '작업 찾기', 'aria-label': '작업 찾기', value: state.q, oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } }),
    select('상태', 'status', ['예정', '진행 중', '승인 요청', '반려', '지연', '완료']), select('담당', 'who', [...p.people, '없음']));
}

function schedule() {
  const body = h('div', { class: 'scroll' });
  const from = Math.min(num(p.start), ...p.tasks.filter((t) => t.start).map((t) => num(t.start))), to = Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline), ...p.tasks.filter((t) => t.end).map((t) => num(t.end))) + 1;
  const x = (d) => `${((d - from) / (to - from)) * 100}%`, today = num(p.today);
  const lane = (a, b, prog, st, tip) => h('div', { class: 'lane' },
    h('span', { class: 'due', style: { position: 'absolute', top: 0, bottom: 0, left: x(num(p.deadline) + 1), 'border-left': '1.5px solid var(--ink)' } }),
    a && h('span', { class: `bar ${barClass(st)}`, title: tip, style: { left: x(num(a)), width: `${((num(b) + 1 - num(a)) / (to - from)) * 100}%` } }, h('i', { style: { width: `${prog * 100}%` } })),
    today >= from && today <= to && h('span', { class: 'now', style: { left: x(today) } }));
  const draw = () => {
    const on = matched();
    const line = (cls, name, st, a, b, prog) => h('div', { class: `g ${cls}` }, h('span', {}, name), h('span', {}, tag(st)), h('span', { class: 'small' }, a ? `${a} ~ ${b.slice(5)}` : '-'), lane(a, b, prog, st, a && `${name} ${a} ~ ${b}, ${pct(prog)}`));
    const rows = p.phases.flatMap((f) => {
      const mine = on.filter((t) => t.phaseId === f.id); if (!mine.length) return [];
      const seen = new Set();
      return [line('p', `${f.no}. ${f.name}`, f.state, f.start, f.end, f.progress), ...mine.flatMap((t) => {
        const g = t.groupId !== null && !seen.has(t.groupId) && f.groups.find((k) => k.id === t.groupId); if (g) seen.add(g.id);
        const row = h('div', { class: `g ${t.groupId === null ? 'l3' : 'l4'}` }, whoTask(t), h('span', {}, status(t)), h('span', { class: 'small' }, t.start && t.end ? `${t.start} ~ ${t.end.slice(5)}` : '-'), lane(t.end && t.start, t.end, t.progress, t.state, `${t.name} ${t.start} ~ ${t.end}, ${pct(t.progress)}`));
        return g ? [line('s', g.name, g.state, g.start, g.end, g.progress), row] : [row];
      })];
    });
    body.replaceChildren(rows.length ? h('div', { class: 'gantt' }, h('div', { class: 'g head' }, h('span', {}, '담당 · 작업'), h('span', {}, '상태'), h('span', {}, '기간'), monthRow(from, to)), rows) : h('p', { class: 'empty' }, '조건에 맞는 작업이 없습니다.'));
  };
  draw();
  return h('section', { class: 'card' }, h('header', {}, filters(draw),
  h('div', { class: 'gantt-tools' }, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'v' }), '마감일'), h('span', {}, h('i', { class: 'dash' }), '오늘')), addButton())), body);
}

function calendar() {
  return calendarCard({ state, today: num(p.today), start: num(p.start), end: Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline)), holidays: p.holidays,
    dues: () => [{ at: num(p.deadline) }], tasks: matched, filters, sub: () => '', open: detail, add: () => addTask({ p, onDone: load }) });
}

function people() {
  const hit = (n) => p.tasks.filter((t) => n === '전체' || (t.assignee || '없음') === n);
  const list = hit(state.person);
  const count = (s) => list.filter((t) => t.state === s).length;
  const phases = p.phases.map((f) => {
    const mine = list.filter((t) => t.phaseId === f.id), on = mine.filter((t) => t.days);
    const total = on.reduce((a, t) => a + t.days, 0), prog = total ? on.reduce((a, t) => a + t.done, 0) / total : 0, plan = total ? on.reduce((a, t) => a + t.days * t.plan, 0) / total : 0;
    return { id: f.id, no: f.no, name: f.name, total: mine.length, remaining: mine.filter((t) => t.progress < 1).length, progress: prog, plan, start: on.map((t) => t.start).sort()[0], end: on.map((t) => t.expected ?? t.end).sort().at(-1),
      state: prog >= 1 ? '완료' : mine.some((t) => t.overdue) ? '지연' : prog > 0 ? '진행 중' : '예정' };
  }).filter((f) => f.total);
  return [
    h('div', { class: 'people', role: 'group', 'aria-label': '담당자' }, ['전체', ...p.people, ...(hit('없음').length ? ['없음'] : [])].map((n) => h('button', { 'aria-pressed': String(state.person === n), onclick: () => { state.person = n; render(); } }, n === '없음' ? '담당 없음' : n, h('span', {}, `${hit(n).length}건`)))),
    h('div', { class: 'charts who' }, h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 진행')), phases.length ? phaseTable(phases, list) : h('p', { class: 'empty' }, '맡은 작업이 없습니다.')),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '상태별 작업')), donut(Object.fromEntries(['완료', '진행 중', '예정', '지연', '입력 확인', '일정 없음'].map((s) => [s, count(s)])), pickState(list)))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '작업 목록')), taskTable(list, '맡은 작업이 없습니다.')),
  ];
}

function history() {
  return [h('section', { class: 'card' }, h('header', {}, h('h2', {}, '업데이트 이력')), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['일시', '고친 사람', '방법', '바뀐 내용', '파일'].map((t) => h('th', {}, t)))),
    h('tbody', {}, p.uploads.map((u) => h('tr', {}, h('td', { class: 'nw' }, when(u.at)), h('td', { class: 'nw' }, u.user), h('td', { class: 'nw' }, u.web ? '웹' : '엑셀'),
      h('td', {}, u.changes ? h('button', { class: 'btn text', onclick: () => dialog('바뀐 내용', (box, close) => box.append(h('h2', {}, '바뀐 내용'), h('p', { class: 'muted' }, `${when(u.at)}, ${u.user}`), changeList(u.changes), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))) }, changeText(u.changes)) : changeText(null)),
      h('td', {}, h('a', { href: `/api/projects/${id}/file?upload=${u.id}` }, u.filename)))))))),
  user.role === 'admin' && h('div', {}, h('button', { class: 'btn danger', onclick: remove }, '프로젝트 삭제'))];
}
function remove() {
  dialog('프로젝트 삭제', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    box.append(h('h2', {}, '프로젝트 삭제'), h('p', {}, `"${p.name}"와 지금까지 올린 엑셀 파일 ${p.uploads.length}개가 모두 삭제되며 되돌릴 수 없습니다.`), err,
      h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'), h('button', { class: 'btn danger', onclick: async () => { try { await api('DELETE', `/api/projects/${id}`); location.href = '/dashboard'; } catch (e) { err.textContent = e.message; } } }, '삭제')));
  });
}

await load();
