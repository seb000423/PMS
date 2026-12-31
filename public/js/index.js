import { h, $, api } from './common.js';
intro();
/** 로고 아래로 선이 지나가다가, 배경이 준비되면 선이 화면 끝까지 늘어나고 위아래로 열린다. */
async function intro() {
  const to = (name) => { document.body.className = `landing ${name}`; }, wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, video = $('.stage video'), poster = new Image();
  poster.src = video.poster;
  // 휴대폰과 데이터 절약 모드에서는 움직이는 배경 대신 정지 화면만 쓴다.
  const moving = !calm && innerWidth > 820 && !navigator.connection?.saveData;
  if (moving) { video.src = '/assets/login-bg.mp4'; video.play().catch(() => {}); }
  let seen = false; try { seen = Boolean(sessionStorage.intro); sessionStorage.intro = '1'; } catch { /* 저장을 막아 둔 브라우저 */ }
  if (seen || calm) return to('ready');
  const loaded = moving ? new Promise((r) => { video.addEventListener('canplay', r, { once: true }); video.addEventListener('error', r, { once: true }); }) : poster.decode().catch(() => {});
  await Promise.all([wait(1500), Promise.race([loaded, wait(4000)])]);
  to('line'); await wait(560); to('open'); await wait(760); to('ready');
}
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
