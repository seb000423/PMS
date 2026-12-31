import { h, api, dialog, toast, when } from './common.js';
import { confirm } from './edit.js';

const ext = (name) => name.split('.').pop().toLowerCase();
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const isDrive = (text) => /^https:\/\/(drive|docs)\.google\.com\/./.test(text);
/** 파일 종류와 배지 색. src/files.js의 LINK_KINDS와 같게 둔다. */
const KINDS = { PDF: 'pdf', DOCX: 'word', DOC: 'word', XLSX: 'excel', XLS: 'excel', PPTX: 'ppt', PPT: 'ppt', HWP: 'hwp', HWPX: 'hwp', PNG: 'pic', JPG: 'pic', ZIP: '', DWG: '', MP4: '', '구글 문서': 'word', '구글 시트': 'excel', '구글 슬라이드': 'ppt', 폴더: '', 파일: '' };
/** 이름의 확장자를 먼저 보고, 없으면 주소로 알 수 있는 구글 문서와 폴더를 찾는다. 모르면 빈 값 */
function guessKind(name, url) {
  const e = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toUpperCase().replace('JPEG', 'JPG');
  if (e && Object.hasOwn(KINDS, e)) return e;
  if (/[?&]rtpof=true/.test(url)) return url.includes('/document/') ? 'DOCX' : url.includes('/spreadsheets/') ? 'XLSX' : 'PPTX';
  return [['/document/', '구글 문서'], ['/spreadsheets/', '구글 시트'], ['/presentation/', '구글 슬라이드'], ['/folders/', '폴더']].find(([p]) => url.includes(p))?.[1] ?? '';
}

/** 산출물 하나. 드라이브 링크와 예전에 올린 파일을 같은 모양으로 보여준다. */
export function fileLink(f, short) {
  const kind = f.kind ?? ext(f.filename).toUpperCase().replace('JPEG', 'JPG');
  return h('a', { class: 'file', href: f.url ?? `/api/attachments/${f.id}`, target: '_blank', rel: 'noopener noreferrer', title: f.url ? f.filename : `${f.filename} · ${size(f.size)}`, onclick: (e) => e.stopPropagation() },
    h('i', { class: `ft ${KINDS[kind] ?? ''}` }, kind), h('span', {}, short ? f.filename.replace(new RegExp(`\\.${kind === 'JPG' ? 'jpe?g' : kind}$`, 'i'), '') : f.filename));
}
function linkDialog({ p, t, onDone, url: first = '' }) {
  dialog('드라이브 링크 첨부', (box, close) => {
    const url = h('input', { type: 'url', required: true, value: first, placeholder: 'https://drive.google.com/…', autocomplete: 'off' });
    const name = h('input', { required: true, maxlength: 150, placeholder: '예: 요구사항 정의서 v1.0.pdf', autocomplete: 'off' });
    const kind = h('select', { required: true, onchange: () => { picked = Boolean(kind.value); } }, h('option', { value: '' }, '선택'), Object.keys(KINDS).map((k) => h('option', { value: k }, k)));
    const err = h('p', { class: 'error', role: 'alert' }), ok = h('button', { class: 'btn primary' }, '첨부');
    let picked = false; const guess = () => { if (!picked) kind.value = guessKind(name.value, url.value); };
    guess(); box.append(h('h2', {}, '드라이브 링크 첨부'), h('p', { class: 'muted' }, t.name), h('form', { novalidate: true, oninput: (e) => { err.textContent = ''; if (e.target !== kind) guess(); }, onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      if (!isDrive(url.value.trim())) { err.textContent = '구글 드라이브에서 복사한 링크를 붙여넣어 주세요.'; url.focus(); return; }
      if (!name.value.trim()) { err.textContent = '이름을 입력해 주세요.'; name.focus(); return; }
      if (!kind.value) { err.textContent = '파일 종류를 골라 주세요.'; kind.focus(); return; }
      ok.disabled = true;
      try { await api('POST', `/api/projects/${p.id}/links`, { version: p.version, task: t.id, url: url.value, name: name.value, kind: kind.value }); close(); await onDone(); toast('산출물을 첨부했습니다.'); } catch (x) { err.textContent = x.message; ok.disabled = false; }
    } }, h('label', {}, '드라이브 링크', url), h('div', { class: 'name-kind' }, h('label', {}, '이름', name), h('label', {}, '파일 종류', kind)), h('p', { class: 'muted small' }, '드라이브에서 공유 권한이 있는 사람만 열 수 있습니다.'), err,
    h('footer', {}, h('a', { class: 'btn', href: 'https://drive.google.com/drive/my-drive', target: '_blank', rel: 'noopener noreferrer' }, '드라이브 열기'), h('button', { class: 'btn', type: 'button', onclick: close }, '취소'), ok)));
    queueMicrotask(() => (first ? name : url).focus());
  });
}
/** 표 오른쪽 끝의 버튼. 하나면 바로 열고, 여러 개면 고르게 하고, 없으면 첨부한다. */
export function goCell({ p, t, onDone, open }) {
  const list = t.files ?? [], stop = (run) => (e) => { e.stopPropagation(); run?.(); };
  if (!list.length) return h('button', { class: 'attach', type: 'button', 'aria-label': `${t.name} 산출물 링크 첨부`, onclick: stop(() => linkDialog({ p, t, onDone })) }, '링크 첨부');
  if (list.length > 1) return h('button', { class: 'btn small', type: 'button', 'aria-label': `${t.name} 산출물 ${list.length}개 보기`, onclick: stop(open) }, `${list.length}개 보기`);
  return h('a', { class: 'btn small', href: list[0].url ?? `/api/attachments/${list[0].id}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${list[0].filename} 새 탭에서 열기`, onclick: stop() }, '바로 열기');
}
/** 산출물 자리. 누르면 링크 창이 열리고, 링크를 끌어다 놓아도 된다. */
function linkZone({ p, t, onDone, text }, ...children) {
  const box = h('div', { class: 'files', onclick: (e) => e.stopPropagation(),
    ondragover: (e) => { e.preventDefault(); box.classList.add('over'); }, ondragleave: () => box.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); box.classList.remove('over'); const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (isDrive(url)) linkDialog({ p, t, onDone, url }); else toast('파일은 구글 드라이브에 올린 뒤 링크를 붙여넣어 주세요.'); } },
  ...children, text && h('button', { class: 'attach', type: 'button', 'aria-label': `${t.name} 산출물 링크 첨부`, onclick: () => linkDialog({ p, t, onDone }) }, text));
  return box;
}
/** 표의 산출물 칸. 첨부가 없으면 엑셀에 적힌 산출물 이름을 흐리게 보여준다. */
export function fileCell({ p, t, onDone, open }) {
  const [first, ...rest] = t.files ?? [];
  return linkZone({ p, t, onDone }, first ? fileLink(first, true) : h('span', { class: 'muted one', title: t.output || null }, t.output || ''), rest.length > 0 && h('button', { class: 'more', onclick: open }, `+${rest.length}`));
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
