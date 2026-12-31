import { h, api, shell, cards, toast, failed, dialog, pct, tag, tags, inState, label, barClass, meter, num, dday, when, monthRow, tidy, scrollList, person, setEveryone, risks, gapText } from './common.js';
import { openUpload, changeList, changeText } from './upload.js';
import { sCurve, donut } from './charts.js';
import { calendarCard, showTask, showTasks } from './calendar.js';
import { addTask, editProject, quickStatus } from './edit.js';
import { fileCell, goCell, lostFiles } from './files.js';

const id = Number(location.pathname.split('/').pop());
const LOAD = [['완료', 'done'], ['진행 중', 'run'], ['지연', 'late'], ['예정', 'todo'], ['확인 필요', 'warn', ['입력 확인', '일정 없음']]];
const VIEWS = [['overview', '종합 현황'], ['schedule', '일정 (간트)'], ['calendar', '일정 (캘린더)'], ['people', '담당자별 작업'], ['history', '업데이트 이력']];
const { user, main, setNav } = await shell({ project: true });
let p, state = { status: '', who: '', q: '', person: '전체', month: null, open: new Set(), fold: new Set() };
addEventListener('hashchange', () => { if (p) render(); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { if (e.defaultPrevented) return; e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && p && !document.querySelector('dialog')) update(f); });

async function load() { try { p = tidy(await api('GET', `/api/projects/${id}`)); setEveryone(p.everyone, p.colors); render(); } catch (e) { failed(main, e); } }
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
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => editProject({ p, onDone: load, onRemove: user.role === 'admin' && remove }) }, '프로젝트 편집'),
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
  const k = risks(p), gap = k.gap, c = p.counts, rest = p.tasks.length - c['완료'];
  const overdue = p.tasks.filter((t) => t.overdue).length;
  const lateTasks = p.tasks.filter((t) => t.state === '지연').sort((x, y) => y.late - x.late);
  const doing = p.tasks.filter((t) => t.state === '진행 중').sort((x, y) => num(x.end) - num(y.end));
  const urgent = [...new Set([...lateTasks, ...p.tasks.filter((t) => ['입력 확인', '일정 없음'].includes(t.state) || (t.state !== '완료' && ['승인 요청', '반려'].includes(t.input)))])];
  const doingNow = doing.filter((t) => !urgent.includes(t));
  const next = p.tasks.filter((t) => t.state === '예정').sort((x, y) => num(x.start) - num(y.start));
  return [
    h('div', { class: 'kpis' },
      kpi('계획 대비', gapText(gap), '', `실제 ${pct(p.actual)}, 계획 ${pct(p.plan)}`, ''),
      kpi('지연 작업', String(c['지연']), '건', c['지연'] ? [k.days && `최대 ${k.days}일 지남`, c['지연'] - overdue && `시작 늦음 ${c['지연'] - overdue}건`].filter(Boolean).join(', ') : '늦어진 작업 없음', c['지연'] ? 'bad' : '', false, lateTasks.length && (() => openList('지연 작업', lateTasks))),
      kpi('승인 대기', String(k.waiting.length), '건', k.waiting.length ? names(k.waiting) : '기다리는 승인 없음', '', false, k.waiting.length && (() => openList('승인 대기', k.waiting))),
      kpi('담당자 미지정', String(k.nobody.length), '건', `남은 작업 ${rest}건 중`, '', false, k.nobody.length && (() => openList('담당자 미지정', k.nobody))),
      kpi('마감까지', dday(p.daysLeft), '', !p.expectedEnd ? `마감일 ${p.deadline}` : `완료 예정 ${p.expectedEnd}${p.slip > 0 ? `, ${p.slip}일 늦음` : ''}`, p.slip > 0 || (p.daysLeft < 0 && p.status !== '완료') ? 'bad' : '')),
    h('div', { class: 'three' },
      taskBox('지연 · 확인할 작업', urgent, (t) => (!t.end ? '' : t.overdue || t.state !== '지연' ? `${md(t.end)} 종료` : `${md(t.start)} 시작`), (t) => (t.state === '지연' ? (t.overdue ? `${t.late}일 지남` : t.late ? `시작 ${t.late}일 지남` : '오늘 시작') : left(t.end)), '확인할 작업 없음', 'bad'),
      taskBox('진행 중 작업', doingNow, (t) => `${md(t.start)} ~ ${md(t.end)}`, (t) => left(t.end), '진행 중인 작업 없음', '', doing.length > doingNow.length && `승인 대기·반려 ${doing.length - doingNow.length}건은 왼쪽`),
      taskBox('예정 작업', next, (t) => `${md(t.start)} ~ ${md(t.end)}`, (t) => `${num(t.start) - num(p.today)}일 뒤`, '예정 작업 없음')),
    h('div', { class: 'charts even' },
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '담당자별 업무량'), h('div', { class: 'key' }, LOAD.map(([n, cls, of]) => { const list = p.tasks.filter((t) => (of ? of.includes(t.state) : t.state === n)); return (list.length > 0 || !of) && h('button', { disabled: !list.length, 'aria-label': `${n} 작업 ${list.length}건 보기`, onclick: () => openList(`${n} 작업`, list) }, h('i', { class: `sq ${cls}` }), n, h('b', {}, String(list.length))); }))), workload()),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '계획 대비 진행률'), h('div', { class: 'key' }, h('span', {}, h('i', { class: 'lineplan' }), '계획 ', h('b', {}, pct(p.plan))), h('span', {}, h('i', { class: 'lineact' }), '실제 ', h('b', {}, pct(p.actual))), h('button', { class: 'tool', 'aria-label': '계획 대비 진행률 크게 보기', title: '크게 보기', onclick: () => wide('계획 대비 진행률', () => sCurve(p)) }, expandIcon()))), sCurve(p))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 계획과 실제'), h('div', { class: 'key' }, lostFiles(p, load), h('span', {}, h('i', { class: 'tick' }), '계획'), h('span', {}, h('i', { class: 'bact' }), '실제'))), phaseTable(p.phases, p.tasks)),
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
  const line = (n, mine) => ({ n, mine, late: mine.filter((t) => t.state === '지연').length });
  const nobody = line('', p.tasks.filter((t) => !t.assignee));
  const rows = busy().filter((n) => n !== '없음').map((n) => line(n, p.tasks.filter((t) => t.assignee === n))).sort((a, b) => b.late - a.late || b.mine.length - a.mine.length);
  const max = Math.max(1, ...[...rows, nobody].map((r) => r.mine.length));
  const draw = (r, cls, size, first) => { const who = r.n || '미지정'; return h('div', { class: `load-row ${cls}` }, first,
    h('span', { class: 'load-bar' }, LOAD.map(([k, c, of]) => { const list = r.mine.filter((t) => (of ? of.includes(t.state) : t.state === k)); return list.length > 0 && h('button', { class: c, title: `${who} · ${k} ${list.length}건`, 'aria-label': `${who} ${k} 작업 ${list.length}건 보기`, style: { width: `${(list.length / size) * 100}%` }, onclick: () => openList(`${who} · ${k}`, list) }, String(list.length)); })),
    h('b', {}, `${r.mine.length}건`)); };
  const go = (r) => h('button', { class: 'load-name', 'aria-label': `${r.n || '미지정'} 작업 ${r.mine.length}건 보기`, onclick: () => { state.person = r.n || '없음'; location.hash = 'people'; } }, person(r.n));
  return h('div', { class: 'load' }, nobody.mine.length > 0 && draw(nobody, 'nobody', max, go(nobody)), rows.map((r) => draw(r, '', max, go(r))));
}
function names(list) { const who = [...new Set(list.map((t) => t.assignee || '미지정'))]; return who.slice(0, 2).join(', ') + (who.length > 2 ? ` 외 ${who.length - 2}명` : ''); }
function md(iso) { return iso.slice(5); }
function taskBox(title, list, date, remain, none, tone, note) {
  return h('section', { class: 'card taskbox' }, h('header', {}, h('h2', {}, title), h('span', {}, note && h('span', { class: 'muted small' }, note, ' '), h('b', { class: list.length ? tone ?? '' : '' }, `${list.length}건`))),
      list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': title }, list.map((t) => h('li', {},
        h('div', { class: 'r' }, h('span', { class: 'who-what' }, person(t.assignee), h('button', { class: 'name one', title: t.name, onclick: () => detail(t) }, t.name)), status(t)),
        h('div', { class: 'r small' }, h('span', { class: 'muted one', title: [t.phase, t.group].filter(Boolean).join(' · ') }, [date(t), t.phase].filter(Boolean).join(' · ')), h('span', { class: tone ?? '' }, remain(t)))))) : h('p', { class: 'empty' }, none));
}

/** 막대는 실제로 한 만큼, 세로선은 오늘까지 했어야 할 만큼 */
function planBars(x) {
  return h('div', { class: 'pa', role: 'img', 'aria-label': `계획 ${pct(x.plan)}, 실제 ${pct(x.progress)}` }, h('span', { class: `pbar ${barClass(x.state)}` }, h('i', { style: { width: `${x.progress * 100}%` } }), x.plan > 0 && h('u', { style: { left: `calc(${x.plan * 100}% - ${x.plan >= 1 ? 2 : 1}px)` } })), h('b', {}, pct(x.progress)), h('span', {}, `/ ${pct(x.plan)}`));
}
/** 단계와 세부 작업을 한 표에 두어 열이 어긋나지 않게 한다. */
function phaseTable(list, tasks) {
  const body = h('tbody', {}), extra = p.columns, base = 1130, wide = base + extra.length * 110, open = (f) => risks({ tasks: tasks.filter((t) => t.phaseId === f.id), actual: 0, plan: 0 });
  const cols = [18.5, 17.5, 15, 15.5, 7.5, 7, 11].map((w) => (w * base) / wide).concat(extra.map(() => 11000 / wide), (8 * base) / wide);
  const period = (x) => (x.start && x.end ? `${x.start} ~ ${x.end}` : '-');
  const row = (cls, first, out, x, st, last, more, props) => h('tr', { class: cls, ...props }, h('td', {}, first), h('td', {}, out), h('td', { class: 'nw' }, period(x)), h('td', { class: 'nw' }, planBars(x)),
    h('td', {}, typeof st === 'string' ? tag(st) : st), h('td', { class: 'nw' }, x.progress >= 1 ? '완료' : x.over ? h('span', { class: 'bad' }, `${x.over}일 지남`) : left(x.end)), h('td', {}, last), more);
  const details = (f) => {
    const mine = tasks.filter((t) => t.phaseId === f.id), seen = new Set(), groups = p.phases.find((x) => x.id === f.id).groups;
    if (!mine.length) return [h('tr', { class: 'sub' }, h('td', { colspan: 8 + extra.length, class: 'muted' }, '등록된 작업 없음'))];
    return mine.flatMap((t) => {
      const g = t.groupId !== null && !seen.has(t.groupId) && groups.find((x) => x.id === t.groupId); if (g) seen.add(g.id);
      const line = row(`sub ${t.groupId === null ? '' : 'in'}`, whoTask(t), fileCell({ p, t, onDone: load, open: () => detail(t) }), t, status(t), t.criteria || '-', [...extra.map((k) => h('td', {}, t.extra[k] ?? '-')), h('td', { class: 'nw' }, goCell({ p, t, onDone: load, open: () => detail(t) }))]);
      return g ? [h('tr', { class: 'sub grp' }, h('td', { colspan: 8 + extra.length }, g.name)), line] : [line];
    });
  };
  const has = (f) => { const n = tasks.filter((t) => t.phaseId === f.id).reduce((a, t) => a + t.files.length, 0); return n > 0 && h('span', { class: 'muted' }, `산출물 ${n}개`); };
  const block = (f) => { const k = open(f), more = [f.state !== '지연' && k.late.length && `지연 ${k.late.length}`, k.waiting.length && `승인 대기 ${k.waiting.length}`, k.nobody.length && `미지정 ${k.nobody.length}`].filter(Boolean); return [`${f.remaining} / ${f.total}건`, more.length > 0 && h('span', { class: 'muted' }, ` · ${more.join(' · ')}`)]; };
  const draw = () => { body.replaceChildren(...list.flatMap((f) => {
    const on = state.open.has(f.id);
    const flip = () => { state.open[on ? 'delete' : 'add'](f.id); draw(); body.querySelector(`[data-phase="${f.id}"]`).focus({ preventScroll: true }); };
    return [row(`phase ${on ? 'on' : ''}`, h('button', { class: 'fold', 'data-phase': f.id, 'aria-expanded': String(on) }, `${f.no}. ${f.name}`), has(f), { ...f, over: open(f).days }, f.state, block(f), [...extra, ''].map(() => h('td', {})), { onclick: flip }), ...(on ? details(f) : [])];
  })); cards(table); };
  const table = h('table', { class: 'phases', style: { 'min-width': `${wide}px` } }, h('colgroup', {}, cols.map((w) => h('col', { style: { width: `${w}%` } }))),
    h('thead', {}, h('tr', {}, ['단계 / 담당자 · 작업', '산출물', '기간', '실제 / 계획', '상태', '남은 기간', '남은 작업 · 완료 기준', ...extra, '링크'].map((t) => h('th', {}, t)))), body);
  draw();
  return h('div', { class: 'scroll' }, table);
}
function taskTable(list, none) {
  if (!list.length) return h('p', { class: 'empty' }, none);
  return h('div', { class: 'scroll' }, cards(h('table', { class: 'tasks' }, h('thead', {}, h('tr', {}, ['담당자', '작업', '단계', '종료일', '상태', '남은 기간', '완료 기준', ...p.columns].map((t) => h('th', {}, t)))),
    h('tbody', {}, list.map((t) => h('tr', {}, h('td', { class: 'nw' }, person(t.assignee)), h('td', {}, taskName(t), t.group && h('div', { class: 'muted small' }, t.group)), h('td', { class: 'nw' }, t.phase), h('td', { class: 'nw' }, t.end ?? '-'), h('td', {}, status(t)),
      h('td', { class: 'nw' }, t.progress >= 1 ? '완료' : left(t.end)), h('td', {}, t.criteria || '-'), p.columns.map((c) => h('td', {}, t.extra[c] ?? '-'))))))));
}

/** 맡은 작업이 있는 담당자만. 엑셀 설정 시트의 빈 이름은 보이지 않게 한다. */
function busy() {
  const on = new Set(p.tasks.map((t) => t.assignee || '없음'));
  return [...new Set([...p.people, ...on])].filter((n) => on.has(n) && n !== '없음').concat(on.has('없음') ? ['없음'] : []);
}
/** 간트와 캘린더가 같은 조건을 함께 쓴다. */
function matched() {
  return p.tasks.filter((t) => inState(t, state.status) && (!state.who || (t.assignee || '없음') === state.who) && `${t.name} ${t.group ?? ''}`.toLowerCase().includes(state.q));
}
function filters(draw) {
  const select = (name, key, options) => h('select', { 'aria-label': name, onchange: (e) => { state[key] = e.target.value; draw(); } }, h('option', { value: '' }, `${name} 전체`), options.map((o) => h('option', { value: o, selected: state[key] === o }, o === '없음' ? '미지정' : o)));
  return h('div', { class: 'filters' },
    h('input', { type: 'search', placeholder: '작업 찾기', 'aria-label': '작업 찾기', value: state.q, oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } }),
    select('상태', 'status', ['예정', '진행 중', '승인 요청', '반려', '지연', '완료']), select('담당자', 'who', busy()));
}

function schedule() {
  const body = h('div', {}), all = h('button', { class: 'btn', onclick: () => { if (state.fold.size) state.fold.clear(); else p.phases.forEach((f) => state.fold.add(f.id)); draw(); } });
  const draw = () => { all.textContent = state.fold.size ? '모두 펼치기' : '모두 접기'; body.replaceChildren(gantt(draw)); };
  draw();
  return h('section', { class: 'card' }, h('header', {}, filters(draw),
    h('div', { class: 'gantt-tools' }, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'v' }), '마감일'), h('span', {}, h('i', { class: 'dash' }), '오늘')), all,
      h('button', { class: 'btn', onclick: () => wide('일정 (간트)', () => { const box = h('div', {}), paint = () => box.replaceChildren(gantt(paint)); paint(); return box; }) }, '크게 보기'), addButton())), body);
}
function gantt(redraw) {
  const from = Math.min(num(p.start), ...p.tasks.filter((t) => t.start).map((t) => num(t.start))), to = Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline), ...p.tasks.filter((t) => t.end).map((t) => num(t.end))) + 1;
  const x = (d) => `${((d - from) / (to - from)) * 100}%`, today = num(p.today), span = to - from;
  // 월요일마다 눈금을 긋는다. 기간이 길면 2주, 4주로 넓힌다.
  const step = span <= 200 ? 7 : span <= 420 ? 14 : 28, weeks = [];
  for (let d = from + ((8 - ((from + 4) % 7)) % 7); d < to; d += step) weeks.push(d);
  const lines = () => weeks.map((d) => h('span', { class: 'wk', style: { left: x(d) } }));
  const lane = (a, b, prog, st, tip, open) => h('div', { class: 'lane' }, lines(), h('span', { class: 'due', style: { left: x(num(p.deadline) + 1) } }),
    a && b && h(open ? 'button' : 'span', { class: `bar ${barClass(st)}`, title: tip, 'aria-label': open ? tip : null, tabindex: open ? -1 : null, onclick: open || null, style: { left: x(num(a)), width: `${((num(b) + 1 - num(a)) / span) * 100}%` } }, h('i', { style: { width: `${prog * 100}%` } })),
    today >= from && today <= to && h('span', { class: 'now', style: { left: x(today) } }));
  const period = (a, b) => h('span', { class: 'small when', title: a && b ? `${a} ~ ${b}` : null }, a && b ? `${md(a)} ~ ${md(b)}` : '일정 없음');
  const line = (cls, name, y) => h('div', { class: `g ${cls}` }, h('span', {}, name), h('span', {}, tag(y.state)), period(y.start, y.end), lane(y.start, y.end, y.progress, y.state, `${y.name} ${y.start} ~ ${y.end}, ${pct(y.progress)}`));
  const on = matched();
  const rows = p.phases.flatMap((f) => {
    const mine = on.filter((t) => t.phaseId === f.id); if (!mine.length) return [];
    const seen = new Set(), shut = state.fold.has(f.id);
    const flip = () => { state.fold[shut ? 'delete' : 'add'](f.id); redraw(); };
    const head = line(`p ${shut ? '' : 'on'}`, h('button', { class: 'fold', 'aria-expanded': String(!shut), onclick: flip }, `${f.no}. ${f.name}`, shut && h('span', { class: 'muted small' }, `${mine.length}건`)), f);
    return [head, ...(shut ? [] : mine).flatMap((t) => {
      const g = t.groupId !== null && !seen.has(t.groupId) && f.groups.find((k) => k.id === t.groupId); if (g) seen.add(g.id);
      const row = h('div', { class: `g ${t.groupId === null ? 'l3' : 'l4'}` }, whoTask(t), h('span', {}, status(t)), period(t.start, t.end), lane(t.start, t.end, t.progress, t.state, `${t.name} ${t.start} ~ ${t.end}, ${pct(t.progress)}`, () => detail(t)));
      return g ? [line('s', g.name, g), row] : [row];
    })];
  });
  if (!rows.length) return h('p', { class: 'empty' }, '조건에 맞는 작업이 없습니다.');
  const head = h('div', { class: 'g head' }, h('span', {}, '담당자 · 작업'), h('span', {}, '상태'), h('span', {}, '기간'), h('div', { class: 'scale' }, monthRow(from, to), h('div', { class: 'days' }, weeks.map((d) => h('span', { style: { left: x(d) } }, String(new Date(d * 864e5).getUTCDate()))))));
  return h('div', { class: 'gantt-scroll', tabindex: 0, role: 'group', 'aria-label': '간트 표' }, h('div', { class: 'gantt', style: { '--lane': `${Math.max(340, Math.round((weeks.length || 1) * 32))}px` } }, head, rows));
}

function calendar() {
  return calendarCard({ state, today: num(p.today), start: num(p.start), end: Math.max(num(p.deadline), num(p.expectedEnd ?? p.deadline)), holidays: p.holidays,
    dues: () => [{ at: num(p.deadline) }], tasks: matched, filters, sub: () => '', open: detail, add: () => addTask({ p, onDone: load }) });
}

function people() {
  const hit = (n) => p.tasks.filter((t) => n === '전체' || (t.assignee || '없음') === n);
  if (state.person !== '전체' && !hit(state.person).length) state.person = '전체';
  const list = hit(state.person);
  const count = (s) => list.filter((t) => t.state === s).length;
  const phases = p.phases.map((f) => {
    const mine = list.filter((t) => t.phaseId === f.id), on = mine.filter((t) => t.days);
    const total = on.reduce((a, t) => a + t.days, 0), prog = total ? on.reduce((a, t) => a + t.done, 0) / total : 0, plan = total ? on.reduce((a, t) => a + t.days * t.plan, 0) / total : 0;
    return { id: f.id, no: f.no, name: f.name, total: mine.length, remaining: mine.filter((t) => t.progress < 1).length, progress: prog, plan, start: on.map((t) => t.start).sort()[0], end: on.map((t) => t.expected ?? t.end).sort().at(-1),
      state: prog >= 1 ? '완료' : mine.some((t) => t.overdue) ? '지연' : prog > 0 ? '진행 중' : '예정' };
  }).filter((f) => f.total);
  return [
    h('div', { class: 'people', role: 'group', 'aria-label': '담당자' }, ['전체', ...busy().filter((n) => n === '없음'), ...busy().filter((n) => n !== '없음')].map((n) => h('button', { class: n === '없음' ? 'warn' : '', 'aria-pressed': String(state.person === n), onclick: () => { state.person = n; render(); } }, n === '없음' ? '미지정' : n, h('span', {}, `${hit(n).length}건`)))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '작업 목록')), taskTable(list, '맡은 작업이 없습니다.')),
    h('div', { class: 'charts who' }, h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 진행')), phases.length ? phaseTable(phases, list) : h('p', { class: 'empty' }, '맡은 작업이 없습니다.')),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '상태별 작업')), donut(Object.fromEntries(['완료', '진행 중', '예정', '지연', '입력 확인', '일정 없음'].map((s) => [s, count(s)])), pickState(list)))),
  ];
}

function history() {
  const show = (u) => dialog('바뀐 내용', (box, close) => box.append(h('h2', {}, '바뀐 내용'), h('p', { class: 'muted' }, `${when(u.at)}, ${u.user}`), changeList(u.changes), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
  return [h('section', { class: 'card' }, h('header', {}, h('h2', {}, '업데이트 이력')), h('div', { class: 'scroll' }, cards(h('table', {}, h('thead', {}, h('tr', {}, ['일시', '고친 사람', '방법', '바뀐 내용', '파일', '복원'].map((t) => h('th', {}, t)))),
    h('tbody', {}, p.uploads.map((u) => h('tr', {}, h('td', { class: 'nw' }, when(u.at)), h('td', { class: 'nw' }, u.user), h('td', { class: 'nw' }, u.web ? '웹' : '엑셀'),
      h('td', {}, u.changes ? h('button', { class: 'linkish plain-link', onclick: () => show(u) }, changeText(u.changes)) : changeText(null)),
      h('td', {}, h('a', { href: `/api/projects/${id}/file?upload=${u.id}` }, u.filename)), h('td', { class: 'nw' }, u.id === p.version ? h('span', { class: 'muted' }, '현재') : h('button', { class: 'btn small', onclick: () => restore(u) }, '복원'))))))))) ];
}
/** 이력의 엑셀로 되돌린다. 바뀔 내용을 먼저 보여주고, 되돌린 것도 이력에 남는다. */
async function restore(u) {
  const ask = (more) => api('POST', `/api/projects/${id}/restore`, { version: p.version, upload: u.id, ...more });
  let d; try { d = (await ask({ preview: true })).diff; } catch (e) { return toast(e.message); }
  dialog('이전 버전으로 복원', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const ok = h('button', { class: 'btn primary', disabled: !d.count, onclick: async () => { ok.disabled = true; try { await ask(); close(); await load(); toast('복원했습니다.'); } catch (e) { err.textContent = e.message; ok.disabled = false; } } }, '이 버전으로 복원');
    box.append(h('h2', {}, '이전 버전으로 복원'), h('p', { class: 'muted' }, `${when(u.at)}, ${u.user}`), d.count ? changeList(d) : h('p', {}, '지금 내용과 같습니다.'), err, h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'), ok));
  });
}
function remove() {
  dialog('프로젝트 삭제', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    box.append(h('h2', {}, '프로젝트 삭제'), h('p', {}, `"${p.name}"와 지금까지 올린 엑셀 파일 ${p.uploads.length}개, 첨부한 산출물 ${p.tasks.reduce((a, t) => a + t.files.length, p.lostFiles.length)}개가 모두 삭제되며 되돌릴 수 없습니다.`), err,
      h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'), h('button', { class: 'btn danger', onclick: async () => { try { await api('DELETE', `/api/projects/${id}`); location.href = '/dashboard'; } catch (e) { err.textContent = e.message; } } }, '삭제')));
  });
}

await load();
