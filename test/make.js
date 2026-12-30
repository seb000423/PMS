// 공통 양식의 칸 값을 바꿔 시험용 엑셀을 만든다.
import { readFileSync } from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { parseDate } from '../src/dates.js';

const base = readFileSync(new URL('../template/gantt-template.xlsx', import.meta.url));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function make(cells, edit = (x) => x) {
  const z = unzipSync(new Uint8Array(base));
  const f = 'xl/worksheets/sheet2.xml';
  let xml = strFromU8(z[f]);
  for (const [ref, v] of Object.entries(cells)) {
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    if (!re.test(xml)) throw new Error(`${ref} 칸이 없습니다`);
    xml = xml.replace(re, (_, a) => {
      const attr = a.replace(/\st="\w+"/, '');
      const n = typeof v === 'string' && /^\d{4}-/.test(v) ? parseDate(v) : v;
      return n === null ? `<c r="${ref}"${attr}/>` : typeof n === 'number' ? `<c r="${ref}"${attr}><v>${n}</v></c>` : `<c r="${ref}"${attr} t="inlineStr"><is><t>${esc(n)}</t></is></c>`;
    });
  }
  z[f] = strToU8(edit(xml));
  return Buffer.from(zipSync(z));
}
