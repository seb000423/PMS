// 날짜는 모두 엑셀 일련번호(정수)로 다룬다. 46390 = 2027-01-03
const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5);
export const toIso = (n) => (n ? new Date(EPOCH + n * 864e5).toISOString().slice(0, 10) : null);

export function parseDate(v) {
  if (typeof v === 'number') return v >= 36526 && v < 80000 ? Math.floor(v) : null;
  const m = /^\s*(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(v ?? '');
  return m ? toSerial(+m[1], +m[2], +m[3]) : null;
}

export function today(timeZone = process.env.TIME_ZONE || 'Asia/Seoul') {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()).split('-').map(Number);
  return toSerial(y, m, d);
}

/** 엑셀 WORKDAY / NETWORKDAYS와 같은 규칙 */
export function calendar(holidays) {
  const off = new Set(holidays);
  const isWork = (n) => { const w = n % 7; return w !== 0 && w !== 1 && !off.has(n); }; // 0=토, 1=일
  return {
    isWork,
    workday(from, days) {
      let n = from;
      for (let left = Math.trunc(days); left > 0;) { n++; if (isWork(n)) left--; }
      return n;
    },
    between(a, b) {
      let c = 0;
      for (let n = a; n <= b; n++) if (isWork(n)) c++;
      return c;
    },
  };
}
