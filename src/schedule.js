// 엑셀 간트차트의 수식(보조 열 BV~CK)과 옛 요약 탭의 수식을 그대로 옮긴 계산.
// 오늘 날짜에 따라 값이 달라지므로 저장하지 않고 볼 때마다 계산한다.
import { calendar, toIso } from './dates.js';

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);

export function compute(model, todaySerial) {
  const now = model.baseDate ?? todaySerial;
  const cal = calendar(model.holidays);
  const pct = new Map(model.statuses);
  // 완료 바로 뒤의 두 상태(승인 요청, 반려)만 승인 작업용이고 나머지는 모든 작업에 쓴다.
  const doneAt = model.statuses.findIndex(([n]) => n === '완료'), last = doneAt < 0 ? 2 : doneAt;
  const basic = new Set(model.statuses.filter((_, i) => i <= last || i > last + 2).map(([n]) => n));

  let lastEnd = 0, lastPlanEnd = 0, phase = null, group = null;
  const phases = [];
  const tasks = [];
  const follow = (last) => (last ? cal.workday(last, 1) : model.start);

  // 어떤 날까지 끝났어야 할 작업일 수
  const planned = (t, day) => (!t.days || day < t.planStart ? 0
    : Math.min(t.days, cal.between(t.planStart, day) + (cal.isWork(t.planStart) ? 0 : 1)));

  model.rows.forEach((r, i) => {
    if (r.level === 1) {
      phase = { id: i, no: phases.length + 1, name: r.name, groups: [], tasks: [] };
      group = null; phases.push(phase);
      return;
    }
    if (!phase) { phase = { id: i, no: 1, name: '(단계 없음)', groups: [], tasks: [] }; phases.push(phase); }
    if (r.level === 2) { group = { id: i, name: r.name, tasks: [] }; phase.groups.push(group); return; }
    if (r.level === 3) group = null;

    const approval = r.criteria.includes('승인');
    const known = approval ? pct.has(r.status) : basic.has(r.status);
    const progress = r.progress ?? (known ? pct.get(r.status) : 0);
    const start = r.autoStart ? follow(lastEnd) : r.start;
    const scheduled = Boolean(start && r.duration);
    const end = scheduled ? r.end ?? cal.workday(start, r.duration - 1) : null;

    let expected = 0, planStart = 0, planEnd = 0, days = 0;
    if (scheduled) {
      if (progress >= 1) expected = r.actual ? cal.workday(start, r.actual - 1) : end;
      else expected = Math.max(end, end < now ? now : 0);
      days = r.duration;
      planStart = r.autoStart ? follow(lastPlanEnd) : start;
      planEnd = cal.workday(planStart, r.duration - 1);
      lastEnd = Math.max(lastEnd, expected);
      lastPlanEnd = Math.max(lastPlanEnd, planEnd);
    }
    let state;
    if (!known) state = '입력 확인';
    else if (!scheduled) state = '일정 없음';
    else if (progress >= 1) state = '완료';
    else if (end < now) state = '지연';
    else if (progress > 0) state = '진행 중';
    else state = start <= now ? '지연' : '예정';

    const task = {
      id: i, row: r.row, name: r.name, output: r.output, criteria: r.criteria, assignee: r.assignee, extra: r.extra ?? {},
      phase: phase.name, phaseId: phase.id, group: group?.name ?? null, groupId: group?.id ?? null,
      input: r.status, state, approval, progress, days, done: days * progress, planStart, planEnd,
      start, end, expected, overdue: state === '지연' && end < now,
      late: state === '지연' ? (end < now ? now - end : now - start) : 0,
    };
    tasks.push(task); phase.tasks.push(task); group?.tasks.push(task);
  });

  const roll = (list) => {
    const on = list.filter((t) => t.days > 0);
    const progress = on.length ? sum(on, (t) => t.done) / sum(on, (t) => t.days) : 0;
    const state = !on.length ? '일정 없음' : progress >= 1 ? '완료' : list.some((t) => t.overdue) ? '지연' : progress > 0 ? '진행 중' : '예정';
    return {
      start: on.length ? toIso(Math.min(...on.map((t) => t.start))) : null,
      end: on.length ? toIso(Math.max(...on.map((t) => t.expected))) : null,
      progress, plan: on.length ? sum(on, (t) => planned(t, now)) / sum(on, (t) => t.days) : 0, state, remaining: list.filter((t) => t.progress < 1).length, total: list.length,
    };
  };

  const totalDays = sum(tasks, (t) => t.days);
  const actual = totalDays ? sum(tasks, (t) => t.done) / totalDays : 0;
  const plan = totalDays ? sum(tasks, (t) => planned(t, now)) / totalDays : 0;
  const count = (s) => tasks.filter((t) => t.state === s).length;
  const counts = Object.fromEntries(['완료', '진행 중', '지연', '예정', '입력 확인', '일정 없음'].map((s) => [s, count(s)]));
  const reasons = [];
  let status;
  const slip = lastEnd ? lastEnd - model.deadline : 0;
  const overdue = tasks.filter((t) => t.overdue).length;
  if (actual >= 1) status = '완료';
  else if (overdue || slip > 0) {
    status = '지연';
    if (overdue) reasons.push(`종료일 경과 ${overdue}건`);
    if (slip > 0) reasons.push(`마감 ${slip}일 초과 예상`);
  } else if (counts['지연'] || actual < plan - 0.1) {
    status = '주의';
    if (counts['지연']) reasons.push(`시작 지연 ${counts['지연']}건`);
    if (actual < plan - 0.1) reasons.push(`계획 대비 -${Math.round((plan - actual) * 100)}%p`);
  } else status = now < model.start ? '시작 전' : '정상';

  // S-커브: 계획은 처음 일정대로, 실적은 작업의 시작일~완료일에 작업량을 고르게 나눠 쌓은 값이다.
  const curve = [];
  const from = Math.min(model.start, ...tasks.filter((t) => t.days).map((t) => Math.min(t.start, t.planStart)));
  const to = Math.max(model.deadline, lastEnd, ...tasks.map((t) => t.planEnd));
  const step = Math.max(1, Math.ceil((to - from) / 70));
  const points = new Set([from, to]);
  for (let d = from; d < to; d += step) points.add(d);
  if (now >= from && now <= to) points.add(now);
  for (const d of [...points].sort((a, b) => a - b)) {
    const planAt = totalDays ? sum(tasks, (t) => planned(t, d)) / totalDays : 0;
    let actualAt = null;
    if (d === now) actualAt = actual;
    else if (d < now && totalDays) actualAt = sum(tasks, (t) => {
      if (!t.done || d < t.start) return 0;
      const last = t.progress >= 1 ? Math.min(t.expected, now) : now;
      const all = cal.between(t.start, last);
      return t.done * (all ? Math.min(1, cal.between(t.start, d) / all) : d >= last ? 1 : 0);
    }) / totalDays;
    curve.push({ date: toIso(d), plan: planAt, actual: actualAt });
  }

  const typed = (t) => { const x = model.rows[t.id]; return { autoStart: x.autoStart, duration: x.duration, actual: x.actual }; };
  const out = (t) => ({ ...t, ...typed(t), plan: t.days ? planned(t, now) / t.days : 0, planStart: toIso(t.planStart), planEnd: toIso(t.planEnd), start: toIso(t.start), end: toIso(t.end), expected: toIso(t.expected) });
  return {
    name: model.name, today: toIso(now), fixedDate: model.baseDate !== null,
    start: toIso(model.start), deadline: toIso(model.deadline), expectedEnd: toIso(lastEnd),
    daysLeft: model.deadline - now, slip, status, reasons, actual, plan, counts,
    awaiting: tasks.filter((t) => t.state !== '완료' && t.input === '승인 요청').length,
    people: [...new Set([...model.people, ...tasks.map((t) => t.assignee).filter(Boolean)])],
    phases: phases.map((p) => ({
      id: p.id, row: model.rows[p.id].level === 1 ? model.rows[p.id].row : null, no: p.no, name: p.name, ...roll(p.tasks),
      groups: p.groups.map((g) => ({ id: g.id, row: model.rows[g.id].row, name: g.name, ...roll(g.tasks) })),
    })),
    statuses: model.statuses.map(([n]) => ({ name: n, basic: basic.has(n) })),
    holidays: model.holidays.map((d) => ({ date: toIso(d), name: model.holidayNames?.[d] || '휴일' })),
    curve, tasks: tasks.map(out), columns: model.columns ?? [], warnings: model.warnings,
  };
}

/** 두 버전에서 사람이 고친 부분만 비교한다. */
export function diff(before, after) {
  const index = (m) => {
    const map = new Map(); let phase = '', group = '';
    for (const r of m.rows) {
      if (r.level === 1) { phase = r.name; group = ''; continue; }
      if (r.level === 2) { group = r.name; continue; }
      if (r.level === 3) group = '';
      const path = [phase, group, r.name].filter(Boolean).join(' > ');
      let key = path;
      for (let n = 2; map.has(key); n++) key = `${path} (${n})`;
      map.set(key, r);
    }
    return map;
  };
  // 줄 수와 단계 구조가 그대로이고 이름만 새것이면 삭제와 추가가 아니라 이름 변경으로 본다.
  const renamed = [];
  if (before.rows.length === after.rows.length && before.rows.every((r, i) => r.level === after.rows[i].level)) {
    const old = new Set(before.rows.map((r) => r.name)), fresh = new Set(after.rows.map((r) => r.name));
    const moved = before.rows.map((r, i) => [r, after.rows[i]]).filter(([x, y]) => x.name !== y.name);
    if (moved.length && moved.every(([x, y]) => !fresh.has(x.name) && !old.has(y.name))) {
      for (const [x, y] of moved) renamed.push({ key: x.name, fields: [{ label: { 1: '단계 이름', 2: '기능 그룹 이름' }[x.level] ?? '작업 이름', from: x.name, to: y.name }] });
      before = { ...before, rows: before.rows.map((r, i) => ({ ...r, name: after.rows[i].name })) };
    }
  }
  const a = index(before), b = index(after);
  const project = [];
  for (const [k, label] of [['name', '프로젝트명'], ['start', '시작일'], ['deadline', '마감일']])
    if (before[k] !== after[k]) project.push({ label, from: k === 'name' ? before[k] : toIso(before[k]), to: k === 'name' ? after[k] : toIso(after[k]) });
  const changed = renamed;
  const compare = (key, o, r, fields = []) => {
    const cmp = (label, x, y, unit = '') => { if (x !== y) fields.push({ label, from: x ? x + unit : '비어 있음', to: y ? y + unit : '비어 있음' }); };
    cmp('상태', o.status, r.status);
    cmp('담당', o.assignee, r.assignee);
    cmp('작업기간', o.duration, r.duration, '일');
    cmp('소요 기간', o.actual, r.actual, '일');
    cmp('시작일', o.autoStart ? '자동' : toIso(o.start), r.autoStart ? '자동' : toIso(r.start));
    cmp('종료일', o.end ? toIso(o.end) : '자동', r.end ? toIso(r.end) : '자동');
    cmp('진행률', o.progress === null ? '자동' : `${Math.round(o.progress * 100)}%`, r.progress === null ? '자동' : `${Math.round(r.progress * 100)}%`);
    cmp('완료 기준', o.criteria, r.criteria);
    cmp('산출물', o.output, r.output);
    for (const c of new Set([...(before.columns ?? []), ...(after.columns ?? [])])) cmp(c, o.extra?.[c], r.extra?.[c]);
    if (fields.length) changed.push({ key, fields });
  };
  for (const [key, r] of b) if (a.has(key)) compare(key, a.get(key), r);
  let added = [...b.keys()].filter((k) => !a.has(k)), removed = [...a.keys()].filter((k) => !b.has(k));
  const columns = {
    added: (after.columns ?? []).filter((c) => !(before.columns ?? []).includes(c)),
    removed: (before.columns ?? []).filter((c) => !(after.columns ?? []).includes(c)),
  };
  // 남아 있는 작업의 순서가 달라졌거나, 작업 없는 단계·그룹만 바뀐 경우
  const common = (x, y) => JSON.stringify([...x.keys()].filter((k) => y.has(k)));
  const shape = (m) => JSON.stringify(m.rows.map((r) => [r.level, r.name]));
  const order = common(a, b) !== common(b, a) || (!added.length && !removed.length && shape(before) !== shape(after));
  // 이름이 같은 작업이 한 곳에서 빠지고 다른 곳에 생겼으면 옮긴 것으로 본다.
  const at = (key) => key.split(' > ').slice(0, -1).join(' > ') || '없음';
  for (const from of [...removed]) {
    const o = a.get(from), to = added.filter((k) => b.get(k).name === o.name);
    if (to.length !== 1 || removed.filter((k) => a.get(k).name === o.name).length !== 1 || at(from) === at(to[0])) continue;
    compare(o.name, o, b.get(to[0]), [{ label: '단계', from: at(from), to: at(to[0]) }]);
    removed = removed.filter((k) => k !== from); added = added.filter((k) => k !== to[0]);
  }
  const settings = JSON.stringify([before.statuses, before.holidays, before.people, before.baseDate]) !== JSON.stringify([after.statuses, after.holidays, after.people, after.baseDate]);
  return { project, changed, added, removed, columns, order, settings, count: project.length + changed.length + added.length + removed.length + columns.added.length + columns.removed.length + (order ? 1 : 0) + (settings ? 1 : 0) };
}
