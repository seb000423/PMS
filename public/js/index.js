import { h, $, api } from './common.js';
const art = $('.login-art');
[[0, 30, 100], [22, 24, 100], [38, 34, 72], [52, 26, 30], [64, 30, 0], [80, 16, 0]].forEach(([l, w, p], i) =>
  art.append(h('i', { style: { 'margin-left': `${l}%`, width: `${w}%`, '--p': `${p}%`, 'animation-delay': `${i * 70}ms` } })));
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
