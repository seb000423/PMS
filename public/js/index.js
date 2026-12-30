import { h, $, api } from './common.js';
const kpi = (label, num, unit) => h('div', { class: 'kpi' }, h('span', { class: 'label' }, label), h('div', { class: 'num' }, num, h('small', {}, unit)));
$('.login-art').append(h('div', { class: 'demo' },
  h('h2', {}, '프로젝트 진행 현황 ', h('span', { class: 'muted small' }, '예시')),
  h('div', { class: 'kpis' }, kpi('전체 진행률', '58', '%'), kpi('진행 중', '6', '건'), kpi('지연', '1', '건')),
  h('div', { class: 'rows' }, [['기획', 0, 28, 100, 'done', '완료'], ['디자인', 20, 26, 100, 'done', '완료'], ['개발', 38, 38, 45, 'run', '진행 중'], ['검수', 66, 20, 0, 'todo', '예정'], ['오픈', 84, 16, 0, 'todo', '예정']].map(([name, l, w, p, c, t], i) =>
    h('div', { class: 'row' }, h('span', {}, name), h('div', { class: 'lane' }, h('i', { style: { left: `${l}%`, width: `${w}%`, '--p': `${p}%`, '--c': `var(--${c})`, 'animation-delay': `${i * 70}ms` } })), h('span', { class: `tag ${c}` }, t))))));
const form = $('#form'), err = $('#error');
let setup = false;
api('GET', '/api/session').then((s) => {
  if (s.user) return location.replace('/dashboard');
  setup = s.needsSetup;
  if (!setup) return;
  $('#title').textContent = '관리자 계정 만들기';
  $('#lead').textContent = '처음 한 번만 만듭니다. 팀원 계정은 로그인한 뒤 추가할 수 있습니다.';
  $('#name-field').hidden = false; form.elements.name.required = true;
  if (s.needsCode) { $('#code-field').hidden = false; form.code.required = true; }
  form.password.minLength = 8; form.password.autocomplete = 'new-password';
  $('#submit').textContent = '계정 만들고 시작하기';
}).catch((e) => { err.textContent = e.message; err.hidden = false; });
form.addEventListener('submit', async (e) => {
  e.preventDefault(); err.hidden = true; $('#submit').disabled = true;
  try {
    await api('POST', setup ? '/api/setup' : '/api/login', Object.fromEntries(new FormData(form)));
    const next = new URLSearchParams(location.search).get('next') ?? '';
    location.href = /^\/(dashboard|calendar|accounts|projects\/\d+)$/.test(next) ? next : '/dashboard';
  } catch (x) { err.textContent = x.message; err.hidden = false; $('#submit').disabled = false; }
});
