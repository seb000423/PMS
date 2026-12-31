// 산출물 첨부 파일. 웹에만 있고 엑셀에는 넣지 않는다.
// Vercel 함수는 요청을 4.5MB까지만 받으므로 조각으로 나눠 받고, 내려줄 때는 조각을 차례로 흘려보낸다.
export const PART = 3 * 1024 * 1024, MAX_ATTACH = 20 * 1024 * 1024, MAX_PER_TASK = 20;

const zip = (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b, ole = (b) => b.subarray(0, 4).toString('hex') === 'd0cf11e0';
const office = 'application/vnd.openxmlformats-officedocument.';
/** 확장자마다 내려줄 형식과, 앞부분으로 진짜 그 형식인지 보는 방법. inline은 브라우저에서 바로 연다. */
export const KINDS = {
  pdf: { type: 'application/pdf', inline: true, test: (b) => b.subarray(0, 1024).includes('%PDF-') },
  png: { type: 'image/png', inline: true, test: (b) => b.subarray(1, 4).toString() === 'PNG' },
  jpg: { type: 'image/jpeg', inline: true, test: (b) => b[0] === 0xff && b[1] === 0xd8 },
  jpeg: { type: 'image/jpeg', inline: true, test: (b) => b[0] === 0xff && b[1] === 0xd8 },
  docx: { type: `${office}wordprocessingml.document`, test: zip }, xlsx: { type: `${office}spreadsheetml.sheet`, test: zip }, pptx: { type: `${office}presentationml.presentation`, test: zip },
  hwp: { type: 'application/x-hwp', test: ole }, hwpx: { type: 'application/hwp+zip', test: zip }, zip: { type: 'application/zip', test: zip },
};
export const kindOf = (name) => { const ext = /\.([a-z]+)$/i.exec(name)?.[1].toLowerCase(); return ext && Object.hasOwn(KINDS, ext) ? KINDS[ext] : null; };

/** 작업 번호는 엑셀 줄이 바뀌면 밀리므로, 파일은 단계·그룹·이름으로 작업에 묶는다. 같은 이름이 있으면 몇 번째인지 붙인다. */
export function taskKeys(tasks) {
  const seen = new Map();
  return tasks.map((t) => { const k = JSON.stringify([t.phase, t.group, t.name]), n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return `${k}#${n}`; });
}
/** 고치기 전후를 견줘 이름이나 자리가 바뀐 작업의 키를 [전, 후]로 돌려준다. 확실하지 않으면 옮기지 않는다. */
export function movedKeys(before, after) {
  const a = taskKeys(before), b = taskKeys(after), inA = new Set(a), inB = new Set(b), pairs = [];
  // 작업 수가 같고 나머지가 모두 제자리면 이름만 바뀐 것이다.
  if (a.length === b.length && a.every((k, i) => k === b[i] || (!inB.has(k) && !inA.has(b[i])))) return a.map((k, i) => [k, b[i]]).filter(([x, y]) => x !== y);
  const gone = before.map((t, i) => [t.name, a[i]]).filter(([, k]) => !inB.has(k)), fresh = after.map((t, i) => [t.name, b[i]]).filter(([, k]) => !inA.has(k));
  for (const [name, k] of gone) { const to = fresh.filter(([n]) => n === name); if (to.length === 1 && gone.filter(([n]) => n === name).length === 1) pairs.push([k, to[0][1]]); }
  return pairs;
}

/** 구글 드라이브 링크만 받는다. 주소가 맞지 않으면 null */
export function driveUrl(text) {
  let u; try { u = new URL(String(text ?? '').trim()); } catch { return null; }
  return u.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(u.hostname) && !u.port && !u.username && !u.password && u.pathname.length > 1 && u.href.length <= 1000 ? u.href : null;
}
/** 링크 옆에 표시할 파일 종류. 드라이브 주소만으로는 확장자를 알 수 없어 첨부할 때 함께 받는다. public/js/files.js와 같게 둔다. */
export const LINK_KINDS = ['PDF', 'DOCX', 'DOC', 'XLSX', 'XLS', 'PPTX', 'PPT', 'HWP', 'HWPX', 'PNG', 'JPG', 'ZIP', 'DWG', 'MP4', '구글 문서', '구글 시트', '구글 슬라이드', '폴더', '파일'];
