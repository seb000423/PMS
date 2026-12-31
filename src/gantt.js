// 간트차트 양식에서 사람이 입력한 값만 뽑아 낸다.
// 열은 제목으로 찾으므로 열을 추가하거나 숨겨도 읽을 수 있다.
import { readWorkbook, XlsxError } from './xlsx.js';
import { parseDate, toIso } from './dates.js';

const DEFAULT_STATUSES = [['예정', 0], ['진행 중', 0.5], ['완료', 1], ['승인 요청', 0.8], ['반려', 0.5]];
const KNOWN = ['항목', '작업 내용', '산출물', '완료 기준', '담당', '상태', '시작일', '종료일', '작업기간', '진행률', '소요 기간', '구분'];
const squash = (s) => s.replace(/\s+/g, '');
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

export const parseGantt = (buffer) => readGantt(buffer).model;

/** model은 계산에 쓰는 값, layout은 그 값이 엑셀 어디에 있는지(edit.js가 쓴다) */
export function readGantt(buffer, { blank = false } = {}) {
  const wb = readWorkbook(buffer);
  const g = wb.sheet('간트차트');
  if (!g) throw new XlsxError('"간트차트" 시트가 없습니다. 공통 양식으로 만든 파일을 올려 주세요.');

  const head = g.find('작업 내용', 40);
  if (!head) throw new XlsxError('간트차트에서 "작업 내용" 제목 줄을 찾지 못했습니다. 제목 줄을 지우거나 바꾸지 않았는지 확인하세요.');
  const cols = {};
  const known = new Map(KNOWN.map((n) => [squash(n), n]));
  const extras = []; // 사용자가 추가한 열
  let dates = Infinity; // 날짜 칸이 시작되는 열
  for (const [col, c] of [...g.rows.get(head.row)].sort((a, b) => a[0] - b[0])) {
    if (typeof c.value !== 'string') { dates = Math.min(dates, col); continue; }
    const label = c.value.trim().replace(/\s+/g, ' '), name = known.get(squash(label));
    if (name && !cols[name]) cols[name] = col;
    else if (label && !c.formula && col < dates) {
      let unique = label;
      for (let n = 2; extras.some((x) => x.label === unique) || known.has(squash(unique)); n++) unique = `${label} (${n})`;
      extras.push({ col, label: unique });
    }
  }
  const need = KNOWN.filter((n) => n !== '산출물');
  const missing = need.filter((n) => !cols[n]);
  if (missing.length) throw new XlsxError(`간트차트에서 다음 열을 찾지 못했습니다: ${missing.join(', ')}. 필요 없는 열은 삭제하지 말고 숨겨 주세요.`);

  const beside = (label) => {
    const at = g.find(label, head.row - 1);
    // 제목 칸이 병합되어 있을 수 있어 오른쪽으로 처음 나오는 값을 쓴다.
    for (let i = 1; at && i <= 3; i++) {
      const c = g.cell(at.row, at.col + i);
      if (c.value !== null || c.formula) return { ...c, row: at.row, col: at.col + i };
    }
    return { value: null, formula: false };
  };
  const top = { name: beside('프로젝트명'), start: beside('시작일'), deadline: beside('프로젝트 마감일') };
  const name = str(top.name.value), start = parseDate(top.start.value), deadline = parseDate(top.deadline.value);
  if (!blank && (!name || name === '[프로젝트명]')) throw new XlsxError('프로젝트명이 비어 있습니다. 간트차트 위쪽 노란 칸에 프로젝트명을 적어 주세요.');
  if (!start) throw new XlsxError('프로젝트 시작일이 비어 있거나 날짜가 아닙니다. 간트차트 위쪽 노란 칸을 확인하세요.');
  if (!deadline) throw new XlsxError('프로젝트 마감일이 비어 있거나 날짜가 아닙니다. 간트차트 위쪽 노란 칸을 확인하세요.');
  const base = beside('기준일');

  const warnings = [];
  const rows = [];
  const show = (c) => {
    if (typeof c.value !== 'number') return str(c.value);
    if (c.format === 'date' && c.value >= 1) return toIso(Math.floor(c.value));
    return c.format === 'percent' ? `${+(c.value * 100).toFixed(2)}%` : String(+c.value.toFixed(10));
  };
  const typed = (c) => !c.formula && str(c.value) !== '';
  let below = false; // "▲ 새 작업은 이 줄보다 위에" 줄을 지났는지
  for (let r = head.row + 1; r <= g.lastRow; r++) {
    const at = (n) => g.cell(r, cols[n]);
    if (squash(str(at('항목').value)) === '상태별항목') break;
    if (str(at('항목').value).startsWith('▲')) { below = true; continue; }
    let level = Number(at('구분').value);
    const guessed = ![1, 2, 3, 4].includes(level);
    if (guessed) {
      // 행을 복사하지 않고 빈 줄에 직접 쓴 행은 숨은 "구분" 값이 없어 위치와 적은 내용으로 정한다.
      const phaseText = typed(at('항목')), taskText = typed(at('작업 내용'));
      const filled = ['작업기간', '상태', '시작일', '종료일'].some((n) => typed(at(n)));
      if (!phaseText && !taskText) {
        if (filled && !below) warnings.push(`${r}행은 작업 내용이 비어 있어 계산에서 빠졌습니다.`);
        continue;
      }
      const label = str(at(taskText ? '작업 내용' : '항목').value);
      if (taskText ? !filled : below) { warnings.push(`${r}행 "${label}"은 작업기간이 없어 작업으로 보지 않고 뺐습니다.`); continue; }
      level = !taskText ? 1 : [2, 4].includes(rows.at(-1)?.level) ? 4 : 3;
      const group = level === 4 && rows.findLast((x) => x.level === 2)?.name;
      warnings.push(`${r}행 "${label}"은 빈 줄에 직접 쓴 행이라 웹이 ${level === 1 ? '새 단계로' : group ? `"${group}"의 작업으로` : '작업으로'} 보고 계산했습니다. 엑셀의 자동 계산에는 빠져 있으니, 비슷한 행을 복사해 넣으면 엑셀과 웹이 같아집니다.`);
    }
    const title = level < 3 ? str(at('항목').value) + str(at('작업 내용').value) : str(at('작업 내용').value);
    if (level < 3) { rows.push({ row: r, level, name: title || '(이름 없음)' }); continue; }
    const s = at('시작일'), e = at('종료일'), p = at('진행률');
    const num = (n) => { const v = at(n).value; return typeof v === 'number' && v > 0 ? v : null; };
    const autoStart = s.formula || (guessed && !typed(s));
    const extra = {};
    for (const x of extras) { const v = show(g.cell(r, x.col)); if (v) extra[x.label] = v; }
    const task = {
      row: r, level, name: title || '(이름 없음)',
      output: cols['산출물'] ? str(at('산출물').value).replace(/^없음$/, '') : '',
      criteria: str(at('완료 기준').value),
      assignee: str(at('담당').value).replace(/^없음$/, ''),
      status: str(at('상태').value) || (guessed ? null : ''),
      duration: num('작업기간'), actual: num('소요 기간'),
      autoStart, start: autoStart ? null : parseDate(s.value),
      end: e.formula ? null : parseDate(e.value),
      progress: !p.formula && typeof p.value === 'number' ? Math.min(1, Math.max(0, p.value)) : null,
      extra,
    };
    if (!task.duration) warnings.push(`${r}행 "${task.name}"의 작업기간이 비어 있어 일정에 넣지 못했습니다.`);
    else if (!task.autoStart && !task.start) warnings.push(`${r}행 "${task.name}"의 시작일이 날짜가 아니어서 일정에 넣지 못했습니다.`);
    if (task.start && task.end && task.end < task.start) warnings.push(`${r}행 "${task.name}"의 종료일이 시작일보다 빠릅니다.`);
    rows.push(task);
  }
  if (deadline < start) warnings.push('마감일이 시작일보다 빠릅니다.');
  // 제목 없이 추가한 열은 무엇인지 알 수 없어 알려만 준다.
  for (let col = 1; col < dates; col++) {
    if (g.rows.get(head.row).has(col)) continue;
    const row = rows.find((t) => typed(g.cell(t.row, col)));
    if (row) warnings.push(`${row.row}행 "${str(g.cell(row.row, col).value)}"이 있는 열에 제목이 없어 웹에 보여주지 못합니다. ${head.row}행에 열 제목을 적어 주세요.`);
  }
  if (!rows.some((t) => t.level >= 3)) throw new XlsxError('간트차트에 작업이 하나도 없습니다.');

  // 설정 시트
  const cfg = wb.sheet('설정');
  let statuses = DEFAULT_STATUSES;
  let holidays = [], holidayNames = {};
  let people = [], peopleAt = null;
  if (cfg) {
    const list = (label, limit) => {
      const at = cfg.find(label);
      return at ? Array.from({ length: limit }, (_, i) => [cfg.cell(at.row + 1 + i, at.col).value, cfg.cell(at.row + 1 + i, at.col + 1).value]) : [];
    };
    const all = list('상태', 30), blank = all.findIndex(([n]) => !str(n));
    const st = all.slice(0, blank < 0 ? 30 : blank).map(([n, v]) => [str(n), typeof v === 'number' ? v : 0]);
    if (st.length >= 3) statuses = st;
    const off = list('휴일 날짜', Math.max(56, cfg.lastRow)).map(([d, n]) => [parseDate(d), str(n)]).filter(([d]) => d);
    holidays = off.map(([d]) => d); holidayNames = Object.fromEntries(off);
    peopleAt = cfg.find('담당자 목록');
    people = list('담당자 목록', Math.max(40, cfg.lastRow)).map(([n]) => str(n)).filter((n) => n && n !== '전체' && n !== '없음');
  } else warnings.push('"설정" 시트가 없어 휴일을 빼지 못했고 상태별 진행률은 기본값을 썼습니다.');

  for (const t of rows) if (t.status === null) t.status = statuses[0][0];

  const model = {
    name, start, deadline,
    baseDate: base.formula ? null : parseDate(base.value),
    statuses, holidays, holidayNames, people, rows, warnings, columns: extras.map((x) => x.label),
  };
  return { model, layout: { sheet: wb.path('간트차트'), settings: wb.path('설정'), head: head.row, cols, extras, top, peopleAt } };
}
