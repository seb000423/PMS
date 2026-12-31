import { h, api, dialog, toast, when } from './common.js';
import { confirm } from './edit.js';

const ACCEPT = '.pdf,.docx,.xlsx,.pptx,.hwp,.hwpx,.png,.jpg,.jpeg,.zip', MAX = 20 * 1024 * 1024;
const ext = (name) => name.split('.').pop().toLowerCase();
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 서버가 한 번에 받을 수 있는 크기로 나눠 올린다. */
async function send({ p, t, file, step }) {
  if (file.size > MAX) throw new Error(`첨부 파일은 ${MAX / 1048576}MB까지 올릴 수 있습니다.`);
  const { id, part } = await api('POST', `/api/projects/${p.id}/attachments`, { version: p.version, task: t.id, filename: file.name, size: file.size });
  for (let n = 0; n * part < file.size; n++) { step(Math.round((n * part / file.size) * 100)); await api('PUT', `/api/attachments/${id}/part?n=${n}`, file.slice(n * part, (n + 1) * part)); }
  await api('POST', `/api/attachments/${id}/done`);
}
export function fileLink(f, short) {
  const kind = ext(f.filename);
  return h('a', { class: 'file', href: `/api/attachments/${f.id}`, target: '_blank', rel: 'noopener', title: `${f.filename} · ${size(f.size)}`, onclick: (e) => e.stopPropagation() },
    h('i', { class: `ft ${kind === 'pdf' ? 'pdf' : ''}` }, kind.toUpperCase()), h('span', {}, short ? f.filename.replace(/\.[^.]+$/, '') : f.filename));
}
/** 파일을 고르거나 끌어다 놓는 자리. children은 그 자리에 함께 보일 내용 */
function dropZone({ p, t, onDone, text }, ...children) {
  const note = h('span', {}, text), input = h('input', { type: 'file', accept: ACCEPT, multiple: true, 'aria-label': `${t.name} 산출물 첨부`, onchange: () => run([...input.files]) });
  const pick = h('label', { class: 'attach', title: '산출물 첨부' }, input, note);
  const box = h('div', { class: 'files', onclick: (e) => e.stopPropagation(),
    ondragover: (e) => { e.preventDefault(); box.classList.add('over'); }, ondragleave: () => box.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); box.classList.remove('over'); run([...e.dataTransfer.files]); } }, ...children, pick);
  async function run(list) {
    if (!list.length || input.disabled) return;
    input.disabled = true; let done = 0;
    try { for (const file of list) { await send({ p, t, file, step: (n) => { note.textContent = `올리는 중 ${n}%`; } }); done++; } } catch (e) { toast(e.message); }
    input.disabled = false; input.value = ''; note.textContent = text;
    if (done) { await onDone(); toast(`산출물 ${done}개를 첨부했습니다.`); }
  }
  return box;
}
/** 표의 산출물 칸. 파일이 없으면 엑셀에 적힌 산출물 이름을 흐리게 보여준다. */
export function fileCell({ p, t, onDone, open }) {
  const [first, ...rest] = t.files ?? [];
  return dropZone({ p, t, onDone, text: '첨부' }, first ? fileLink(first, true) : h('span', { class: 'muted one', title: t.output || null }, t.output || ''), rest.length > 0 && h('button', { class: 'more', onclick: open }, `+${rest.length}`));
}
export function fileList({ p, t, onDone }) { return dropZone({ p, t, onDone, text: '파일 첨부' }, rows(t.files ?? [], onDone)); }
function rows(list, onDone) {
  return list.length > 0 && h('ul', { class: 'file-list' }, list.map((f) => h('li', {}, fileLink(f), h('span', { class: 'muted small' }, `${size(f.size)} · ${f.user} · ${when(f.at)}`),
    h('button', { class: 'btn small', type: 'button', onclick: () => confirm('파일 삭제', `"${f.filename}" 파일을 삭제합니다. 되돌릴 수 없습니다.`, '삭제', async () => { await api('DELETE', `/api/attachments/${f.id}`); await onDone(); toast('파일을 삭제했습니다.'); }) }, '삭제'))));
}
/** 엑셀에서 작업이 없어지거나 이름이 바뀌어 붙일 곳을 잃은 파일 */
export function lostFiles(p, onDone) {
  return p.lostFiles?.length > 0 && h('button', { class: 'linkish', onclick: () => dialog('작업이 없어진 파일', (box, close) => box.append(h('h2', {}, '작업이 없어진 파일'), h('p', { class: 'muted' }, '엑셀에서 작업이 지워지거나 이름이 바뀐 파일입니다. 내려받아 맞는 작업에 다시 첨부할 수 있습니다.'),
    rows(p.lostFiles.map((f) => ({ ...f, user: `${f.task} · ${f.user}` })), async () => { close(); await onDone(); }), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))) }, `작업이 없어진 파일 ${p.lostFiles.length}개`);
}
