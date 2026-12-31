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
  const move = (n) => { state.month = n; draw(); };
  function draw() {
    const m = state.month, first = Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5, last = Date.UTC(Math.floor(m / 12), m % 12 + 1, 1) / 864e5 - 1;
    const on = tasks(), dated = on.filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end) })).sort((x, y) => x.a - y.a || y.b - x.b || (colors ? x.t.p.id - y.t.p.id : 0));
    title.textContent = `${Math.floor(m / 12)}년 ${m % 12 + 1}월`;
    panel.hidden = byPerson && state.view === 'people';
    if (panel.hidden) { peopleView(first, last, dated); return rest(on); }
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
  /** 담당자마다 한 줄씩, 한 달을 가로로 펼쳐 여러 사람의 일을 동시에 본다. */
  function peopleView(first, last, dated) {
    const count = last - first + 1, days = Array.from({ length: count }, (_, i) => first + i), cols = { 'grid-template-columns': `var(--who) repeat(${count}, minmax(28px, 1fr))` };
    const names = byPerson().filter((n) => !state.who || n === (state.who === '없음' ? '' : state.who));
    const shade = (rows) => days.map((d, i) => h('div', { class: `pday ${dow(d) % 6 === 0 || off.has(d) ? 'rest' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + 2, 'grid-row': `1 / ${rows + 2}` } }));
    const line = (name) => {
      const ends = [], mine = dated.filter((x) => (x.t.assignee || '') === name && x.a <= last && x.b >= first);
      const put = mine.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i }; });
      const rows = Math.max(1, ends.length);
      return h('div', { class: 'pline', style: { ...cols, 'grid-template-rows': `repeat(${rows}, 26px) 6px` } }, shade(rows),
        h('div', { class: 'pname', style: { 'grid-row': `1 / ${rows + 2}` } }, person(name), h('span', { class: 'muted small' }, `${mine.length}건`)),
        put.map((x) => bar(x, first, last, 2, x.i + 1, false)));
    };
    body.className = `cal people-cal ${colors ? 'by-pj' : ''}`;
    body.replaceChildren(h('div', { class: 'phead', style: cols }, h('span', {}, '담당자'), days.map((d) => h('span', { class: `${dow(d) === 0 || off.has(d) ? 'off' : ''} ${d === today ? 'today' : ''}`, title: [text(d), off.get(d)].filter(Boolean).join(' ') }, h('b', {}, String(day(d))), WEEK[dow(d)]))), ...names.map(line));
  }
  function bar({ t, a, b, thin }, from, to, col, row, who) {
    const x = Math.max(a, from), y = Math.min(b, to);
    return h('button', { class: `ev ${barClass(t.state)} ${a < from ? 'more-l' : ''} ${b > to ? 'more-r' : ''} ${thin ? 'thin' : ''}`, title: [t.assignee || '담당자 미지정', t.name, sub(t), `${t.start} ~ ${t.end}`].filter(Boolean).join(' · '), 'aria-label': `${t.assignee || '담당자 미지정'}, ${t.name}, ${[sub(t), label(t)].filter(Boolean).join(', ')}, ${text(a)}부터 ${text(b)}까지`,
      style: { 'grid-column': `${x - from + col} / ${y - from + col + 1}`, 'grid-row': row, ...(colors && { '--pj': colors.get(t.p.id) }) }, onclick: () => open(t) },
      !thin && [who && !solo && person(t.assignee), h('span', { class: 'what' }, t.name), sub(t) && h('small', {}, colors && ['지연', '완료'].includes(t.state) ? `${t.state} · ${sub(t)}` : sub(t))]);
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
    const put = list.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i, thin: colors && x.a < sun && !named }; });
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => sun + i), rows = Math.min(ends.length, lanes);
    const tall = (i) => (!colors ? 24 : put.some((x) => x.i === i && !x.thin) ? 48 : 13);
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
    const box = h('div', { class: 'seg', role: 'group', 'aria-label': '보기 방식' });
    const paint = () => box.replaceChildren(...[['month', '프로젝트 일정'], ['people', '담당자 일정']].map(([k, name]) => h('button', { 'aria-pressed': String((state.view ?? 'month') === k), onclick: () => { state.view = k; paint(); draw(); } }, name)));
    paint(); return box;
  }
  draw();
  return h('section', { class: 'card' },
    h('header', { class: 'cal-top' }, h('div', { class: 'cal-nav' }, title,
      h('button', { class: 'btn', 'aria-label': '이전 달', onclick: () => move(state.month - 1) }, '‹'), h('button', { class: 'btn', onclick: () => move(key(today)) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음 달', onclick: () => move(state.month + 1) }, '›')),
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
