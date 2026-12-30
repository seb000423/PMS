import { h, dialog, pct, tag, label, barClass, meter, num, dday } from './common.js';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'], LANES = 5;
/** 월별 달력. 프로젝트 하나와 전체 일정이 함께 쓴다. dues: [{ at, project }] */
export function calendarCard({ state, today, start, end, holidays, dues, tasks, filters, sub, open, lanes = LANES }) {
  const off = new Map(holidays.map((x) => [num(x.date), x.name]));
  const key = (d) => { const x = new Date(d * 864e5); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
  const day = (d) => new Date(d * 864e5).getUTCDate(), dow = (d) => (d + 4) % 7;
  const text = (d) => `${key(d) % 12 + 1}월 ${day(d)}일 (${WEEK[dow(d)]})`;
  state.month ??= key(Math.max(start, Math.min(today, end)));
  const title = h('h2', { 'aria-live': 'polite' }), body = h('div', { class: 'cal' }), none = h('div', { class: 'cal-none' });
  const move = (n) => { state.month = n; draw(); };
  function draw() {
    const m = state.month, first = Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5, last = Date.UTC(Math.floor(m / 12), m % 12 + 1, 1) / 864e5 - 1;
    const on = tasks(), dated = on.filter((t) => t.start && t.end).map((t) => ({ t, a: num(t.start), b: num(t.end) })).sort((x, y) => x.a - y.a || y.b - x.b);
    title.textContent = `${Math.floor(m / 12)}년 ${m % 12 + 1}월`;
    const weeks = [];
    for (let sun = first - dow(first); sun <= last; sun += 7) weeks.push(week(sun, m, dated.filter((x) => x.a <= sun + 6 && x.b >= sun)));
    body.replaceChildren(h('div', { class: 'cal-head' }, WEEK.map((w, i) => h('span', { class: i ? '' : 'off' }, w))), ...weeks);
    const rest = on.filter((t) => !t.start || !t.end);
    none.replaceChildren(...(!on.length ? [h('p', { class: 'muted' }, '조건에 맞는 작업이 없습니다.')] : rest.length ? [h('button', { class: 'linkish', onclick: () => showTasks('일정 없는 작업', rest, sub, open) }, `일정 없는 작업 ${rest.length}건`)] : []));
  }
  function dueTag(d) {
    const here = dues().filter((x) => x.at === d);
    if (!here.length) return null;
    if (!here[0].project) return h('span', { class: 'due-tag' }, '마감일');
    return h('button', { class: 'due-tag one', title: `마감: ${here.map((x) => x.project.name).join(', ')}`, onclick: () => dialog('프로젝트 마감', (box, close) => box.append(h('h2', {}, `${text(d)} 프로젝트 마감`),
      h('ul', { class: 'list' }, here.map((x) => h('li', { class: 'r' }, h('a', { href: `/projects/${x.project.id}` }, x.project.name), tag(x.project.status)))), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))) }, here.length > 1 ? `마감 ${here.length}건` : `마감 ${here[0].project.name}`);
  }
  function week(sun, m, list) {
    const ends = [];
    const put = list.map((x) => { let i = ends.findIndex((e) => e < x.a); if (i < 0) i = ends.length; ends[i] = x.b; return { ...x, i }; });
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => sun + i), rows = Math.min(ends.length, lanes);
    return h('div', { class: 'week', style: { 'grid-template-rows': `30px repeat(${Math.max(rows, 1)}, 24px) minmax(${ends.length > lanes ? 24 : 10}px, 1fr)` } },
      days.map((d, i) => h('div', { class: `day ${key(d) === m ? '' : 'out'} ${i === 0 || i === 6 || off.has(d) ? 'rest' : ''}`, style: { 'grid-column': i + 1 } })),
      days.map((d, i) => h('div', { class: `date ${key(d) === m ? '' : 'out'} ${i === 0 || off.has(d) ? 'off' : ''} ${d === today ? 'today' : ''}`, style: { 'grid-column': i + 1 } },
        h('b', { 'aria-label': text(d) + (d === today ? ' 오늘' : '') }, String(day(d))), dueTag(d), off.has(d) && h('span', { class: 'one', title: off.get(d) }, off.get(d)))),
      put.filter((x) => x.i < lanes).map(({ t, a, b, i }) => {
        const from = Math.max(a, sun), to = Math.min(b, sun + 6);
        return h('button', { class: `ev ${barClass(t.state)} ${a < sun ? 'more-l' : ''} ${b > sun + 6 ? 'more-r' : ''}`, title: [t.name, sub(t), `${t.start} ~ ${t.end}`].filter(Boolean).join(' · '), 'aria-label': `${t.name}, ${sub(t) || '담당 없음'}, ${label(t)}, ${text(a)}부터 ${text(b)}까지`,
          style: { 'grid-column': `${from - sun + 1} / ${to - sun + 2}`, 'grid-row': i + 2 }, onclick: () => open(t) }, h('span', {}, t.name), sub(t) && h('small', {}, sub(t)));
      }),
      ends.length > lanes && days.map((d, i) => {
        const hidden = put.filter((x) => x.i >= lanes && x.a <= d && x.b >= d).length;
        return hidden > 0 && h('button', { class: 'ev-more', style: { 'grid-column': i + 1, 'grid-row': rows + 2 }, 'aria-label': `${text(d)} 작업 ${hidden}건 더 보기`, onclick: () => showTasks(text(d), list.filter((x) => x.a <= d && x.b >= d).map((x) => x.t), sub, open) }, `+${hidden}건`);
      }));
  }
  draw();
  return h('section', { class: 'card' },
    h('header', { class: 'cal-top' }, h('div', { class: 'cal-nav' }, title,
      h('button', { class: 'btn', 'aria-label': '이전 달', onclick: () => move(state.month - 1) }, '‹'), h('button', { class: 'btn', onclick: () => move(key(today)) }, '오늘'), h('button', { class: 'btn', 'aria-label': '다음 달', onclick: () => move(state.month + 1) }, '›')), filters(draw)),
    body, h('div', { class: 'cal-foot' }, h('div', { class: 'key' }, [['done', '완료'], ['run', '진행 중'], ['late', '지연'], ['todo', '예정']].map(([c, t]) => h('span', {}, h('i', { class: `ev-key ${c}` }), t))), none));
}
export function showTask(t, p, link) {
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  dialog(t.name, (box, close) => box.append(h('div', { class: 'title' }, h('h2', {}, t.name), tag(label(t))),
    h('dl', { class: 'detail' }, link && row('프로젝트', p.name), row('단계', [t.phase, t.group].filter(Boolean).join(' · ')), row('담당', t.assignee || '없음'), row('기간', t.start && t.end ? `${t.start} ~ ${t.end}` : '일정 없음'),
      row('진행률', h('span', {}, meter(t.progress), pct(t.progress))), row('남은 기간', t.progress >= 1 ? '완료' : t.end ? dday(num(t.end) - num(p.today)) : '-'), row('완료 기준', t.criteria || '-'), p.columns.map((c) => row(c, t.extra[c] ?? '-'))),
    h('footer', {}, link && h('a', { class: 'btn', href: `/projects/${p.id}#calendar` }, '프로젝트 일정 보기'), h('button', { class: 'btn', onclick: close }, '닫기'))));
}
function showTasks(title, list, sub, open) {
  dialog(title, (box, close) => box.append(h('h2', {}, `${title} · ${list.length}건`),
    h('ul', { class: 'list day-list' }, list.map((t) => h('li', {}, h('button', { class: 'pick', onclick: () => { close(); open(t); } }, h('span', {}, h('strong', {}, t.name), h('span', { class: 'muted small' }, [t.phase, sub(t) || '담당 없음'].join(' · '))), tag(label(t)))))),
    h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기'))));
}
