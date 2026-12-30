// 간트차트 양식에서 사람이 입력한 값만 뽑아 낸다.
// 열은 제목으로 찾으므로 열을 추가하거나 숨겨도 읽을 수 있다.
import { readWorkbook, XlsxError } from './xlsx.js';
import { parseDate } from './dates.js';

const DEFAULT_STATUSES = [['예정', 0], ['진행 중', 0.5], ['완료', 1], ['승인 요청', 0.8], ['반려', 0.5]];
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

export function parseGantt(buffer) {
  const wb = readWorkbook(buffer);
  const g = wb.sheet('간트차트');
  if (!g) throw new XlsxError('"간트차트" 시트가 없습니다. 공통 양식으로 만든 파일을 올려 주세요.');

  const head = g.find('작업 내용', 40);
  if (!head) throw new XlsxError('간트차트에서 "작업 내용" 제목 줄을 찾지 못했습니다. 제목 줄을 지우거나 바꾸지 않았는지 확인하세요.');
  const cols = {};
  for (const [col, c] of g.rows.get(head.row)) if (typeof c.value === 'string') cols[c.value.trim()] ??= col;
  const need = ['항목', '작업 내용', '완료 기준', '담당', '상태', '시작일', '종료일', '작업기간', '진행률', '소요 기간', '구분'];
  const missing = need.filter((n) => !cols[n]);
  if (missing.length) throw new XlsxError(`간트차트에서 다음 열을 찾지 못했습니다: ${missing.join(', ')}. 필요 없는 열은 삭제하지 말고 숨겨 주세요.`);

  const beside = (label) => {
    const at = g.find(label, head.row - 1);
    // 제목 칸이 병합되어 있을 수 있어 오른쪽으로 처음 나오는 값을 쓴다.
    for (let i = 1; at && i <= 3; i++) {
      const c = g.cell(at.row, at.col + i);
      if (c.value !== null || c.formula) return c;
    }
    return { value: null, formula: false };
  };
  const name = str(beside('프로젝트명').value);
  const start = parseDate(beside('시작일').value);
  const deadline = parseDate(beside('프로젝트 마감일').value);
  if (!name || name === '[프로젝트명]') throw new XlsxError('프로젝트명이 비어 있습니다. 간트차트 위쪽 노란 칸에 프로젝트명을 적어 주세요.');
  if (!start) throw new XlsxError('프로젝트 시작일이 비어 있거나 날짜가 아닙니다. 간트차트 위쪽 노란 칸을 확인하세요.');
  if (!deadline) throw new XlsxError('프로젝트 마감일이 비어 있거나 날짜가 아닙니다. 간트차트 위쪽 노란 칸을 확인하세요.');
  const base = beside('기준일');

  const warnings = [];
  const rows = [];
  for (let r = head.row + 1; r <= g.lastRow; r++) {
    const at = (n) => g.cell(r, cols[n]);
    if (str(at('항목').value).startsWith('▲') || str(at('항목').value) === '상태별 항목') break;
    const level = Number(at('구분').value);
    const title = level === 1 || level === 2 ? str(at('항목').value) + str(at('작업 내용').value) : str(at('작업 내용').value);
    if (![1, 2, 3, 4].includes(level)) {
      if (title) warnings.push(`${r}행 "${title}"은 계산에서 빠졌습니다. 빈 줄에 직접 쓰지 말고 비슷한 작업의 행을 복사해 넣어 주세요.`);
      continue;
    }
    if (level < 3) { rows.push({ row: r, level, name: title || '(이름 없음)' }); continue; }
    const s = at('시작일'), e = at('종료일'), p = at('진행률');
    const num = (n) => { const v = at(n).value; return typeof v === 'number' && v > 0 ? v : null; };
    const task = {
      row: r, level, name: title || '(이름 없음)',
      output: cols['산출물'] ? str(at('산출물').value).replace(/^없음$/, '') : '',
      criteria: str(at('완료 기준').value),
      assignee: str(at('담당').value).replace(/^없음$/, ''),
      status: str(at('상태').value),
      duration: num('작업기간'), actual: num('소요 기간'),
      autoStart: s.formula, start: s.formula ? null : parseDate(s.value),
      end: e.formula ? null : parseDate(e.value),
      progress: !p.formula && typeof p.value === 'number' ? Math.min(1, Math.max(0, p.value)) : null,
    };
    if (!task.duration) warnings.push(`${r}행 "${task.name}"의 작업기간이 비어 있어 일정에 넣지 못했습니다.`);
    else if (!task.autoStart && !task.start) warnings.push(`${r}행 "${task.name}"의 시작일이 날짜가 아니어서 일정에 넣지 못했습니다.`);
    rows.push(task);
  }
  if (!rows.some((t) => t.level >= 3)) throw new XlsxError('간트차트에 작업이 하나도 없습니다.');

  // 설정 시트
  const cfg = wb.sheet('설정');
  let statuses = DEFAULT_STATUSES;
  let holidays = [];
  let people = [];
  if (cfg) {
    const list = (label, limit) => {
      const at = cfg.find(label);
      return at ? Array.from({ length: limit }, (_, i) => [cfg.cell(at.row + 1 + i, at.col).value, cfg.cell(at.row + 1 + i, at.col + 1).value]) : [];
    };
    const st = list('상태', 5).filter(([n]) => str(n)).map(([n, v]) => [str(n), typeof v === 'number' ? v : 0]);
    if (st.length >= 3) statuses = st;
    holidays = list('휴일 날짜', Math.max(56, cfg.lastRow)).map(([d]) => parseDate(d)).filter(Boolean);
    people = list('담당자 목록', 40).map(([n]) => str(n)).filter((n) => n && n !== '전체' && n !== '없음');
  } else warnings.push('"설정" 시트가 없어 휴일을 빼지 못했고 상태별 진행률은 기본값을 썼습니다.');

  return {
    name, start, deadline,
    baseDate: base.formula ? null : parseDate(base.value),
    statuses, holidays, people, rows, warnings,
  };
}
