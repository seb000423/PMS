// xlsx에서 셀 값과 "수식이 들어 있는 칸인지"만 읽는다. 수식 계산은 schedule.js가 한다.
import { unzipSync, strFromU8 } from 'fflate';

const MAX_UNPACKED = 60 * 1024 * 1024;

export class XlsxError extends Error {}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? m;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

const attrs = (s) => {
  const out = {};
  for (const m of s.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1]] = decode(m[2]);
  return out;
};

const text = (xml) =>
  [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((m) => decode(m[1])).join('');

export const colToNum = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

class Sheet {
  constructor(xml, strings) {
    this.rows = new Map();
    for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(m[1]);
      const ref = /^([A-Z]+)(\d+)$/.exec(a.r ?? '');
      if (!ref) continue;
      const body = m[2] ?? '';
      const formula = /<f[\s>/]/.test(body);
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = null;
      if (a.t === 'inlineStr') value = text(body);
      else if (raw !== undefined) {
        if (a.t === 's') value = strings[Number(raw)] ?? null;
        else if (a.t === 'str' || a.t === 'd') value = decode(raw);
        else if (a.t === 'e') value = null;
        else value = Number(raw);
      }
      if (value === null && !formula) continue;
      const row = Number(ref[2]);
      if (!this.rows.has(row)) this.rows.set(row, new Map());
      this.rows.get(row).set(colToNum(ref[1]), { value, formula });
    }
    this.lastRow = Math.max(0, ...this.rows.keys());
  }
  cell(row, col) { return this.rows.get(row)?.get(col) ?? { value: null, formula: false }; }
  /** 글자가 정확히 일치하는 첫 칸을 찾는다. */
  find(label, maxRow = this.lastRow) {
    for (const row of [...this.rows.keys()].sort((a, b) => a - b)) {
      if (row > maxRow) break;
      for (const [col, c] of this.rows.get(row))
        if (typeof c.value === 'string' && c.value.trim() === label) return { row, col };
    }
    return null;
  }
}

export function readWorkbook(buffer) {
  let total = 0;
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer), {
      filter: (f) => {
        if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNPACKED) throw new XlsxError('엑셀 파일의 내용이 너무 큽니다. 간트차트 양식 파일이 맞는지 확인하세요.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof XlsxError) throw e;
    throw new XlsxError('엑셀 파일을 열 수 없습니다. 암호를 풀고 .xlsx 형식으로 저장한 뒤 다시 올려 주세요.');
  }
  const get = (name) => (files[name] ? strFromU8(files[name]) : '');
  const wb = get('xl/workbook.xml');
  if (!wb) throw new XlsxError('.xlsx 형식의 엑셀 파일이 아닙니다.');
  if (/<workbookPr[^>]*date1904="(1|true)"/.test(wb))
    throw new XlsxError('1904 날짜 체계를 쓰는 파일입니다. 엑셀 옵션에서 1904 날짜 체계를 끄고 저장해 주세요.');
  const rels = {};
  for (const m of get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)>/g)) {
    const a = attrs(m[1]);
    rels[a.Id] = a.Target.replace(/^\/?(xl\/)?/, 'xl/');
  }
  const strings = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => text(m[1] ?? ''));
  const sheets = {};
  for (const m of wb.matchAll(/<sheet\s([^>]*)>/g)) {
    const a = attrs(m[1]);
    sheets[a.name] = rels[a['r:id']];
  }
  return {
    names: Object.keys(sheets),
    sheet: (name) => (sheets[name] ? new Sheet(get(sheets[name]), strings) : null),
  };
}
