import { h, api, dialog, toast, when } from './common.js';
import { confirm } from './edit.js';

const ext = (name) => name.split('.').pop().toLowerCase();
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const isDrive = (text) => /^https:\/\/(drive|docs)\.google\.com\/./.test(text);
/** 주소로 알 수 있는 드라이브 파일 종류 */
const driveKind = (url) => [['/document/', '문서', 'doc'], ['/spreadsheets/', '시트', 'sheet'], ['/presentation/', '슬라이드', 'slide'], ['/folders/', '폴더', '']].find(([p]) => url.includes(p)) ?? [null, '드라이브', 'drive'];

/** 산출물 하나. 드라이브 링크와 예전에 올린 파일을 같은 모양으로 보여준다. */
export function fileLink(f, short) {
  const kind = ext(f.filename), [, label, tone] = f.url ? driveKind(f.url) : [null, kind.toUpperCase(), kind === 'pdf' ? 'pdf' : ''];
  return h('a', { class: 'file', href: f.url ?? `/api/attachments/${f.id}`, target: '_blank', rel: 'noopener noreferrer', title: f.url ? f.filename : `${f.filename} · ${size(f.size)}`, onclick: (e) => e.stopPropagation() },
    h('i', { class: `ft ${tone}` }, label), h('span', {}, short && !f.url ? f.filename.replace(/\.[^.]+$/, '') : f.filename));
}
function linkDialog({ p, t, onDone, url: first = '' }) {
  dialog('드라이브 링크 첨부', (box, close) => {
    const url = h('input', { type: 'url', required: true, value: first, placeholder: 'https://drive.google.com/…', autocomplete: 'off' });
    const name = h('input', { required: true, maxlength: 150, value: t.files?.length ? '' : t.output || '', placeholder: '예: 요구사항 정의서 v1.0', autocomplete: 'off' });
    const err = h('p', { class: 'error', role: 'alert' }), ok = h('button', { class: 'btn primary' }, '첨부');
    box.append(h('h2', {}, '드라이브 링크 첨부'), h('p', { class: 'muted' }, t.name), h('form', { novalidate: true, oninput: () => { err.textContent = ''; }, onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      if (!isDrive(url.value.trim())) { err.textContent = '구글 드라이브에서 복사한 링크를 붙여넣어 주세요.'; url.focus(); return; }
      if (!name.value.trim()) { err.textContent = '이름을 입력해 주세요.'; name.focus(); return; }
      ok.disabled = true;
      try { await api('POST', `/api/projects/${p.id}/links`, { version: p.version, task: t.id, url: url.value, name: name.value }); close(); await onDone(); toast('산출물을 첨부했습니다.'); } catch (x) { err.textContent = x.message; ok.disabled = false; }
    } }, h('label', {}, '드라이브 링크', url), h('label', {}, '이름', name), h('p', { class: 'muted small' }, '드라이브에서 공유 권한이 있는 사람만 열 수 있습니다.'), err,
    h('footer', {}, h('a', { class: 'btn', href: 'https://drive.google.com/drive/my-drive', target: '_blank', rel: 'noopener noreferrer' }, '드라이브 열기'), h('button', { class: 'btn', type: 'button', onclick: close }, '취소'), ok)));
    queueMicrotask(() => (first ? name : url).focus());
  });
}
/** 산출물 자리. 누르면 링크 창이 열리고, 링크를 끌어다 놓아도 된다. */
function linkZone({ p, t, onDone, text }, ...children) {
  const box = h('div', { class: 'files', onclick: (e) => e.stopPropagation(),
    ondragover: (e) => { e.preventDefault(); box.classList.add('over'); }, ondragleave: () => box.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); box.classList.remove('over'); const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (isDrive(url)) linkDialog({ p, t, onDone, url }); else toast('파일은 구글 드라이브에 올린 뒤 링크를 붙여넣어 주세요.'); } },
  ...children, h('button', { class: 'attach', type: 'button', 'aria-label': `${t.name} 산출물 링크 첨부`, onclick: () => linkDialog({ p, t, onDone }) }, text));
  return box;
}
/** 표의 산출물 칸. 첨부가 없으면 엑셀에 적힌 산출물 이름을 흐리게 보여준다. */
export function fileCell({ p, t, onDone, open }) {
  const [first, ...rest] = t.files ?? [];
  return linkZone({ p, t, onDone, text: '링크' }, first ? fileLink(first, true) : h('span', { class: 'muted one', title: t.output || null }, t.output || ''), rest.length > 0 && h('button', { class: 'more', onclick: open }, `+${rest.length}`));
}
export function fileList({ p, t, onDone }) { return linkZone({ p, t, onDone, text: '드라이브 링크 첨부' }, rows(t.files ?? [], onDone)); }
function rows(list, onDone) {
  return list.length > 0 && h('ul', { class: 'file-list' }, list.map((f) => h('li', {}, fileLink(f), h('span', { class: 'muted small' }, [!f.url && size(f.size), f.user, when(f.at)].filter(Boolean).join(' · ')),
    h('button', { class: 'btn small', type: 'button', onclick: () => (f.url
      ? confirm('링크 삭제', `"${f.filename}" 링크를 삭제합니다. 드라이브의 파일은 그대로 있습니다.`, '삭제', async () => { await api('DELETE', `/api/attachments/${f.id}`); await onDone(); toast('링크를 삭제했습니다.'); })
      : confirm('파일 삭제', `"${f.filename}" 파일을 삭제합니다. 되돌릴 수 없습니다.`, '삭제', async () => { await api('DELETE', `/api/attachments/${f.id}`); await onDone(); toast('파일을 삭제했습니다.'); })) }, '삭제'))));
}
/** 엑셀에서 작업이 없어지거나 이름이 바뀌어 붙일 곳을 잃은 산출물 */
export function lostFiles(p, onDone) {
  return p.lostFiles?.length > 0 && h('button', { class: 'linkish', onclick: () => dialog('작업이 없어진 산출물', (box, close) => box.append(h('h2', {}, '작업이 없어진 산출물'), h('p', { class: 'muted' }, '엑셀에서 작업이 지워지거나 이름이 바뀐 산출물입니다. 열어서 확인한 뒤 맞는 작업에 다시 첨부할 수 있습니다.'),
    rows(p.lostFiles.map((f) => ({ ...f, user: `${f.task} · ${f.user}` })), async () => { close(); await onDone(); }), h('footer', {}, h('button', { class: 'btn', onclick: close }, '닫기')))) }, `작업이 없어진 산출물 ${p.lostFiles.length}개`);
}
