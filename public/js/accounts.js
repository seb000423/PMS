import { h, api, cards, shell, failed, formDialog, field, dialog } from './common.js';
const { user, main } = await shell({ current: 'accounts' });
const load = async () => { try { render((await api('GET', '/api/users')).users); } catch (e) { failed(main, e); } };
await load();
function render(users) {
  const pw = (props) => field('비밀번호 (8자 이상)', { name: 'password', type: 'password', minlength: 8, autocomplete: 'new-password', ...props });
  const add = () => formDialog('계정 추가', [field('이름', { name: 'name', maxlength: 40 }), field('아이디', { name: 'login', autocomplete: 'off', autocapitalize: 'none' }), pw(),
    h('label', {}, '권한', h('select', { name: 'role' }, h('option', { value: 'member' }, '팀원'), h('option', { value: 'admin' }, '관리자 (삭제, 계정 관리 가능)')))], '추가', async (v) => { await api('POST', '/api/users', v); await load(); });
  const del = (u) => dialog('계정 삭제', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    box.append(h('h2', {}, '계정 삭제'), h('p', {}, `${u.name} (${u.login}) 계정을 삭제합니다. 이 계정으로는 더 이상 로그인할 수 없습니다.`), err, h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'),
      h('button', { class: 'btn danger', onclick: async () => { try { await api('DELETE', `/api/users/${u.id}`); close(); await load(); } catch (e) { err.textContent = e.message; } } }, '삭제')));
  });
  main.replaceChildren(h('div', { class: 'top' }, h('div', {}, h('h1', {}, '계정 관리'), h('p', { class: 'sub' }, `계정 ${users.length}개`)), h('button', { class: 'btn primary', onclick: add }, '계정 추가')),
    h('section', { class: 'card' }, h('div', { class: 'scroll' }, cards(h('table', {}, h('thead', {}, h('tr', {}, ['이름', '아이디', '권한', '관리'].map((t) => h('th', {}, t)))), h('tbody', {}, users.map((u) => h('tr', {}, h('td', {}, h('strong', {}, u.name)), h('td', {}, u.login), h('td', {}, u.role === 'admin' ? '관리자' : '팀원'),
      h('td', { class: 'n' }, u.id !== user.id && [h('button', { class: 'btn text', onclick: () => formDialog(`${u.name} 비밀번호 재설정`, [pw()], '재설정', (v) => api('PUT', `/api/users/${u.id}/password`, v)) }, '비밀번호 재설정'), h('button', { class: 'btn text danger', 'aria-label': `${u.name} 계정 삭제`, onclick: () => del(u) }, '삭제')])))))))));
}
