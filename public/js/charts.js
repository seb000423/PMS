import { h, num, months, pct } from './common.js';

export function sCurve(p) {
  const box = h('div', { class: 'plot' });
  const pts = p.curve.map((c) => ({ ...c, d: num(c.date) }));
  const from = pts[0].d, to = pts.at(-1).d, today = num(p.today), due = num(p.deadline);
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    const L = 46, R = 14, T = 22, B = 26;
    const x = (d) => L + ((d - from) / (to - from || 1)) * (W - L - R), y = (v) => T + (1 - v) * (H - T - B);
    const path = (list, k) => list.map((c, i) => `${i ? 'L' : 'M'}${x(c.d).toFixed(1)} ${y(c[k]).toFixed(1)}`).join('');
    const act = pts.filter((c) => c.actual !== null), last = act.at(-1);
    const svg = h('svg', { role: 'img', 'aria-label': `오늘까지 실제 ${pct(p.actual)}, 계획 ${pct(p.plan)}`, viewBox: `0 0 ${W} ${H}` },
      [0, .25, .5, .75, 1].map((v) => [h('line', { class: v ? 'grid' : 'axis', x1: L, x2: W - R, y1: y(v), y2: y(v) }), h('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `${v * 100}%`)]),
      months(from, to).filter((m) => x(m.at) < W - 50).map((m) => h('text', { x: x(m.at), y: H - 6 }, W < 500 ? `${m.month}월` : m.text)),
      h('line', { x1: x(due), x2: x(due), y1: T, y2: y(0), stroke: '#262521', 'stroke-width': 1.5 }), h('text', { x: x(due) - 5, y: 13, 'text-anchor': 'end' }, '마감일'),
      today >= from && today <= to && [h('line', { x1: x(today), x2: x(today), y1: T, y2: y(0), stroke: '#77746a', 'stroke-dasharray': '3 3' }), h('text', { x: x(today) + 4, y: 13 }, '오늘')],
      h('path', { d: path(pts, 'plan'), fill: 'none', stroke: '#8a867a', 'stroke-width': 2, 'stroke-dasharray': '5 4' }),
      act.length > 1 && h('path', { d: path(act, 'actual'), fill: 'none', style: { stroke: 'var(--run)' }, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
      last && h('circle', { cx: x(last.d), cy: y(last.actual), r: 4.5, style: { fill: 'var(--run)' }, stroke: '#fff', 'stroke-width': 2 }));
    const cross = h('line', { y1: T, y2: y(0), stroke: '#77746a', visibility: 'hidden' });
    svg.append(cross);
    const tip = h('div', { class: 'tip', hidden: true });
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; // 화면 배율과 무관한 위치
      const at = from + ((px - L) / (W - L - R)) * (to - from);
      const c = pts.reduce((a, b) => (Math.abs(b.d - at) < Math.abs(a.d - at) ? b : a));
      cross.setAttribute('x1', x(c.d)); cross.setAttribute('x2', x(c.d)); cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(h('div', {}, c.date), h('div', {}, `계획 ${pct(c.plan)}`), c.actual !== null ? h('div', {}, `실제 ${pct(c.actual)}`) : '');
      tip.hidden = false;
      tip.style.top = `${T + 6}px`; tip.style.left = `${Math.min(x(c.d) + 10, W - tip.offsetWidth - 4)}px`;
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
    box.replaceChildren(svg, tip);
  };
  new ResizeObserver(draw).observe(box);
  return box;
}

const COLORS = { 완료: 'var(--done)', '진행 중': 'var(--run)', 예정: 'var(--todo)', 지연: 'var(--late)', '입력 확인': 'var(--warn)', '일정 없음': '#deded9' };
export function donut(counts, pick) {
  const items = Object.keys(COLORS).map((k) => [k, counts[k] ?? 0]).filter(([k, v]) => v || ['완료', '진행 중', '예정', '지연'].includes(k));
  const total = items.reduce((a, [, v]) => a + v, 0);
  const r = 62, c = 2 * Math.PI * r, live = items.filter(([, v]) => v);
  let at = 0;
  return h('div', { class: 'donut' },
    h('svg', { viewBox: '0 0 168 168', role: 'img', 'aria-label': items.map(([k, v]) => `${k} ${v}건`).join(', ') },
      h('circle', { cx: 84, cy: 84, r, fill: 'none', stroke: '#eeeeeb', 'stroke-width': 18 }),
      live.map(([k, v]) => {
        const len = (v / total) * c, gap = live.length > 1 ? 2 : 0;
        const el = h('circle', { cx: 84, cy: 84, r, fill: 'none', 'stroke-width': 18, 'stroke-dasharray': `${Math.max(1, len - gap)} ${c}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 84 84)', style: { stroke: COLORS[k] }, class: 'pickable', onclick: () => pick(k) });
        const title = document.createElementNS('http://www.w3.org/2000/svg', 'title'); title.textContent = `${k} ${v}건`; el.append(title);
        at += len; return el;
      }),
      h('text', { x: 84, y: 88, 'text-anchor': 'middle', class: 'total' }, `${total}건`), h('text', { x: 84, y: 107, 'text-anchor': 'middle', class: 'cap' }, '전체 작업')),
    h('ul', { class: 'legend' }, items.map(([k, v]) => h('li', {}, h('button', { disabled: !v, 'aria-label': `${k} 작업 ${v}건 보기`, onclick: () => pick(k) }, h('i', { style: { background: COLORS[k] } }), k, h('b', {}, `${v}건`), h('span', { class: 'share' }, total ? pct(v / total) : '0%'))))));
}
