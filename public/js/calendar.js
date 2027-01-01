import { h, dialog, pct, tag, tags, label, barClass, meter, num, dday, person } from './common.js';
import { editTask } from './edit.js';
import { fileList } from './files.js';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'], LANES = 5;
/** 월별 달력. 프로젝트 하나와 전체 일정이 함께 쓴다. dues: [{ at, project }] */
export function calendarCard({ state, today, start, end, holidays, dues, tasks, filters, sub, open, add, byPerson, lanes = LANES, colors, solo, note, projects }) {
  const off = new Map(holidays.map((x) => [num(x.date), x.name]));
  const key = (d) => { const x = new Date(d * 864e5); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
  const day = (d) => new Date(d * 864e5).getUTCDate(), dow = (d) => (d + 4) % 7;
  const text = (d) => `${key(d) % 12 + 1}월 ${day(d)}일 (${WEEK[dow(d)]})`;
  state.month ??= key(Math.max(start, Math.min(today, end)));
  const title = h('h2', { 'aria-live': 'polite' }), body = h('div', { class: 'cal' }), none = h('div', { class: 'cal-none' }), panel = h('div', { class: 'day-panel' }), legend = h('div', { class: 'key' }, colors ? '' : [['done', '완료'], ['run', '진행 중'], ['late', '지연'], ['todo', '예정']].map(([c, t]) => h('span', {}, h('i', { class: `ev-key ${c}` }), t)));
  const weekly = () => byPerson && state.view === 'people', listed = () => state.people === 'board';
  const who = () => byPerson().filter((n) => !state.who || n === (state.who === '없음' ? '' : state.who));
  const step = (n) => { if (weekly()) { state.monday = n ? state.monday + n * 7 : today - (dow(today) + 6) % 7; draw(); } else move(n ? state.month + n : key(today)); };
  const move = (n) => { state.month = n; draw(); };
  function draw() {
    const m = state.month, first = Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5, last = Date.UTC(Math.floor(m / 12), m % 12 + 1, 1) / 864e5 - 1;
    const on = tasks(), dated = on.filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end) })).sort((x, y) => x.a - y.a || (colors ? x.t.p.id - y.t.p.id : 0) || y.b - x.b);
    title.textContent = `${Math.floor(m / 12)}년 ${m % 12 + 1}월`;
    panel.hidden = byPerson && state.view === 'people';
    if (panel.hidden) {
      state.monday ??= Math.max(start, Math.min(today, end)) - (dow(Math.max(start, Math.min(today, end))) + 6) % 7;
      const a = state.monday, b = a + 6;
      title.textContent = listed() ? `${text(today)} 기준` : `${key(a) % 12 + 1}월 ${day(a)}일 ~ ${key(b) === key(a) ? '' : `${key(b) % 12 + 1}월 `}${day(b)}일`;
      (listed() ? boardView : peopleView)(dated); return rest(on);
    }
    body.className = `cal ${colors ? 'by-pj' : ''}`;
    const weeks = [];
    for (let sun = first - dow(first); sun <= last; sun += 7) weeks.push(week(sun, m, dated.filter((x) => x.a <= sun + 6 && x.b >= sun)));
    body.replaceChildren(h('div', { class: 'cal-head' }, WEEK.map((w, i) => h('span', { class: i ? '' : 'off' }, w))), ...weeks);
    if (!state.day || key(state.day) !== m) state.day = key(today) === m ? today : first;
    pickDay(state.day, dated); rest(on);
  }
  /** 휴대폰에서는 달력에 건수만 두고, 누른 날의 작업을 아래에 목록으로 보여준다. */
  function pickDay(d, dated) {
    state.day = d; const list = dated.filter((x) => x.a <= d && x.b >= d).map((x) => x.t), due = dues().filter((x) => x.at === d);
    body.querySelectorAll('.day-hit').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.d) === d)));
    panel.replaceChildren(h('h3', {}, text(d), h('span', { class: 'muted' }, `${list.length}건`)), ...due.map((x) => h('p', { class: 'day-due' }, h('span', { class: 'due-tag' }, '마감일'), x.project && h('a', { href: `/projects/${x.project.id}` }, x.project.name))),
      list.length ? h('ul', { class: 'list' }, list.map((t) => taskRow(t, sub, () => open(t)))) : h('p', { class: 'muted' }, '작업 없음'));
  }
  function rest(on) {
    const list = on.filter((t) => !t.start || !t.end);
    none.replaceChildren(...(!on.length && !note?.() ? [h('p', { class: 'muted' }, '조건에 맞는 작업이 없습니다.')] : list.length ? [h('button', { class: 'linkish', onclick: () => showTasks('일정 없는 작업', list, sub, open) }, `일정 없는 작업 ${list.length}건`)] : []), ...(note?.() ? [h('span', { class: 'muted' }, note())] : []));
    if (colors) legend.replaceChildren(...projects().map((p) => h('span', {}, h('i', { class: 'pj-key', style: { '--p': colors.get(p.id) } }), p.name)), ...[['late', '지연'], ['todo', '예정'], ['done', '완료']].map(([c, t]) => h('span', {}, h('i', { class: `pj-key ${c}` }), t)));
  }
  /** 담당자마다 한 줄씩, 고른 주를 넓게 펼쳐 작업 이름이 잘리지 않게 보여준다. 주말은 좁게 둔다. */
  function peopleView(dated) {
    const first = state.monday, last = first + 6, days = Array.from({ length: 7 }, (_, i) => first + i), rest = (d) => dow(d) % 6 === 0 || off.has(d);
    const cols = { 'grid-template-columns': `var(--who) ${days.map((d) => (dow(d) % 6 === 0 ? 'minmax(0, .4fr)' : 'minmax(0, 1fr)')).join(' ')}` };
    const line = (name) => {
      const ends = [], mine = dated.filter((x) => (x.t.assignee || '') === name && x.a <= last && x.b >= first);
      const put = mine.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i }; });
      // 지난주 이전에 밀린 작업은 이 주의 칸에 없으므로 이름 옆에 따로 알린다.
      const before = dated.filter((x) => (x.t.assignee || '') === name && x.t.state === '지연' && x.b < first).map((x) => x.t);
      const rows = Math.max(1, ends.length), all = { 'grid-row': `1 / ${rows + 1}` };
      return h('div', { class: `pline ${mine.length ? '' : 'idle'}`, style: cols }, days.map((d, i) => h('div', { class: `pday ${rest(d) ? 'rest' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + 2, ...all } })),
        h('div', { class: 'pname', style: all }, person(name), (mine.length > 0 || !before.length) && h('span', { class: 'muted small' }, mine.length ? `${mine.length}건` : '작업 없음'),
          before.length > 0 && h('button', { class: 'behind', title: '이전 주에 마감이 지난 작업', onclick: () => showTasks(`${name || '미지정'} 이전 주 지연`, before, sub, open) }, `이전 지연 ${before.length}건`)),
        once(put, first).map((x) => withDates(x, first, last, 2, x.i + 1)));
    };
    body.className = 'cal people-cal by-pj';
    body.replaceChildren(h('div', { class: 'phead', style: cols }, h('span', {}, '담당자'), days.map((d) => h('span', { class: `${dow(d) === 0 || off.has(d) ? 'off' : ''} ${d === today ? 'today' : ''}`, title: [text(d), off.get(d)].filter(Boolean).join(' ') }, h('b', {}, String(day(d))), ` ${WEEK[dow(d)]}`, d === today && h('strong', {}, '오늘')))), ...who().map(line));
  }
  /** 바로 위 막대와 프로젝트와 시작 칸이 같으면 프로젝트 이름을 다시 적지 않는다. 지연은 글자로도 알려야 하므로 그대로 둔다. */
  function once(put, from) {
    const at = (x) => Math.max(x.a, from);
    return put.map((x) => ({ ...x, cont: Boolean(colors) && x.t.state !== '지연' && put.some((y) => y.i === x.i - 1 && !y.thin && at(y) === at(x) && y.t.p.id === x.t.p.id) }));
  }
  /** 기간을 글자로도 적은 막대. 날짜 칸이 없는 화면에서 쓴다. */
  function withDates(x, ...at) {
    const md = (d) => `${key(d) % 12 + 1}/${day(d)}`, el = bar(x, ...at, false);
    el.append(h('small', { class: 'when' }, x.a === x.b ? md(x.a) : `${md(x.a)} ~ ${md(x.b)}`)); return el;
  }
  /** 담당자마다 지연, 이번 주, 다음 주, 이후로 나눠 목록으로 보여준다. */
  function boardView(dated) {
    const mon = today - (dow(today) + 6) % 7, kinds = [['지연', (x) => x.t.state === '지연'], ['이번 주', (x) => x.a <= mon + 6 && x.b >= mon], ['다음 주', (x) => x.a <= mon + 13 && x.b >= mon + 7], ['이후', (x) => x.a > mon + 13], ...(dated.some((x) => x.b < mon && x.t.state !== '지연') ? [['지난 작업', () => true]] : [])];
    const cols = { 'grid-template-columns': `var(--who) repeat(${kinds.length}, minmax(0, 1fr))` }, MAX = 4;
    const line = (name) => {
      const mine = dated.filter((x) => (x.t.assignee || '') === name), cells = kinds.map(() => []);
      for (const x of mine) cells[kinds.findIndex(([, is]) => is(x))]?.push(x);
      // 칸마다 같은 프로젝트끼리 모으고, 이어지는 프로젝트 이름은 한 번만 적는다.
      for (const [i, list] of cells.entries()) cells[i] = [...Map.groupBy(list, (x) => x.t.p.id).values()].flatMap((g) => g.map((x, n) => ({ ...x, cont: n > 0 })));
      return h('div', { class: 'pline', style: cols }, h('div', { class: 'pname' }, person(name), h('span', { class: 'muted small' }, `${mine.length}건`)),
        cells.map((list, i) => h('div', { class: `pcell ${list.length ? '' : 'none'}`, 'data-label': kinds[i][0] }, list.slice(0, MAX).map((x) => { const el = withDates(x, x.a, x.b, 1, 'auto'); el.style.gridColumn = '1'; return el; }),
          list.length > MAX && h('button', { class: 'ev-more', onclick: () => showTasks(`${name || '미지정'} ${kinds[i][0]}`, list.map((x) => x.t), sub, open) }, `+${list.length - MAX}건`))));
    };
    body.className = 'cal people-cal by-pj board';
    body.replaceChildren(h('div', { class: 'phead', style: cols }, h('span', {}, '담당자'), kinds.map(([k]) => h('span', { class: k === '지연' ? 'off' : '' }, k))), ...who().map(line));
  }
  function bar({ t, a, b, thin, cont }, from, to, col, row, who) {
    const x = Math.max(a, from), y = Math.min(b, to);
    return h('button', { class: `ev ${barClass(t.state)} ${a < from ? 'more-l' : ''} ${b > to ? 'more-r' : ''} ${thin ? 'thin' : ''} ${cont ? 'cont' : ''}`, title: [t.assignee || '담당자 미지정', t.name, sub(t), `${t.start} ~ ${t.end}`].filter(Boolean).join(' · '), 'aria-label': `${t.assignee || '담당자 미지정'}, ${t.name}, ${[sub(t), label(t)].filter(Boolean).join(', ')}, ${text(a)}부터 ${text(b)}까지`,
      style: { 'grid-column': `${x - from + col} / ${y - from + col + 1}`, 'grid-row': row, ...(colors && { '--pj': colors.get(t.p.id) }) }, onclick: () => open(t) },
      !thin && [who && !solo && person(t.assignee), h('span', { class: 'what' }, t.name), !cont && sub(t) && h('small', {}, colors && ['지연', '완료'].includes(t.state) ? `${t.state} · ${sub(t)}` : sub(t))]);
  }
  function dueTag(d) {
    const here = dues().filter((x) => x.at === d);
    if (!here.length) return null;
    if (!here[0].project) return h('span', { class: 'due-tag' }, '마감일');
    return h('button', { class: 'due-tag one', title: `마감: ${here.map((x) => x.project.name).join(', ')}`, onclick: () => dialog('프로젝트 마감', (box, close) => box.append(h('h2', {}, `${text(d)} 프로젝트 마감`),
      h('ul', { class: 'list' }, here.map((x) => h('li', { class: 'r' }, h('a', { href: `/projects/${x.project.id}` }, x.project.name), tag(x.project.status)))), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))) }, here.length > 1 ? `마감 ${here.length}건` : `마감 ${here[0].project.name}`);
  }
  function week(sun, m, list) {
    // 여러 주 이어지는 작업은 첫 주, 달의 첫 주, 오늘이 있는 주에만 이름을 적고 나머지는 가는 선으로 잇는다.
    const named = key(sun) !== m || day(sun) === 1 || (today >= sun && today <= sun + 6);
    const ends = [];
    const put = once(list.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i, thin: colors && x.a < sun && !named }; }), sun);
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => sun + i), rows = Math.min(ends.length, lanes);
    const tall = (i) => (!colors ? 24 : put.some((x) => x.i === i && !x.thin && !x.cont) ? 48 : put.some((x) => x.i === i && x.cont) ? 29 : 13);
    return h('div', { class: 'week', style: { 'grid-template-rows': `30px ${Array.from({ length: Math.max(rows, 1) }, (_, i) => `${tall(i)}px`).join(' ')} minmax(${ends.length > lanes ? 24 : 10}px, 1fr)` } },
      days.map((d, i) => h('div', { class: `day ${key(d) === m ? '' : 'out'} ${i === 0 || i === 6 || off.has(d) ? 'rest' : ''} ${colors && d === today ? 'today' : ''}`, style: { 'grid-column': i + 1 } })),
      days.map((d, i) => h('div', { class: `date ${key(d) === m ? '' : 'out'} ${i === 0 || off.has(d) ? 'off' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + 1 } },
        h('b', { 'aria-label': text(d) + (d === today ? ' 오늘' : '') }, String(day(d))), colors && d === today && h('strong', {}, '오늘'), dueTag(d), off.has(d) && h('span', { class: 'one', title: off.get(d) }, off.get(d)))),
      days.map((d, i) => {
        const mine = list.filter((x) => x.a <= d && x.b >= d), kinds = [...new Set(mine.map((x) => barClass(x.t.state)))];
        return h('button', { class: 'day-hit', 'data-d': d, style: { 'grid-column': i + 1 }, 'aria-label': `${text(d)} 작업 ${mine.length}건`, onclick: () => pickDay(d, tasks().filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end) }))) },
          h('span', { class: 'dots' }, kinds.map((k) => h('i', { class: k }))), mine.length > 0 && h('small', {}, `${mine.length}건`));
      }),
      put.filter((x) => x.i < lanes).map((x) => bar(x, sun, sun + 6, 1, x.i + 2, true)),
      ends.length > lanes && days.map((d, i) => {
        const hidden = put.filter((x) => x.i >= lanes && x.a <= d && x.b >= d).length;
        return hidden > 0 && h('button', { class: 'ev-more', style: { 'grid-column': i + 1, 'grid-row': rows + 2 }, 'aria-label': `${text(d)} 작업 ${hidden}건 더 보기`, onclick: () => showTasks(text(d), list.filter((x) => x.a <= d && x.b >= d).map((x) => x.t), sub, open) }, `+${hidden}건`);
      }));
  }
  function modes() {
    const paint = () => { kind.hidden = !weekly(); box.replaceChildren(...pick([['month', '프로젝트 일정'], ['people', '담당자 일정']], state.view ?? 'month', (k) => { state.view = k; keep('calendar-view', k); })); kind.replaceChildren(...pick([['week', '한 주'], ['board', '할 일 목록']], state.people, (k) => { state.people = k; keep('people-view', k); })); };
    const keep = (name, v) => { try { localStorage.setItem(name, v); } catch { /* 저장이 막혀 있으면 이번에만 바꾼다 */ } };
    const pick = (list, on, set) => list.map(([k, name]) => h('button', { 'aria-pressed': String(on === k), onclick: () => { set(k); paint(); draw(); } }, name));
    const box = h('div', { class: 'seg', role: 'group', 'aria-label': '보기 방식' }), kind = h('div', { class: 'seg', role: 'group', 'aria-label': '담당자 일정 보기 방식' });
    paint(); return [box, kind];
  }
  draw();
  return h('section', { class: 'card' },
    h('header', { class: 'cal-top' }, h('div', { class: 'cal-nav' }, title,
      h('button', { class: 'btn', 'aria-label': '이전', onclick: () => step(-1) }, '‹'), h('button', { class: 'btn', onclick: () => step(0) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음', onclick: () => step(1) }, '›')),
      h('div', { class: 'cal-tools' }, byPerson && modes(), filters(draw), add && h('button', { class: 'btn primary', onclick: add }, '작업 추가'))),
    body, panel, h('div', { class: 'cal-foot' }, legend, none));
}
export function showTask(t, p, { link, onDone } = {}) {
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  dialog(t.name, (box, close) => box.append(h('div', { class: 'title' }, person(t.assignee), h('h2', {}, t.name), tags(t)),
    h('dl', { class: 'detail' }, link && row('프로젝트', p.name), row('단계', [t.phase, t.group].filter(Boolean).join(' · ')), row('기간', t.start && t.end ? `${t.start} ~ ${t.end} (${t.duration}일)` : '일정 없음'),
      row('진행률', h('span', {}, meter(t.progress), pct(t.progress))), row('남은 기간', t.progress >= 1 ? '완료' : t.end ? dday(num(t.end) - num(p.today)) : '-'), row('완료 기준', t.criteria || '-'), row('산출물', h('div', {}, t.output && h('div', {}, t.output), fileList({ p, t, onDone: async () => { close(); await onDone?.(); } }))), p.columns.map((c) => row(c, t.extra[c] ?? '-'))),
    h('footer', {}, link && h('a', { class: 'btn', href: `/projects/${p.id}#calendar` }, '프로젝트 일정 보기'), h('button', { class: 'btn', onclick: close }, '닫기'), onDone && h('button', { class: 'btn primary', onclick: () => { close(); editTask({ p, t, onDone }); } }, '편집'))));
}
export function showTasks(title, list, sub, open) {
  dialog(title, (box, close) => box.append(h('h2', {}, `${title} · ${list.length}건`),
    h('ul', { class: 'list day-list' }, list.map((t) => taskRow(t, sub, () => { close(); open(t); }))),
    h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}

function taskRow(t, sub, go) {
  return h('li', {}, h('button', { class: 'pick', onclick: go }, h('span', {}, h('span', { class: 'who-what' }, person(t.assignee), h('strong', {}, t.name)), h('span', { class: 'muted small' }, [sub(t), t.phase].filter(Boolean).join(' · '))), tags(t)));
}
