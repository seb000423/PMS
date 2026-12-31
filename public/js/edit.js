// 웹 편집 창. 바뀐 값만 서버로 보내고, 서버가 그 값을 엑셀 파일에 써 넣는다.
import { h, api, dialog, num, toast, bare, tags } from './common.js';

const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
/** 주말과 설정 시트의 휴일을 빼고 센다. 서버의 계산과 같다. */
function work(p) {
  const off = new Set(p.holidays.map((x) => num(x.date)));
  const on = (d) => { const w = (d + 4) % 7; return w !== 0 && w !== 6 && !off.has(d); };
  return {
    end: (from, days) => { let d = from; for (let left = days - 1; left > 0;) { d++; if (on(d)) left--; } return d; },
    count: (from, to) => { let n = on(from) ? 0 : 1; for (let d = from; d <= to; d++) if (on(d)) n++; return Math.max(1, n); },
  };
}
const label = (text, el) => h('label', {}, text, el);
const input = (value, props = {}) => { const el = h('input', props); el.value = value ?? ''; return el; };
/** 어느 PC에서나 YYYY-MM-DD로 보이는 날짜 칸. 직접 적거나 달력에서 고른다. */
function dateInput(value, props = {}) {
  const el = input(value, { ...props, inputmode: 'numeric', maxlength: 10, placeholder: 'YYYY-MM-DD', pattern: '\\d{4}-\\d{2}-\\d{2}', title: 'YYYY-MM-DD', class: 'ymd' });
  const pick = h('input', { type: 'date', tabindex: -1, 'aria-hidden': 'true', onchange: () => { el.value = pick.value; el.dispatchEvent(new Event('change')); } });
  const open = h('button', { type: 'button', 'aria-label': '달력에서 고르기', onclick: () => { if (el.disabled) return; pick.value = el.value; pick.showPicker?.(); } }, h('svg', { viewBox: '0 0 20 20', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'aria-hidden': 'true' }, h('path', { d: 'M3 5h14v12H3zM3 9h14M7 3v4M13 3v4' })));
  // 20261231처럼 적어도 받는다. 없는 날짜는 저장할 때 알려준다.
  el.addEventListener('change', () => { const m = el.value.trim().match(/^(\d{4})\D?(\d{1,2})\D+(\d{1,2})\D*$|^(\d{4})(\d{2})(\d{2})$/); if (m) el.value = [m[1] ?? m[4], (m[2] ?? m[5]).padStart(2, '0'), (m[3] ?? m[6]).padStart(2, '0')].join('-'); el.setCustomValidity(!el.value || isDate(el.value) ? '' : '날짜를 YYYY-MM-DD로 적어 주세요.'); });
  el.box = h('span', { class: 'date-box' }, el, pick, open);
  return el;
}
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(num(v)) && iso(num(v)) === v;
const options = (list, now) => list.map(([v, text]) => h('option', { value: v, selected: v === now }, text));

async function save(p, edits, onDone, done = '저장했습니다.') {
  const r = await api('PATCH', `/api/projects/${p.id}`, { version: p.version, edits });
  await onDone();
  const end = r.changed && r.before.expectedEnd !== r.after.expectedEnd;
  const undo = async () => { try { await api('POST', `/api/projects/${p.id}/restore`, { version: r.version, undo: true }); await onDone(); toast('되돌렸습니다.'); } catch (e) { toast(e.message); } };
  toast(!r.changed ? '바뀐 내용이 없습니다.' : end ? `${done} 완료 예정일이 ${r.before.expectedEnd ?? '없음'}에서 ${r.after.expectedEnd ?? '없음'}(으)로 바뀌었습니다.` : done, r.changed && '되돌리기', undo);
}
/** 다른 작업의 날짜까지 바뀌면 저장하기 전에 한 번 알린다. 같은 내용으로 다시 누르면 저장한다. */
function guarded(p, onDone) {
  const el = h('p', { class: 'notice', role: 'alert', hidden: true }); let seen = '';
  return { el, async save(edits, ok, done) {
    const now = JSON.stringify([p().id, edits]);
    if (seen !== now) {
      const r = await api('PATCH', `/api/projects/${p().id}`, { version: p().version, edits, preview: true });
      if (r.changed && r.moved) {
        const [a, b] = [r.before.expectedEnd ?? '없음', r.after.expectedEnd ?? '없음'], late = r.after.expectedEnd > r.after.deadline;
        el.replaceChildren(`다른 작업 ${r.moved}건의 날짜가 바뀝니다. `, a === b ? `완료 예정일은 ${a} 그대로입니다.` : `완료 예정일은 ${a}에서 ${b}(으)로 바뀝니다.`, late ? h('span', { class: 'error' }, ` 마감일 ${r.after.deadline}을 넘깁니다.`) : '');
        el.hidden = false; seen = now; ok.textContent = '그대로 저장'; el.scrollIntoView({ block: 'nearest' });
        el.closest('form').addEventListener('input', () => { el.hidden = true; seen = ''; ok.textContent = '저장'; }, { once: true });
        return false;
      }
    }
    return save(p(), edits, onDone, done);
  } };
}
/** 창 안의 폼과 저장 버튼 */
function shellForm(title, build) {
  dialog(title, (box, close) => {
    const err = h('p', { class: 'error', role: 'alert', hidden: true }), ok = h('button', { class: 'btn primary' }, '저장');
    const run = async (fn) => { ok.disabled = true; err.hidden = true; try { if ((await fn()) === false) ok.disabled = false; else close(); } catch (e) { err.textContent = e.message; err.hidden = false; ok.disabled = false; } };
    const { body, submit, left } = build({ run, close, ok });
    box.append(h('h2', {}, title), h('form', { onsubmit: (e) => { e.preventDefault(); run(submit); } }, body, err,
      h('footer', {}, left ?? null, h('button', { class: 'btn', type: 'button', onclick: close }, '취소'), ok)));
  });
}
export function confirm(title, text, action, run) {
  dialog(title, (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const ok = h('button', { class: 'btn danger', onclick: async () => { ok.disabled = true; try { await run(); close(); } catch (e) { err.textContent = e.message; ok.disabled = false; } } }, action);
    box.append(h('h2', {}, title), h('p', {}, text), err, h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'), ok));
  });
}

/** 배지를 눌러 상태만 바로 바꾼다. 휴대폰에서도 쓰기 쉽게 브라우저의 선택 창을 쓴다. */
export function quickStatus({ p, t, onDone }) {
  const list = p.statuses.filter((s) => s.basic || (t.criteria ?? '').includes('승인')).map((s) => s.name);
  const el = h('select', { 'aria-label': `${t.name} 상태 바꾸기`, title: '상태 바꾸기', onclick: (e) => e.stopPropagation(), onchange: async () => {
    el.disabled = true;
    try { await save(p, { tasks: [{ row: t.row, status: el.value }] }, onDone); } catch (e) { toast(e.message); el.disabled = false; el.value = t.input; }
  } }, options([...(list.includes(t.input) ? [] : [[t.input, t.input || '비어 있음']]), ...list.map((s) => [s, s])], t.input));
  return h('span', { class: 'quick' }, tags(t), el);
}

/** 작업 하나의 입력 칸. t가 없으면 새 작업 */
function taskFields(p, t) {
  const cal = work(p), names = [...new Set([...p.people])];
  const f = {
    name: input(t?.name, { required: true, maxlength: 200 }),
    assignee: input(t?.assignee, { maxlength: 40, list: 'people-list', placeholder: '이름을 고르거나 새로 적기', autocomplete: 'off' }),
    status: h('select', {}), duration: input(t ? t.duration : 1, { type: 'number', min: 1, max: 999, required: true }),
    start: dateInput(t?.start), end: dateInput(t?.end),
    actual: input(t?.actual, { type: 'number', min: 1, max: 999 }), criteria: h('textarea', { maxlength: 500, rows: 2 }), output: input(t?.output, { maxlength: 100 }),
  };
  f.criteria.value = t?.criteria ?? '';
  const auto = h('input', { type: 'radio', name: 'mode', checked: !t || t.autoStart }), fixed = h('input', { type: 'radio', name: 'mode', checked: Boolean(t && !t.autoStart) });
  // 고른 상태를 기억해 두어, 완료 기준을 고치는 동안 잠시 고를 수 없게 되어도 다시 돌아온다.
  let wanted = t?.input || p.statuses[0].name;
  const status = () => {
    const now = wanted, ok = p.statuses.filter((s) => s.basic || f.criteria.value.includes('승인'));
    f.status.replaceChildren(...options(ok.map((s) => [s.name, s.name]), now));
    if (!ok.some((s) => s.name === now)) f.status.value = ok[0].name;
  };
  const mode = () => { f.start.disabled = auto.checked; f.start.required = fixed.checked; if (auto.checked) f.start.value = t?.autoStart ? t.start ?? '' : ''; f.end.disabled = !f.start.value; ends(); };
  const ends = () => { f.end.disabled = !f.start.value; f.end.min = f.start.value; f.end.value = isDate(f.start.value) && f.duration.value > 0 ? iso(cal.end(num(f.start.value), Number(f.duration.value))) : ''; };
  f.criteria.addEventListener('input', status); f.status.addEventListener('change', () => { wanted = f.status.value; }); auto.addEventListener('change', mode); fixed.addEventListener('change', mode);
  f.start.addEventListener('change', ends); f.duration.addEventListener('input', ends);
  const note = h('p', { class: 'muted small', role: 'status', hidden: true });
  f.end.addEventListener('change', () => {
    if (!isDate(f.start.value) || !isDate(f.end.value) || f.end.value < f.start.value) return;
    f.duration.value = cal.count(num(f.start.value), num(f.end.value));
    const real = iso(cal.end(num(f.start.value), Number(f.duration.value)));
    note.hidden = real === f.end.value; note.textContent = `주말과 휴일을 빼면 종료일은 ${real}입니다.`;
  });
  f.end.addEventListener('blur', () => ends());
  status(); if (t?.start && t.end) { f.end.min = t.start; f.start.disabled = auto.checked; } else mode();
  const extra = p.columns.map((c) => [c, input(t?.extra[c], { maxlength: 500 })]);
  const first = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), firstAuto = auto.checked;
  return {
    first: f.name,
    body: [
      h('div', { class: 'pair' }, label('담당자', f.assignee), label('상태', f.status)), h('datalist', { id: 'people-list' }, names.map((n) => h('option', { value: n }))),
      label('작업 내용', f.name),
      h('fieldset', {}, h('legend', {}, '일정'), h('div', { class: 'radios' }, h('label', {}, auto, '앞 작업이 끝나면 자동으로 시작'), h('label', {}, fixed, '시작일 직접 지정')),
        h('div', { class: 'triple' }, label('시작일', f.start.box), label('작업기간 (일)', f.duration), label('종료일', f.end.box)), note),
      h('div', { class: 'pair' }, label('실제 걸린 기간 (일)', f.actual), label('산출물', f.output)), label('완료 기준', f.criteria), extra.map(([c, el]) => label(c, el))],
    /** 프로젝트를 바꿔 다시 그릴 때 적던 내용을 옮긴다. */
    keep: () => ({ v: Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), wanted, fixed: fixed.checked, extra: extra.map(([c, el]) => [c, el.value]) }),
    restore(k) {
      for (const n in k.v) if (n !== 'status') f[n].value = k.v[n];
      wanted = k.wanted; status(); fixed.checked = k.fixed; auto.checked = !k.fixed; mode(); if (k.fixed) { f.start.value = k.v.start; ends(); }
      for (const [c, el] of extra) el.value = k.extra.find(([n]) => n === c)?.[1] ?? '';
    },
    /** 바뀐 값만 */
    values() {
      const v = {}, all = !t;
      for (const k of ['name', 'assignee', 'status', 'criteria', 'output']) if (all || f[k].value !== first[k]) v[k] = f[k].value;
      if (all || f.duration.value !== first.duration || (t.end && f.end.value !== first.end && f.start.value === first.start)) v.duration = Number(f.duration.value);
      if (all || f.actual.value !== first.actual) v.actual = f.actual.value ? Number(f.actual.value) : null;
      if (all || auto.checked !== firstAuto || (fixed.checked && f.start.value !== first.start)) v.start = auto.checked ? null : f.start.value;
      const more = Object.fromEntries(extra.filter(([c, el]) => el.value !== (t?.extra[c] ?? '')).map(([c, el]) => [c, el.value]));
      if (Object.keys(more).length) v.extra = more;
      return v;
    },
  };
}

/** 단계와 기능 그룹을 고르는 칸. t가 있으면 지금 자리가 골라져 있다. */
function placeField(p, t) {
  const phases = p.phases.filter((f) => f.row), at = t && phases.findLast((f) => f.row < t.row), group = t?.group && at?.groups.findLast((g) => g.row < t.row);
  const first = at ? `${at.row}${group ? `/${group.row}` : ''}` : t ? '' : undefined;
  // 새 작업은 지금 하고 있는 단계를 먼저 고른다. 앞 단계에 넣으면 뒤 일정이 모두 밀린다.
  const current = phases.find((f) => p.today <= f.end && f.progress < 1) ?? phases.at(-1);
  const list = [...(first === '' ? [['', '단계 없음']] : []), ...phases.flatMap((f) => [[`${f.row}`, f.name], ...f.groups.map((g) => [`${f.row}/${g.row}`, `${f.name} > ${g.name}`]), [`${f.row}/new`, `${f.name} > 새 기능 그룹`]]), ['new', '새 단계 만들기']];
  const where = h('select', {}, options(list, first ?? `${current?.row ?? 'new'}`)), fresh = input('', { maxlength: 100 }), named = h('label', { hidden: true }, h('span', {}, '이름'), fresh);
  where.addEventListener('change', () => { const on = where.value.endsWith('new'); named.hidden = !on; fresh.required = on; named.firstChild.textContent = where.value === 'new' ? '새 단계 이름' : '새 기능 그룹 이름'; if (on) fresh.focus(); });
  return {
    el: h('div', { class: 'stack' }, label('단계', where), named),
    /** 고른 자리의 이름 */
    text: () => (where.value === 'new' ? fresh.value : where.value.endsWith('/new') ? `${where.selectedOptions[0].text.split(' > ')[0]} > ${fresh.value}` : where.selectedOptions[0].text),
    /** 자리가 그대로면 null */
    value() {
      if (where.value === first) return null;
      const [phase, group] = where.value.split('/');
      if (phase === 'new') return { phase: null, newPhase: fresh.value };
      return { phase: Number(phase), ...(group === 'new' ? { newGroup: fresh.value } : group ? { group: Number(group) } : {}) };
    },
  };
}

export function editTask({ p, t, onDone }) {
  shellForm('작업 편집', ({ ok }) => {
    const guard = guarded(() => p, onDone), form = taskFields(p, t), place = placeField(p, t);
    return {
      body: [h('p', { class: 'muted small' }, p.name), place.el, form.body, guard.el],
      submit: () => { const v = form.values(), to = place.value(); if (to) v.to = to; return Object.keys(v).length ? guard.save({ tasks: [{ row: t.row, ...v }] }, ok) : toast('바뀐 내용이 없습니다.'); },
      left: h('button', { class: 'btn danger', type: 'button', onclick: (e) => { e.target.closest('dialog').close(); confirm('작업 삭제', `"${t.name}" 작업을 삭제합니다. 업데이트 이력에서 이전 엑셀은 계속 받을 수 있습니다.`, '삭제', () => save(p, { remove: [t.row] }, onDone)); } }, '삭제'),
    };
  });
}

export function addTask({ p, all, onDone }) {
  shellForm('작업 추가', ({ ok }) => {
    let now = p ?? all[0], form, place;
    const guard = guarded(() => now, onDone);
    const area = h('div', { class: 'stack' });
    const draw = () => {
      const kept = form?.keep(); form = taskFields(now); place = placeField(now); if (kept) form.restore(kept);
      const pick = all && h('select', { onchange: (e) => { now = all.find((x) => String(x.id) === e.target.value); draw(); } }, options(all.map((x) => [String(x.id), x.name]), String(now.id)));
      area.replaceChildren(...[pick ? label('프로젝트', pick) : h('p', { class: 'muted small' }, now.name), place.el, ...form.body.flat()].filter(Boolean));
    };
    draw();
    return { body: [area, guard.el], submit: () => {
      return guard.save({ add: [{ ...form.values(), ...place.value() }] }, ok, `${now.name} > ${place.text()}에 추가했습니다.`);
    } };
  });
}

/** 프로젝트 이름과 날짜, 단계와 기능 그룹의 이름을 고친다. */
export function editProject({ p, onDone, onRemove }) {
  shellForm('프로젝트 편집', () => {
    const name = input(bare(p.name), { required: true, maxlength: 100 }), start = dateInput(p.start, { required: true }), deadline = dateInput(p.deadline, { required: true });
    const parts = p.phases.filter((f) => f.row).flatMap((f) => [{ ...f, top: true }, ...f.groups.map((g) => ({ ...g, of: f.row }))]).map((x) => ({ ...x, el: input(x.name, { required: true, maxlength: 100, 'aria-label': `${x.top ? '단계' : '기능 그룹'} 이름` }) }));
    const lines = parts.map((x) => h('div', { class: x.top ? '' : 'in' }, x.el, h('span', { class: 'muted small count' }, `${x.total}건`)));
    const dirty = () => name.value !== bare(p.name) || start.value !== p.start || deadline.value !== p.deadline || parts.some((x) => x.el.value !== x.name);
    const hint = h('p', { class: 'error', role: 'alert', hidden: true });
    return {
      left: h('button', { class: 'quiet', type: 'button', onclick: (e) => { if (dirty()) { hint.textContent = '바꾼 내용을 먼저 저장해 주세요.'; hint.hidden = false; return; } e.target.closest('dialog').close(); removeParts({ p, onDone, onRemove }); } }, onRemove ? '단계 · 프로젝트 삭제' : '단계 삭제'),
      body: [label('프로젝트명', name), h('div', { class: 'pair' }, label('시작일', start.box), label('마감일', deadline.box)),
        h('fieldset', {}, h('legend', {}, '단계와 기능 그룹'), h('div', { class: 'parts' }, lines)), hint],
      submit: () => {
        const project = {}, edits = {};
        if (name.value !== bare(p.name)) project.name = name.value;
        if (start.value !== p.start) project.start = start.value;
        if (deadline.value !== p.deadline) project.deadline = deadline.value;
        if (Object.keys(project).length) edits.project = project;
        const names = parts.filter((x) => x.el.value !== x.name).map((x) => ({ row: x.row, name: x.el.value }));
        if (names.length) edits.names = names;
        return Object.keys(edits).length ? save(p, edits, onDone) : toast('바뀐 내용이 없습니다.');
      },
    };
  });
}

/** 단계와 기능 그룹, 프로젝트를 지우는 창. 편집 창과 나눠 두어 고치다가 지우는 일이 없게 한다. */
function removeParts({ p, onDone, onRemove }) {
  dialog('삭제', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert', hidden: true }), sum = h('p', { class: 'muted', role: 'status' }), ok = h('button', { class: 'btn danger', disabled: true }, '삭제');
    const rows = p.phases.filter((f) => f.row).flatMap((f) => [{ x: f }, ...f.groups.map((g) => ({ x: g, of: f.row }))]).map((r) => ({ ...r, el: h('input', { type: 'checkbox' }) }));
    const show = () => {
      for (const r of rows) if (r.of) { const up = rows.find((y) => y.x.row === r.of).el.checked; r.el.disabled = up; if (up) r.el.checked = true; }
      const on = rows.filter((r) => r.el.checked), n = on.filter((r) => !(r.of && r.el.disabled)).reduce((a, r) => a + r.x.total, 0);
      ok.disabled = !on.length; sum.textContent = on.length ? `작업 ${n}건이 함께 삭제됩니다.` : '삭제할 단계나 기능 그룹을 고르세요.';
    };
    rows.forEach((r) => r.el.addEventListener('change', () => { if (!r.of && !r.el.checked) rows.filter((y) => y.of === r.x.row).forEach((y) => { y.el.checked = false; }); show(); }));
    ok.addEventListener('click', async () => { ok.disabled = true; err.hidden = true; try { await save(p, { remove: rows.filter((r) => r.el.checked).map((r) => r.x.row) }, onDone); close(); } catch (e) { err.textContent = e.message; err.hidden = false; ok.disabled = false; } });
    show();
    box.append(h('h2', {}, '단계 삭제'), h('div', { class: 'picks' }, rows.map((r) => h('label', { class: r.of ? 'in' : '' }, r.el, h('span', {}, r.x.name), h('span', { class: 'muted small' }, `${r.x.total}건`)))), sum, err,
      h('footer', {}, onRemove && h('button', { class: 'quiet', onclick: () => { close(); onRemove(); } }, '프로젝트 전체 삭제'), h('button', { class: 'btn', onclick: close }, '취소'), ok));
  });
}
