// 웹에서 고친 내용을 올려 둔 엑셀 파일에 그대로 써 넣는다. 수식과 서식은 건드리지 않는다.
// 행을 넣고 뺄 때는 엑셀이 하는 것처럼 수식, 병합, 조건부 서식, 차트가 가리키는 행을 함께 옮긴다.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { attrs, decode, XlsxError } from './xlsx.js';
import { readGantt } from './gantt.js';
import { parseDate } from './dates.js';

const SHEET = '간트차트', CALC = '작업을 추가하거나 자동 계산으로 되돌릴 때 참고할 행을 찾지 못했습니다. 엑셀에서 고쳐 올려 주세요.';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letters = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/* ---------- 수식 속 행 번호 ---------- */
// 문자열 | 시트!A1:B2 | 5:9 | 숫자 | 이름. 앞에서부터 읽어 함수 이름이나 문자열 안의 글자를 셀로 잘못 보지 않는다.
const TOKEN = /"(?:[^"]|"")*"|((?:'(?:[^']|'')+'|[\p{L}\d_.]+)!)?(?:(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?|(\$?)(\d+):(\$?)(\d+))(?![\p{L}\d_.(])|\d[\d.]*(?:E[+-]?\d+)?|[\p{L}_][\p{L}\d_.]*/gu;
function rewrite(f, here, single, range) {
  return f.replace(TOKEN, (m, sheet, a1, c1, r1, n1, a2, c2, r2, n2, x1, y1, x2, y2) => {
    if (!n1 && !y1) return m;
    const local = sheet ? sheet.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") === SHEET : here;
    if (n1 && !n2) { const n = single(+n1, r1 === '$', local); return n === null ? '#REF!' : `${sheet ?? ''}${a1}${c1}${r1}${n}`; }
    const [p, q, d1, d2] = n1 ? [+n1, +n2, r1, r2] : [+y1, +y2, x1, x2];
    const to = range(p, q, d1 === '$', d2 === '$', local);
    if (!to) return '#REF!';
    return n1 ? `${sheet ?? ''}${a1}${c1}${r1}${to[0]}:${a2}${c2}${r2}${to[1]}` : `${sheet ?? ''}${x1}${to[0]}:${x2}${to[1]}`;
  });
}
/** 복사한 수식: $가 없는 행만 옮긴다. */
const translate = (f, by) => rewrite(f, true, (n, fixed) => (fixed ? n : n + by), (a, b, fa, fb) => [fa ? a : a + by, fb ? b : b + by]);

const inserted = (at) => ({ one: (n) => (n >= at ? n + 1 : n), range: (a, b) => [a >= at ? a + 1 : a, b >= at ? b + 1 : b] });
const removed = (at) => ({
  // $B$14처럼 표의 시작을 고정해 가리키는 칸은 첫 행이 지워지면 새 첫 행을 가리킨다.
  fixed: (n, first) => (n === at && n === first ? n : undefined),
  one: (n) => (n === at ? null : n > at ? n - 1 : n),
  range: (a, b) => { if (a === at && b === at) return null; return [a > at ? a - 1 : a, b >= at ? b - 1 : b]; },
});
let firstData = 0; // 편집은 한 번에 끝까지 동기로 실행된다
const shift = (f, map, here) => rewrite(f, here, (n, fixed, local) => (local ? (fixed ? map.fixed?.(n, firstData) : undefined) ?? map.one(n) : n), (a, b, _, __, local) => (local ? map.range(a, b) : [a, b]));

/* ---------- 시트 XML ---------- */
class SheetXml {
  constructor(xml) {
    const from = xml.indexOf('<sheetData>') + 11, to = xml.indexOf('</sheetData>');
    if (from < 11 || to < 0) throw new XlsxError('간트차트 시트의 구조를 읽지 못했습니다.');
    this.pre = xml.slice(0, from); this.post = xml.slice(to);
    this.rows = [...xml.slice(from, to).matchAll(/<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map((m) => ({
      n: Number(attrs(m[1]).r), attr: m[1].replace(/\s?\br="\d+"/, ''),
      cells: [...(m[2] ?? '').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const ref = /\br="([A-Z]+)\d+"/.exec(c[1])[1];
        return { col: ref, attr: c[1].replace(/\s?\br="[A-Z]+\d+"/, ''), body: c[2] ?? '' };
      }),
    }));
    for (const row of this.rows) row.orig = row.n;
    this.unshare();
  }
  /** 여러 행이 나눠 쓰는 수식은 행을 넣고 빼면 깨지므로 칸마다 풀어 쓴다. 한 행 안에서만 쓰는 것은 그대로 둔다. */
  unshare() {
    const seen = new Map(), use = new Map();
    this.nextShared = 0;
    this.each((row, c) => {
      const f = /<f\s([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(c.body), a = f && attrs(f[1]);
      if (a?.t !== 'shared') return;
      this.nextShared = Math.max(this.nextShared, Number(a.si) + 1);
      if (f[2]) seen.set(a.si, { row: row.n, col: c.col, f: decode(f[2]) });
      if (!use.has(a.si)) use.set(a.si, []);
      use.get(a.si).push([row, c, a]);
    });
    for (const [si, list] of use) {
      if (list.every(([row]) => row.n === list[0][0].n)) continue;
      const m = seen.get(si);
      // 열 방향으로도 나눠 쓰면 열까지 옮겨야 한다.
      for (const [row, c, a] of list) {
        const by = num(c.col) - num(m.col);
        let text = translate(m.f, row.n - m.row);
        if (by) text = moveCols(text, by);
        c.body = c.body.replace(/<f\s[^>]*?(?:\/>|>[\s\S]*?<\/f>)/, `<f${a.ca ? ' ca="1"' : ''}>${esc(text)}</f>`);
      }
    }
  }
  each(fn) { for (const row of this.rows) for (const c of row.cells) fn(row, c); }
  find(orig) { const row = this.rows.find((r) => r.orig === orig); if (!row) throw new XlsxError('고치려는 작업을 엑셀에서 찾지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.'); return row; }
  cell(row, col) {
    const name = letters(col); let c = row.cells.find((x) => x.col === name);
    if (!c) { c = { col: name, attr: '', body: '' }; const i = row.cells.findIndex((x) => num(x.col) > col); row.cells.splice(i < 0 ? row.cells.length : i, 0, c); }
    return c;
  }
  set(row, col, v) {
    const c = this.cell(row, col);
    c.attr = c.attr.replace(/\s?\b(?:t|cm|vm)="[^"]*"/g, '');
    if (v === null || v === '') c.body = '';
    else if (typeof v === 'number') c.body = `<v>${v}</v>`;
    else { c.attr += ' t="inlineStr"'; c.body = `<is><t xml:space="preserve">${esc(v)}</t></is>`; }
  }
  formula(row, col) { const c = row.cells.find((x) => x.col === letters(col)); const f = c && /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(c.body); return f ? decode(f[1]) : null; }
  setFormula(row, col, f) { const c = this.cell(row, col); c.attr = c.attr.replace(/\s?\b(?:t|cm|vm)="[^"]*"/g, ''); c.body = `<f>${esc(f)}</f>`; }
  move(map) {
    this.each((_, c) => { c.body = c.body.replace(/(<f(?:\s[^>]*)?>)([\s\S]*?)(<\/f>)/, (m, a, f, z) => (a.endsWith('/>') ? m : moveRef(a, map) + esc(shift(decode(f), map, true)) + z)); });
    this.pre = this.pre.replace(/(<dimension ref=")([^"]*)/, (_, a, ref) => a + (area(ref, map) ?? 'A1'));
    this.post = this.post
      .replace(/<mergeCell ref="([^"]*)"\/>/g, (_, ref) => { const to = area(ref, map); return to && to.includes(':') ? `<mergeCell ref="${to}"/>` : ''; })
      .replace(/<(autoFilter|hyperlink)(\s[^>]*?)\bref="([^"]*)"/g, (m, t, a, ref) => `<${t}${a}ref="${area(ref, map) ?? ref}"`)
      .replace(/(<brk\s[^>]*?\bid=")(\d+)/g, (_, a, n) => a + (map.one(+n) ?? n))
      .replace(RULES, (block) => moveRule(block, map));
    this.count();
  }
  count() {
    this.post = this.post.replace(/<mergeCells[^>]*>([\s\S]*?)<\/mergeCells>/, (_, x) => { const n = x.split('<mergeCell ').length - 1; return n ? `<mergeCells count="${n}">${x}</mergeCells>` : ''; })
      .replace(/<(x14:)?dataValidations([^>]*)>([\s\S]*?)<\/(?:x14:)?dataValidations>/g, (_, p = '', a, x) => { const n = x.split(`<${p}dataValidation `).length - 1; return n ? `<${p}dataValidations${a.replace(/\bcount="\d+"/, `count="${n}"`)}>${x}</${p}dataValidations>` : ''; });
  }
  /** source 행을 복사해 after 행 바로 아래에 넣는다. */
  copy(source, after) {
    const at = after.n + 1, map = inserted(at);
    this.move(map);
    for (const row of this.rows) if (row.n >= at) row.n++;
    const by = at - source.n, sis = new Map();
    const row = { n: at, orig: null, attr: source.attr, cells: source.cells.map((c) => ({ ...c, body: c.body.replace(/<f(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/f>)/, (m, a = '', f) => {
      const attr = a.replace(/\bsi="(\d+)"/, (_, si) => { if (!sis.has(si)) sis.set(si, this.nextShared++); return `si="${sis.get(si)}"`; }).replace(/\bref="([^"]*)"/, (_, ref) => `ref="${translate(ref, by)}"`);
      return f === undefined ? `<f${attr}/>` : `<f${attr}>${esc(translate(decode(f), by))}</f>`;
    }) })) };
    this.rows.splice(this.rows.indexOf(after) + 1, 0, row);
    const merges = [...this.post.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].filter((m) => +m[2] === source.n && +m[4] === source.n).map((m) => `<mergeCell ref="${m[1]}${at}:${m[3]}${at}"/>`).join('');
    if (merges) this.post = this.post.replace('</mergeCells>', `${merges}</mergeCells>`);
    this.post = this.post.replace(RULES, (block) => coverRule(block, source.n, at));
    this.count();
    return row;
  }
  remove(row) {
    this.rows.splice(this.rows.indexOf(row), 1);
    this.move(removed(row.n));
    for (const x of this.rows) if (x.n > row.n) x.n--;
  }
  toString() {
    const body = this.rows.map((r) => `<row r="${r.n}"${r.attr ? ` ${r.attr.trim()}` : ''}${r.cells.length ? `>${r.cells.map((c) => `<c r="${c.col}${r.n}"${c.attr ? ` ${c.attr.trim()}` : ''}${c.body ? `>${c.body}</c>` : '/>'}`).join('')}</row>` : '/>'}`).join('');
    return this.pre + body + this.post;
  }
}
const num = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const moveCols = (f, by) => f.replace(TOKEN, (m, sheet, a1, c1, r1, n1, a2, c2, r2, n2) => (!n1 ? m : `${sheet ?? ''}${a1}${a1 ? c1 : letters(num(c1) + by)}${r1}${n1}${n2 ? `:${a2}${a2 ? c2 : letters(num(c2) + by)}${r2}${n2}` : ''}`));
const moveRef = (tag, map) => tag.replace(/\bref="([^"]*)"/, (_, ref) => `ref="${area(ref, map) ?? ref}"`);
function area(ref, map) {
  const m = /^(\$?[A-Z]+\$?)(\d+)(?::(\$?[A-Z]+\$?)(\d+))?$/.exec(ref);
  if (!m) return ref;
  const to = map.range(+m[2], +(m[4] ?? m[2]));
  return to && (m[3] ? `${m[1]}${to[0]}:${m[3]}${to[1]}` : `${m[1]}${to[0]}`);
}

/* 조건부 서식과 입력 규칙 */
const RULES = /<(conditionalFormatting|x14:conditionalFormatting|dataValidation|x14:dataValidation)\s[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g;
const SQREF = /(\bsqref="|<xm:sqref>)([^"<]*)/;
const firstRow = (ref) => Math.min(...ref.split(' ').map((x) => Number(/\d+/.exec(x)?.[0] ?? 1)));
function moveRule(block, map) {
  const old = SQREF.exec(block)?.[2]; if (!old) return block;
  const to = old.split(' ').map((x) => area(x, map)).filter(Boolean).join(' ');
  if (!to) return '';
  // 규칙의 수식은 범위의 첫 칸을 기준으로 적혀 있어, 첫 행이 지워지면 다음 행 기준으로 바꾼다.
  const first = firstRow(old), gone = map.one(first) === null, by = gone ? firstRow(to) + 1 - first : 0;
  return block.replace(SQREF, (_, a) => a + to).replace(/(<(?:formula[12]?|xm:f)>)([\s\S]*?)(<\/)/g, (_, a, f, z) => a + esc(shift(gone ? translate(decode(f), by) : decode(f), map, true)) + z);
}
function coverRule(block, source, row) {
  return block.replace(SQREF, (_, a, list) => {
    const parts = list.split(' ').map((x) => { const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(x); return m ? { a: m[1], b: m[3] ?? m[1], from: +m[2], to: +(m[4] ?? m[2]) } : { x }; });
    for (const p of [...parts]) {
      if (p.x || p.from > source || p.to < source) continue;
      if (parts.some((q) => !q.x && q.from <= row && q.to >= row && num(q.a) <= num(p.a) && num(q.b) >= num(p.b))) continue;
      if (p.to === row - 1) p.to = row; else parts.push({ a: p.a, b: p.b, from: row, to: row });
    }
    return a + parts.map((p) => p.x ?? (p.a === p.b && p.from === p.to ? `${p.a}${p.from}` : `${p.a}${p.from}:${p.b}${p.to}`)).join(' ');
  });
}

/* ---------- 편집 ---------- */
const clean = (v, max, label) => {
  const s = String(v ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').trim();
  if (s.length > max) throw new XlsxError(`${label}은(는) ${max}자 안으로 적어 주세요.`);
  return s;
};
const need = (s, label) => { if (!s) throw new XlsxError(`${label}을(를) 적어 주세요.`); return s; };
const days = (v, label) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 999) throw new XlsxError(`${label}은 1부터 999까지의 숫자로 적어 주세요.`); return n; };
const date = (v, label) => { const n = /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? parseDate(v) : null; if (!n || n < 36526 || n > 73050) throw new XlsxError(`${label}을 날짜로 적어 주세요.`); return n; };

/**
 * edits: { project?: { name, start, deadline }, tasks?: [{ row, ...값, to?: { phase, newPhase?, group, newGroup? } }], names?: [{ row, name }], remove?: [row],
 *          add?: [{ phase: row | null, newPhase?, group: row | null, newGroup?, ...값 }] }
 * row는 모두 편집하기 전 엑셀의 행 번호다.
 */
export function editGantt(buffer, edits, options) {
  const { model, layout } = readGantt(buffer, options);
  const files = unzipSync(new Uint8Array(buffer));
  const read = (p) => strFromU8(files[p]), write = (p, s) => { files[p] = strToU8(s); };
  const g = new SheetXml(read(layout.sheet)), { cols } = layout;
  firstData = layout.head + 1;
  for (const r of model.rows) g.find(r.row).model = r;
  const list = (k) => { const v = edits[k] ?? []; if (!Array.isArray(v) || v.length > 100) throw new XlsxError('한 번에 고칠 수 있는 양을 넘었습니다.'); return v; };
  const others = Object.keys(files).filter((p) => p !== layout.sheet && (/^xl\/worksheets\/[^/]+\.xml$/.test(p) || /^xl\/charts\/chart[^/]*\.xml$/.test(p)));
  const rels = files[layout.sheet.replace(/([^/]+)$/, '_rels/$1.rels')];
  const linked = (type) => [...(rels ? strFromU8(rels) : '').matchAll(/<Relationship\s([^>]*)>/g)].map((m) => attrs(m[1])).filter((a) => a.Type?.endsWith(`/${type}`)).map((a) => (a.Target.startsWith('/') ? a.Target.slice(1) : `xl/${a.Target.replace(/^\.\.\//, '')}`)).filter((p) => files[p]);
  const around = (map) => {
    for (const p of others) write(p, read(p).replace(/(<(?:f|c:f|xm:f|formula[12]?)(?:\s[^>/]*)?>)([^<]*)(<\/)/g, (_, a, f, z) => a + esc(shift(decode(f), map, false)) + z));
    write('xl/workbook.xml', read('xl/workbook.xml').replace(/(<definedName\s[^>]*>)([^<]*)(<\/)/g, (_, a, f, z) => a + esc(shift(decode(f), map, false)) + z));
    for (const p of linked('drawing')) write(p, read(p).replace(/<xdr:row>(\d+)<\/xdr:row>/g, (_, n) => `<xdr:row>${(map.one(+n + 1) ?? +n + 1) - 1}</xdr:row>`));
    for (const p of [...linked('comments'), ...linked('threadedComment')]) write(p, read(p).replace(/(<(?:comment|threadedComment)\s[^>]*?\bref=")([A-Z]+\d+)/g, (_, a, ref) => a + (area(ref, map) ?? ref)));
    for (const p of linked('vmlDrawing')) write(p, read(p).replace(/<x:Row>(\d+)<\/x:Row>/g, (_, n) => `<x:Row>${(map.one(+n + 1) ?? +n + 1) - 1}</x:Row>`));
  };
  const copy = (source, after) => { const row = g.copy(source, after); around(inserted(row.n)); return row; };
  const drop = (row) => { const n = row.n; g.remove(row); around(removed(n)); };

  const isTask = (r) => r.model?.level >= 3;
  const known = new Set([...model.people, ...model.rows.map((r) => r.assignee).filter(Boolean)]), fresh = [];
  /** 직접 적은 값을 지우고 자동 계산 수식으로 되돌린다. */
  const auto = (row, name) => {
    if (g.formula(row, cols[name])) return;
    const from = g.rows.find((r) => isTask(r) && g.formula(r, cols[name]));
    if (!from) throw new XlsxError(CALC);
    g.setFormula(row, cols[name], translate(g.formula(from, cols[name]), row.n - from.n));
  };
  const fill = (row, v, was) => {
    const has = (k) => v[k] !== undefined;
    if (has('name')) g.set(row, cols['작업 내용'], need(clean(v.name, 200, '작업 내용'), '작업 내용'));
    if (has('criteria')) g.set(row, cols['완료 기준'], clean(v.criteria, 500, '완료 기준'));
    if (has('output') && cols['산출물']) g.set(row, cols['산출물'], clean(v.output, 100, '산출물') || '없음');
    if (has('assignee')) {
      const who = clean(v.assignee, 40, '담당').replace(/^(없음|전체)$/, '');
      g.set(row, cols['담당'], who || '없음');
      if (who && !known.has(who)) { known.add(who); fresh.push(who); }
    }
    if (has('status')) {
      const criteria = has('criteria') ? clean(v.criteria, 500, '완료 기준') : was?.criteria ?? '';
      const at = model.statuses.findIndex(([n]) => n === v.status), done = model.statuses.findIndex(([n]) => n === '완료');
      if (at < 0) throw new XlsxError('고를 수 없는 상태입니다.');
      if (!criteria.includes('승인') && done >= 0 && (at === done + 1 || at === done + 2)) throw new XlsxError(`"${v.status}"은 완료 기준에 "승인"이 들어간 작업에서만 고를 수 있습니다.`);
      g.set(row, cols['상태'], v.status);
      if (was && was.progress !== null && was.status !== v.status) auto(row, '진행률');
    }
    if (has('duration')) { g.set(row, cols['작업기간'], days(v.duration, '작업기간')); if (was?.end) auto(row, '종료일'); }
    if (has('actual')) g.set(row, cols['소요 기간'], v.actual === null || v.actual === '' ? null : days(v.actual, '실제 걸린 기간'));
    if (has('start')) { if (v.start === null) auto(row, '시작일'); else g.set(row, cols['시작일'], date(v.start, '시작일')); if (was?.end) auto(row, '종료일'); }
    for (const [label, x] of Object.entries(v.extra ?? {})) {
      const at = layout.extras.find((e) => e.label === label); if (!at) continue;
      const s = clean(x, 500, label);
      g.set(row, at.col, /^\d{4}-\d{2}-\d{2}$/.test(s) && parseDate(s) ? parseDate(s) : /^-?\d{1,12}(\.\d{1,6})?$/.test(s) && !/^-?0\d/.test(s) ? Number(s) : s);
    }
  };
  const rename = (row, name) => {
    const s = need(clean(name, 100, '이름'), '이름'), here = row.model.level === 1 ? '항목' : '작업 내용', other = here === '항목' ? '작업 내용' : '항목';
    const val = (n) => row.cells.find((c) => c.col === letters(cols[n]))?.body;
    const use = val(here) || !val(other) ? here : other;
    g.set(row, cols[use], s); if (val(use === here ? other : here)) g.set(row, cols[use === here ? other : here], null);
  };
  const target = (n, ...levels) => { const row = g.find(n); if (!row.model || !levels.includes(row.model.level)) throw new XlsxError('고치려는 줄이 바뀌었습니다. 새로고침한 뒤 다시 시도해 주세요.'); return row; };
  /** 단계나 그룹에 속한 줄 전체 */
  const block = (row) => { const i = g.rows.indexOf(row), out = [row]; for (const r of g.rows.slice(i + 1)) { if (!r.model) { if (r.n > lastModel().n) break; continue; } if (r.model.level <= row.model.level || (row.model.level === 2 && r.model.level === 3)) break; out.push(r); } return out; };
  const lastModel = () => g.rows.findLast((r) => r.model);

  if (edits.project) {
    const v = edits.project, from = v.start === undefined ? model.start : date(v.start, '프로젝트 시작일'), to = v.deadline === undefined ? model.deadline : date(v.deadline, '프로젝트 마감일');
    if (to < from) throw new XlsxError('마감일이 시작일보다 빠릅니다.');
    const put = (k, x) => { const at = layout.top[k]; g.set(g.find(at.row), at.col, x); };
    if (v.name !== undefined) put('name', need(clean(v.name, 100, '프로젝트명'), '프로젝트명'));
    if (v.start !== undefined) put('start', from);
    if (v.deadline !== undefined) put('deadline', to);
  }
  for (const v of list('names')) rename(target(v.row, 1, 2), v.name);
  /** 고른 단계나 기능 그룹의 끝에 빈 작업 줄을 만든다. */
  const place = (v) => {
    const sample = (...levels) => { for (const l of levels) { const r = g.rows.find((x) => x.model?.level === l && !x.fresh && (l < 3 || g.formula(x, cols['종료일']))); if (r) return r; } throw new XlsxError(CALC); };
    const make = (source, after, level) => { const row = copy(source, after); row.model = { level }; row.fresh = true; g.set(row, cols['구분'], level); return row; };
    let phase = v.newPhase ? null : target(v.phase, 1), group = null, after;
    if (!phase) { phase = make(sample(1), lastModel(), 1); rename(phase, v.newPhase); after = phase; }
    if (v.newGroup) { group = make(sample(2), block(phase).at(-1), 2); rename(group, v.newGroup); }
    else if (v.group) { group = target(v.group, 2); if (!block(phase).includes(group)) throw new XlsxError('고른 단계 안에 없는 기능 그룹입니다.'); }
    after = block(group ?? phase).at(-1);
    const level = group ? 4 : 3, row = make(sample(level, 7 - level), after, level);
    for (const n of ['소요 기간', '완료 기준', '항목']) g.set(row, cols[n], null);
    for (const e of layout.extras) g.set(row, e.col, null);
    for (const n of ['시작일', '종료일', '진행률']) auto(row, n);
    return row;
  };
  /** 작업을 다른 단계로 옮긴다. 직접 적은 값은 그대로 가져가고, 자동 계산 칸은 새 자리의 수식을 쓴다. */
  const move = (row, to) => {
    const next = place(to), typed = [...['작업 내용', '담당', '상태', '작업기간', '소요 기간', '시작일', '종료일', '진행률', '완료 기준', '산출물'].map((n) => cols[n]), ...layout.extras.map((e) => e.col)];
    for (const col of typed.filter(Boolean)) {
      const from = row.cells.find((c) => c.col === letters(col));
      if (from && /<f[\s>/]/.test(from.body)) continue;
      if (!from?.body && [cols['시작일'], cols['종료일'], cols['진행률']].includes(col)) continue;
      const c = g.cell(next, col), type = /\bt="[^"]*"/.exec(from?.attr ?? '')?.[0];
      c.attr = c.attr.replace(/\s?\b(?:t|cm|vm)="[^"]*"/g, '') + (type ? ` ${type}` : ''); c.body = from?.body ?? '';
    }
    next.model = { ...row.model, level: next.model.level }; next.orig = row.orig;
    drop(row);
    return next;
  };
  for (const v of list('tasks')) {
    let row = target(v.row, 3, 4);
    if (v.to) row = move(row, v.to);
    fill(row, v, row.model);
  }
  for (const v of list('add')) {
    const row = place(v);
    fill(row, { output: '', assignee: '', status: model.statuses[0][0], criteria: '', start: null, ...v, name: v.name ?? '', duration: v.duration ?? 1 });
  }
  for (const n of list('remove')) {
    if (!g.rows.some((r) => r.orig === n)) continue; // 단계를 지우면서 함께 지워진 작업
    for (const row of block(target(n, 1, 2, 3, 4)).reverse()) drop(row);
  }
  if (!g.rows.some(isTask)) throw new XlsxError('작업을 모두 지울 수는 없습니다. 하나는 남겨 주세요.');

  write(layout.sheet, g.toString());
  if (fresh.length && layout.settings && layout.peopleAt) {
    // 새 담당자는 설정 시트의 목록에도 넣어 엑셀에서 고를 수 있게 한다.
    const s = new SheetXml(read(layout.settings)); let n = layout.peopleAt.row + 1;
    for (const who of fresh) {
      const empty = () => { const row = s.rows.find((r) => r.n === n); return row && !row.cells.find((c) => c.col === letters(layout.peopleAt.col))?.body; };
      while (s.rows.some((r) => r.n === n) && !empty()) n++;
      const row = s.rows.find((r) => r.n === n); if (!row) break;
      s.set(row, layout.peopleAt.col, who);
    }
    write(layout.settings, s.toString());
  }
  // 엑셀이 열릴 때 모든 수식을 다시 계산하게 한다.
  delete files['xl/calcChain.xml'];
  write('[Content_Types].xml', read('[Content_Types].xml').replace(/<Override[^>]*calcChain[^>]*\/>/, ''));
  write('xl/_rels/workbook.xml.rels', read('xl/_rels/workbook.xml.rels').replace(/<Relationship\s[^>]*calcChain[^>]*\/>/, ''));
  write('xl/workbook.xml', read('xl/workbook.xml').replace(/<calcPr([^>]*?)\/>/, (_, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`));
  return Buffer.from(zipSync(files, { level: 6 }));
}
