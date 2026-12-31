import { h, $, api } from './common.js';
intro();
/** 들어올 때마다 로봇 팔을 받침부터 집게까지 선으로 그린다. 처음에는 다 그린 뒤 입력 칸을 열고(모두 4초), 같은 탭에서 다시 오면 입력 칸은 바로 연다. */
async function intro() {
  let seen = false; try { seen = Boolean(sessionStorage.intro); sessionStorage.intro = '1'; } catch { /* 저장을 막아 둔 브라우저 */ }
  const to = (name) => { document.body.className = `landing ${name} ${seen ? 'open' : ''}`; };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return to('ready');
  to('wait');
  const began = performance.now();
  try {
    const img = $('.arm img'), late = new Promise((_, no) => { setTimeout(no, 2500); });
    const [{ w, h: tall, paths }] = await Promise.race([Promise.all([fetch('/assets/login-arm.json').then((r) => r.json()), img.decode()]), late]);
    to('draw');
    await draw($('.arm canvas'), img, w, tall, paths, Math.max(1500, 3400 - (performance.now() - began)));
  } catch { /* 그림을 받지 못하면 바로 로그인 칸을 연다. */ }
  to('ready');
}
/** 굵은 붓이 선을 따라가며 완성된 그림을 조금씩 드러낸다. */
function draw(canvas, img, w, tall, paths, ms) {
  const box = canvas.getBoundingClientRect(), scale = Math.min(1, (box.width * devicePixelRatio) / w);
  canvas.width = w * scale; canvas.height = tall * scale;
  const brush = new OffscreenCanvas(canvas.width, canvas.height), b = brush.getContext('2d'), c = canvas.getContext('2d');
  b.scale(scale, scale); b.lineWidth = 9; b.lineCap = b.lineJoin = 'round';
  const lines = paths.map(([at, p]) => {
    const sum = [0]; for (let i = 2; i < p.length; i += 2) sum.push(sum.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    const all = sum.at(-1), take = .1 + .22 * Math.min(1, all / 900);
    return { p, sum, all, from: at * (1 - take), take, i: 1, done: 0 };
  });
  const step = (l, t) => {
    const goal = l.all * Math.min(1, (t - l.from) / l.take); if (goal <= l.done) return;
    const spot = (d) => { while (l.i < l.sum.length - 1 && l.sum[l.i] < d) l.i++; const k = (d - l.sum[l.i - 1]) / (l.sum[l.i] - l.sum[l.i - 1] || 1), n = l.i * 2; return [l.p[n - 2] + (l.p[n] - l.p[n - 2]) * k, l.p[n - 1] + (l.p[n + 1] - l.p[n - 1]) * k]; };
    b.moveTo(...spot(l.done)); const first = l.i, end = spot(goal);
    for (let i = first; i < l.i; i++) b.lineTo(l.p[i * 2], l.p[i * 2 + 1]);
    b.lineTo(...end); l.done = goal;
  };
  return new Promise((ok) => {
    const start = performance.now();
    const frame = (now) => {
      const x = Math.min(1, (now - start) / ms), t = x < .5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2;
      b.beginPath(); for (const l of lines) if (t > l.from && l.done < l.all) step(l, t); b.stroke();
      c.globalCompositeOperation = 'copy'; c.drawImage(brush, 0, 0);
      c.globalCompositeOperation = 'source-in'; c.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (x < 1) requestAnimationFrame(frame); else ok();
    };
    requestAnimationFrame(frame);
  });
}
const form = $('#form'), err = $('#error');
let setup = false;
api('GET', '/api/session').then((s) => {
  if (s.user) return location.replace('/dashboard');
  setup = s.needsSetup;
  if (!setup) return;
  $('#title').textContent = '관리자 계정 만들기';
  $('#lead').hidden = false; $('#lead').textContent = '처음 한 번만 만듭니다. 팀원 계정은 로그인한 뒤 추가할 수 있습니다.';
  $('#name-field').hidden = false; form.elements.name.required = true;
  if (s.needsCode) { $('#code-field').hidden = false; form.code.required = true; }
  form.password.minLength = 8; form.password.autocomplete = 'new-password';
  $('#submit').textContent = '계정 만들고 시작하기';
}).catch((e) => { err.textContent = e.message; err.hidden = false; });
$('.reveal').addEventListener('click', (e) => {
  const show = form.password.type === 'password'; form.password.type = show ? 'text' : 'password';
  e.currentTarget.setAttribute('aria-pressed', String(show)); form.password.focus();
});
form.addEventListener('submit', async (e) => {
  e.preventDefault(); err.hidden = true; $('#submit').disabled = true;
  try {
    await api('POST', setup ? '/api/setup' : '/api/login', Object.fromEntries(new FormData(form)));
    const next = new URLSearchParams(location.search).get('next') ?? '';
    location.href = /^\/(dashboard|calendar|accounts|projects\/\d+)$/.test(next) ? next : '/dashboard';
  } catch (x) { err.textContent = x.message; err.hidden = false; $('#submit').disabled = false; }
});
