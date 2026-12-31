import { h, api, cards, shell, failed, formDialog, field, dialog, person, setEveryone, colorOf, bare, PEOPLE } from './common.js';
const { user, main } = await shell({ current: 'accounts' });
const NAMES = ['남색', '청록', '자주', '갈색', '파랑', '보라', '올리브', '주황', '진한 청록', '초록', '하늘', '회색'];
const load = async () => { try { const [{ users }, crew] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/people')]); render(users, crew); } catch (e) { failed(main, e); } };
await load();
/** 담당자마다 이름표 색을 고른다. 누르면 바로 저장되고 모든 화면에 같은 색이 나온다. */
function colorCard(crew) {
  const list = h('ul', { class: 'hues' }), err = h('p', { class: 'error', role: 'alert' });
  const save = async (x, color) => { err.textContent = ''; try { await api('PUT', `/api/people/${x.id}`, { color }); x.color = color; if (color) crew.colors[x.name] = color; else delete crew.colors[x.name]; draw(); list.querySelector(`[data-key="${x.id} ${color ?? ''}"]`)?.focus(); } catch (e) { err.textContent = e.message; } };
  function draw() {
    setEveryone(crew.everyone, crew.colors);
    list.replaceChildren(...crew.people.map((x) => { const name = bare(x.name), now = colorOf(name); return h('li', {}, person(name), h('div', { role: 'group', 'aria-label': `${name} 색` },
      PEOPLE.map((c, i) => h('button', { class: 'hue', style: { '--p': c }, title: NAMES[i], 'aria-label': NAMES[i], 'aria-pressed': String(c === now), 'data-key': `${x.id} ${c}`, onclick: () => save(x, c) })),
      h('button', { class: 'btn text', 'data-key': `${x.id} `, disabled: !x.color, onclick: () => save(x, null) }, '처음 색으로'))); }));
  }
  draw();
  return h('section', { class: 'card' }, h('header', {}, h('h2', {}, '담당자 색')), crew.people.length ? list : h('p', { class: 'muted' }, '프로젝트에 담당자가 없습니다.'), err);
}
function render(users, crew) {
  const pw = (props) => field('비밀번호 (8자 이상)', { name: 'password', type: 'password', minlength: 8, autocomplete: 'new-password', ...props });
  const add = () => formDialog('계정 추가', [field('이름', { name: 'name', maxlength: 40 }), field('아이디', { name: 'login', autocomplete: 'off', autocapitalize: 'none' }), pw(),
    h('label', {}, '권한', h('select', { name: 'role' }, h('option', { value: 'member' }, '팀원'), h('option', { value: 'admin' }, '관리자 (삭제, 계정 관리 가능)')))], '추가', async (v) => { await api('POST', '/api/users', v); await load(); });
  const del = (u) => dialog('계정 삭제', (box, close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    box.append(h('h2', {}, '계정 삭제'), h('p', {}, `${u.name} (${u.login}) 계정을 삭제합니다. 이 계정으로는 더 이상 로그인할 수 없습니다.`), err, h('footer', {}, h('button', { class: 'btn', onclick: close }, '취소'),
      h('button', { class: 'btn danger', onclick: async () => { try { await api('DELETE', `/api/users/${u.id}`); close(); await load(); } catch (e) { err.textContent = e.message; } } }, '삭제')));
  });
  main.replaceChildren(h('div', { class: 'top' }, h('div', {}, h('h1', {}, '계정 관리'), h('p', { class: 'sub' }, `계정 ${users.length}개`)), h('button', { class: 'btn primary', onclick: add }, '계정 추가')),
    h('div', { class: 'stack' }, h('section', { class: 'card' }, h('div', { class: 'scroll' }, cards(h('table', {}, h('thead', {}, h('tr', {}, ['이름', '아이디', '권한', '관리'].map((t) => h('th', {}, t)))), h('tbody', {}, users.map((u) => h('tr', {}, h('td', {}, h('strong', {}, u.name)), h('td', {}, u.login), h('td', {}, u.role === 'admin' ? '관리자' : '팀원'),
      h('td', { class: 'n' }, u.id !== user.id && [h('button', { class: 'btn text', onclick: () => formDialog(`${u.name} 비밀번호 재설정`, [pw()], '재설정', (v) => api('PUT', `/api/users/${u.id}/password`, v)) }, '비밀번호 재설정'), h('button', { class: 'btn text danger', 'aria-label': `${u.name} 계정 삭제`, onclick: () => del(u) }, '삭제')])))))))), colorCard(crew)));
}
