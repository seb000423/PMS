import { h, api, shell, failed, dialog, pct, tag, label, barClass, meter, num, dday, when, monthRow, tidy, scrollList } from './common.js';
import { openUpload, changeList, changeText } from './upload.js';
import { sCurve, donut } from './charts.js';

const id = Number(location.pathname.split('/').pop());
const VIEWS = [['overview', '종합 현황'], ['schedule', '일정 (간트)'], ['calendar', '일정 (캘린더)'], ['people', '담당자별 작업'], ['history', '업데이트 이력']];
const { user, main, setNav } = await shell({ project: true });
let p, state = { status: '', who: '', q: '', person: '전체', month: null, open: new Set() };
addEventListener('hashchange', () => { if (p) render(); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { if (e.defaultPrevented) return; e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && p && !document.querySelector('dialog')) update(f); });

async function load() { try { p = tidy(await api('GET', `/api/projects/${id}`)); render(); } catch (e) { failed(main, e); } }
function update(file) { openUpload({ project: p, file, onDone: load }); }

function render() {
  const view = VIEWS.find(([v]) => v === location.hash.slice(1))?.[0] ?? 'overview';
  setNav(VIEWS, view); document.title = `${p.name} · ONE PMS`;
  const up = p.uploads[0];
  main.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('div', { class: 'title' }, h('h1', {}, p.name), tag(p.status)),
        h('p', { class: 'sub' }, `최근 업데이트 ${when(up.at)}`, p.fixedDate && ` · 기준일 ${p.today} 고정`,
          p.warnings.length > 0 && [' · ', h('button', { class: 'linkish', onclick: showWarnings }, `엑셀 확인 필요 ${p.warnings.length}건`)])),
      h('div', { class: 'actions' },
        h('a', { class: 'btn', href: `/api/projects/${id}/file` }, '지금 엑셀 받기'), h('button', { class: 'btn primary', onclick: () => update() }, '엑셀로 업데이트'))),
    h('div', { class: 'stack' },
      { overview, schedule, calendar, people, history }[view]()));
}

function showWarnings() {
  dialog('엑셀 확인 필요', (box, close) => box.append(h('h2', {}, '엑셀 확인 필요'), h('ul', { class: 'plain' }, p.warnings.map((w) => h('li', {}, w))), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}

function kpi(name, value, unit, note, tone, isDate) {
  return h('div', { class: 'kpi' }, h('span', { class: 'label' }, name), h('span', { class: `num ${isDate ? 'date' : ''}` }, value, unit && h('small', {}, unit)), h('span', { class: `note ${tone ?? ''}` }, note));
}
const left = (end) => (end ? dday(num(end) - num(p.today)) : '-');

function overview() {
  const gap = Math.round(p.actual * 100) - Math.round(p.plan * 100), c = p.counts, rest = p.tasks.length - c['완료'];
  const overdue = p.tasks.filter((t) => t.overdue).length;
  const soon = (t) => t.state === '진행 중' && t.end && num(t.end) - num(p.today) <= 7;
  const check = p.tasks.filter((t) => t.state !== '완료' && (['승인 요청', '반려'].includes(t.input) || ['입력 확인', '일정 없음'].includes(t.state) || soon(t)));
  const lateTasks = p.tasks.filter((t) => t.state === '지연').sort((x, y) => y.late - x.late);
  const next = p.tasks.filter((t) => t.state === '예정').sort((x, y) => num(x.start) - num(y.start));
  return [
    h('div', { class: 'kpis' },
      kpi('실제 진행률', pct(p.actual), '', `계획 ${pct(p.plan)}${gap ? `보다 ${Math.abs(gap)}%p ${gap > 0 ? '빠름' : '느림'}` : '와 같음'}`, gap < 0 ? 'bad' : gap > 0 ? 'good' : ''),
      kpi('지연 작업', String(c['지연']), '건', c['지연'] ? [overdue && `종료일 지남 ${overdue}건`, c['지연'] - overdue && `시작 늦음 ${c['지연'] - overdue}건`].filter(Boolean).join(', ') : '늦어진 작업 없음', c['지연'] ? 'bad' : 'good'),
      kpi('남은 작업', String(rest), '건', `진행 중 ${c['진행 중']}건, 승인 대기 ${p.awaiting}건`),
      kpi('완료 예정일', p.expectedEnd ?? '-', '', !p.expectedEnd ? '일정이 있는 작업 없음' : p.slip > 0 ? `마감보다 ${p.slip}일 늦음` : p.slip ? `마감보다 ${-p.slip}일 빠름` : '마감일에 맞게 끝남', p.slip > 0 ? 'bad' : 'good', true),
      kpi('마감까지', dday(p.daysLeft), '', `마감일 ${p.deadline}`, p.daysLeft < 0 && p.status !== '완료' ? 'bad' : '')),
    h('div', { class: 'charts flip' },
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '상태별 작업')), donut(c)),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '계획 대비 진행률'), h('div', { class: 'key' }, h('span', {}, h('i', { class: 'lineplan' }), '계획 ', h('b', {}, pct(p.plan))), h('span', {}, h('i', { class: 'lineact' }), '실제 ', h('b', {}, pct(p.actual))))),
        sCurve(p))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 진행 현황')), phaseTable(p.phases, p.tasks)),
    h('div', { class: 'three' },
      taskBox('확인할 작업', check, (t) => (t.end ? `${md(t.end)} 종료` : '일정 없음'), (t) => left(t.end), '확인할 작업 없음', '', (t) => (['승인 요청', '반려'].includes(t.input) ? t.input : label(t))),
      taskBox('지연 작업', lateTasks, (t) => (t.overdue ? `${md(t.end)} 종료` : `${md(t.start)} 시작`), (t) => (t.late ? `${t.late}일 지연` : '오늘 시작'), '지연 작업 없음', 'bad'),
      taskBox('예정 작업', next, (t) => `${md(t.start)} ~ ${md(t.end)}`, (t) => `${num(t.start) - num(p.today)}일 뒤`, '예정 작업 없음')),
  ];
}

function md(iso) { return iso.slice(5).replace('-', '.'); }
function taskBox(title, list, date, remain, none, tone, why = label) {
  return h('section', { class: 'card taskbox' }, h('header', {}, h('h2', {}, title), h('b', { class: list.length ? tone ?? '' : '' }, `${list.length}건`)),
      list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': title }, list.map((t) => h('li', {},
        h('div', { class: 'r' }, h('strong', { class: 'one', title: t.name }, t.name), tag(why(t))),
        h('div', { class: 'r small' }, h('span', { class: 'muted one', title: [t.phase, t.group, t.assignee || '담당 미지정'].filter(Boolean).join(' · ') }, [date(t), t.phase, t.assignee || '미지정'].join(' · ')), h('span', { class: tone ?? '' }, remain(t)))))) : h('p', { class: 'empty' }, none));
}

/** 단계와 세부 작업을 한 표에 두어 열이 어긋나지 않게 한다. */
function phaseTable(list, tasks) {
  const body = h('tbody', {}), extra = p.columns, base = 836, wide = base + extra.length * 110;
  const cols = [17, 9, 22.5, 15.5, 9, 10, 17].map((w) => (w * base) / wide).concat(extra.map(() => 11000 / wide));
  const period = (x) => (x.start && x.end ? `${x.start} ~ ${x.end}` : '-');
  const row = (cls, first, who, x, st, last, more, props) => h('tr', { class: cls, ...props }, h('td', {}, first), h('td', {}, who), h('td', { class: 'nw' }, period(x)), h('td', { class: 'nw' }, meter(x.progress), pct(x.progress)),
    h('td', {}, tag(st)), h('td', { class: 'nw' }, x.progress >= 1 ? '완료' : left(x.end)), h('td', {}, last), more);
  const details = (f) => {
    const mine = tasks.filter((t) => t.phaseId === f.id), seen = new Set(), groups = p.phases.find((x) => x.id === f.id).groups;
    if (!mine.length) return [h('tr', { class: 'sub' }, h('td', { colspan: 7 + extra.length, class: 'muted' }, '등록된 작업 없음'))];
    return mine.flatMap((t) => {
      const g = t.groupId !== null && !seen.has(t.groupId) && groups.find((x) => x.id === t.groupId); if (g) seen.add(g.id);
      const line = row(`sub ${t.groupId === null ? '' : 'in'}`, t.name, t.assignee || '-', t, label(t), t.criteria || '-', extra.map((k) => h('td', {}, t.extra[k] ?? '-')));
      return g ? [h('tr', { class: 'sub grp' }, h('td', { colspan: 7 + extra.length }, g.name)), line] : [line];
    });
  };
  const draw = () => body.replaceChildren(...list.flatMap((f) => {
    const on = state.open.has(f.id);
    const flip = () => { state.open[on ? 'delete' : 'add'](f.id); draw(); body.querySelector(`[data-phase="${f.id}"]`).focus({ preventScroll: true }); };
    return [row(`phase ${on ? 'on' : ''}`, h('button', { class: 'fold', 'data-phase': f.id, 'aria-expanded': String(on) }, `${f.no}. ${f.name}`), '', f, f.state, `${f.remaining} / ${f.total}건`, extra.map(() => h('td', {})), { onclick: flip }), ...(on ? details(f) : [])];
  }));
  draw();
  return h('div', { class: 'scroll' }, h('table', { class: 'phases', style: { 'min-width': `${wide}px` } }, h('colgroup', {}, cols.map((w) => h('col', { style: { width: `${w}%` } }))),
    h('thead', {}, h('tr', {}, ['단계 · 작업', '담당', '기간', '진행률', '상태', '남은 기간', '남은 작업 · 완료 기준', ...extra].map((t) => h('th', {}, t)))), body));
}
function taskTable(list, none) {
  if (!list.length) return h('p', { class: 'empty' }, none);
  return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['단계', '작업', '담당', '종료일', '상태', '남은 기간', '완료 기준', ...p.columns].map((t) => h('th', {}, t)))),
    h('tbody', {}, list.map((t) => h('tr', {}, h('td', { class: 'nw' }, t.phase), h('td', {}, h('strong', {}, t.name), t.group && h('div', { class: 'muted small' }, t.group)), h('td', { class: 'nw' }, t.assignee || '-'), h('td', { class: 'nw' }, t.end ?? '-'), h('td', {}, tag(label(t))),
      h('td', { class: 'nw' }, t.progress >= 1 ? '완료' : left(t.end)), h('td', {}, t.criteria || '-'), p.columns.map((c) => h('td', {}, t.extra[c] ?? '-')))))));
}

/** 간트와 캘린더가 같은 조건을 함께 쓴다. */
function matched() {
  return p.tasks.filter((t) => (!state.status || label(t) === state.status || t.state === state.status) && (!state.who || (t.assignee || '없음') === state.who) && `${t.name} ${t.group ?? ''}`.toLowerCase().includes(state.q));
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
    const line = (cls, name, who, st, a, b, prog) => h('div', { class: `g ${cls}` }, h('span', {}, name), h('span', {}, who), h('span', {}, tag(st)), h('span', { class: 'small' }, a ? `${a} ~ ${b.slice(5)}` : '-'), lane(a, b, prog, st, a && `${name} ${a} ~ ${b}, ${pct(prog)}`));
    const rows = p.phases.flatMap((f) => {
      const mine = on.filter((t) => t.phaseId === f.id); if (!mine.length) return [];
      const seen = new Set();
      return [line('p', `${f.no}. ${f.name}`, '', f.state, f.start, f.end, f.progress), ...mine.flatMap((t) => {
        const g = t.groupId !== null && !seen.has(t.groupId) && f.groups.find((k) => k.id === t.groupId); if (g) seen.add(g.id);
        const row = h('div', { class: `g ${t.groupId === null ? 'l3' : 'l4'}` }, h('span', {}, t.name), h('span', {}, t.assignee || '-'), h('span', {}, tag(label(t))), h('span', { class: 'small' }, t.start && t.end ? `${t.start} ~ ${t.end.slice(5)}` : '-'), lane(t.end && t.start, t.end, t.progress, t.state, `${t.name} ${t.start} ~ ${t.end}, ${pct(t.progress)}`));
        return g ? [line('s', g.name, '', g.state, g.start, g.end, g.progress), row] : [row];
      })];
    });
    body.replaceChildren(rows.length ? h('div', { class: 'gantt' }, h('div', { class: 'g head' }, h('span', {}, '작업'), h('span', {}, '담당'), h('span', {}, '상태'), h('span', {}, '기간'), monthRow(from, to)), rows) : h('p', { class: 'empty' }, '조건에 맞는 작업이 없습니다.'));
  };
  draw();
  return h('section', { class: 'card' }, h('header', {}, filters(draw),
  h('div', { class: 'key' }, h('span', {}, h('i', { class: 'v' }), '마감일'), h('span', {}, h('i', { class: 'dash' }), '오늘'))), body);
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'], LANES = 5;
function calendar() {
  const today = num(p.today), due = num(p.deadline), off = new Map(p.holidays.map((x) => [num(x.date), x.name]));
  const key = (d) => { const x = new Date(d * 864e5); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
  const day = (d) => new Date(d * 864e5).getUTCDate(), dow = (d) => (d + 4) % 7;
  const text = (d) => `${key(d) % 12 + 1}월 ${day(d)}일 (${WEEK[dow(d)]})`;
  state.month ??= key(Math.max(num(p.start), Math.min(today, Math.max(due, num(p.expectedEnd ?? p.deadline)))));
  const title = h('h2', { 'aria-live': 'polite' }), body = h('div', { class: 'cal' }), none = h('div', { class: 'cal-none' });
  const move = (n) => { state.month = n; draw(); };
  function draw() {
    const m = state.month, first = Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5, last = Date.UTC(Math.floor(m / 12), m % 12 + 1, 1) / 864e5 - 1;
    const on = matched(), dated = on.filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end) })).sort((x, y) => x.a - y.a || y.b - x.b);
    title.textContent = `${Math.floor(m / 12)}년 ${m % 12 + 1}월`;
    const weeks = [];
    for (let sun = first - dow(first); sun <= last; sun += 7) weeks.push(week(sun, m, dated.filter((x) => x.a <= sun + 6 && x.b >= sun)));
    body.replaceChildren(h('div', { class: 'cal-head' }, WEEK.map((w, i) => h('span', { class: i ? '' : 'off' }, w))), ...weeks);
    const rest = on.filter((t) => !t.start || !t.end);
    none.replaceChildren(...(!on.length ? [h('p', { class: 'muted' }, '조건에 맞는 작업이 없습니다.')] : rest.length ? [h('button', { class: 'linkish', onclick: () => showTasks('일정 없는 작업', rest) }, `일정 없는 작업 ${rest.length}건`)] : []));
  }
  function week(sun, m, list) {
    const ends = [];
    const put = list.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i }; });
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => sun + i), rows = Math.min(ends.length, LANES);
    return h('div', { class: 'week', style: { 'grid-template-rows': `30px repeat(${Math.max(rows, 1)}, 24px) minmax(${ends.length > LANES ? 24 : 10}px, 1fr)` } },
      days.map((d, i) => h('div', { class: `day ${key(d) === m ? '' : 'out'} ${i === 0 || i === 6 || off.has(d) ? 'rest' : ''}`, style: { 'grid-column': i + 1 } })),
      days.map((d, i) => h('div', { class: `date ${key(d) === m ? '' : 'out'} ${i === 0 || off.has(d) ? 'off' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + 1 } },
        h('b', { 'aria-label': text(d) + (d === today ? ' 오늘' : '') }, String(day(d))), d === due && h('span', { class: 'due-tag' }, '마감일'), off.has(d) && h('span', { class: 'one', title: off.get(d) }, off.get(d)))),
      put.filter((x) => x.i < LANES).map(({ t, a, b, i }) => {
        const from = Math.max(a, sun), to = Math.min(b, sun + 6);
        return h('button', { class: `ev ${barClass(t.state)} ${a < sun ? 'more-l' : ''} ${b > sun + 6 ? 'more-r' : ''}`, title: `${t.name} · ${t.start} ~ ${t.end}`, 'aria-label': `${t.name}, ${label(t)}, ${t.assignee || '담당 없음'}, ${text(a)}부터 ${text(b)}까지`,
          style: { 'grid-column': `${from - sun + 1} / ${to - sun + 2}`, 'grid-row': i + 2 }, onclick: () => showTask(t) }, h('span', {}, t.name), t.assignee && h('small', {}, t.assignee));
      }),
      ends.length > LANES && days.map((d, i) => {
        const hidden = put.filter((x) => x.i >= LANES && x.a <= d && x.b >= d).length;
        return hidden > 0 && h('button', { class: 'ev-more', style: { 'grid-column': i + 1, 'grid-row': rows + 2 }, 'aria-label': `${text(d)} 작업 ${hidden}건 더 보기`, onclick: () => showTasks(text(d), list.filter((x) => x.a <= d && x.b >= d).map((x) => x.t)) }, `+${hidden}건`);
      }));
  }
  draw();
  return h('section', { class: 'card' },
    h('header', { class: 'cal-top' }, h('div', { class: 'cal-nav' }, title,
      h('button', { class: 'btn', 'aria-label': '이전 달', onclick: () => move(state.month - 1) }, '‹'), h('button', { class: 'btn', onclick: () => move(key(today)) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음 달', onclick: () => move(state.month + 1) }, '›')), filters(draw)),
    body, h('div', { class: 'cal-foot' }, h('div', { class: 'key' }, [['done', '완료'], ['run', '진행 중'], ['late', '지연'], ['todo', '예정']].map(([c, t]) => h('span', {}, h('i', { class: `ev-key ${c}` }), t))), none));
}
function showTask(t) {
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  dialog(t.name, (box, close) => box.append(h('div', { class: 'title' }, h('h2', {}, t.name), tag(label(t))),
    h('dl', { class: 'detail' }, row('단계', [t.phase, t.group].filter(Boolean).join(' · ')), row('담당', t.assignee || '없음'), row('기간', t.start && t.end ? `${t.start} ~ ${t.end}` : '일정 없음'),
      row('진행률', h('span', {}, meter(t.progress), pct(t.progress))), row('남은 기간', t.progress >= 1 ? '완료' : left(t.end)), row('완료 기준', t.criteria || '-'), p.columns.map((c) => row(c, t.extra[c] ?? '-'))),
    h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}
function showTasks(title, list) {
  dialog(title, (box, close) => box.append(h('h2', {}, `${title} · ${list.length}건`),
    h('ul', { class: 'list day-list' }, list.map((t) => h('li', {}, h('button', { class: 'pick', onclick: () => { close(); showTask(t); } }, h('span', {}, h('strong', {}, t.name), h('span', { class: 'muted small' }, [t.phase, t.assignee || '담당 없음'].join(' · '))), tag(label(t)))))),
    h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}

function people() {
  const hit = (n) => p.tasks.filter((t) => n === '전체' || (t.assignee || '없음') === n);
  const list = hit(state.person);
  const count = (s) => list.filter((t) => t.state === s).length;
  const phases = p.phases.map((f) => {
    const mine = list.filter((t) => t.phaseId === f.id), on = mine.filter((t) => t.days);
    const total = on.reduce((a, t) => a + t.days, 0), prog = total ? on.reduce((a, t) => a + t.done, 0) / total : 0;
    return { id: f.id, no: f.no, name: f.name, total: mine.length, remaining: mine.filter((t) => t.progress < 1).length, progress: prog, start: on.map((t) => t.start).sort()[0], end: on.map((t) => t.end).sort().at(-1),
      state: prog >= 1 ? '완료' : mine.some((t) => t.overdue) ? '지연' : prog > 0 ? '진행 중' : '예정' };
  }).filter((f) => f.total);
  return [
    h('div', { class: 'people', role: 'group', 'aria-label': '담당자' }, ['전체', ...p.people, ...(hit('없음').length ? ['없음'] : [])].map((n) => h('button', { 'aria-pressed': String(state.person === n), onclick: () => { state.person = n; render(); } }, n === '없음' ? '담당 없음' : n, h('span', {}, `${hit(n).length}건`)))),
    h('div', { class: 'charts who' }, h('section', { class: 'card' }, h('header', {}, h('h2', {}, '단계별 진행')), phases.length ? phaseTable(phases, list) : h('p', { class: 'empty' }, '맡은 작업이 없습니다.')),
      h('section', { class: 'card' }, h('header', {}, h('h2', {}, '상태별 작업')), donut(Object.fromEntries(['완료', '진행 중', '예정', '지연', '입력 확인', '일정 없음'].map((s) => [s, count(s)]))))),
    h('section', { class: 'card' }, h('header', {}, h('h2', {}, '작업 목록')), taskTable(list, '맡은 작업이 없습니다.')),
  ];
}

function history() {
  return [h('section', { class: 'card' }, h('header', {}, h('h2', {}, '업데이트 이력')), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['일시', '올린 사람', '바뀐 내용', '파일'].map((t) => h('th', {}, t)))),
    h('tbody', {}, p.uploads.map((u) => h('tr', {}, h('td', { class: 'nw' }, when(u.at)), h('td', { class: 'nw' }, u.user),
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
