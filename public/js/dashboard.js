import { h, api, shell, failed, pct, tag, num, dday, tidy } from './common.js';
import { openUpload } from './upload.js';

const { main } = await shell({ current: 'dashboard' });
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '';
try {
  const { projects } = await api('GET', '/api/projects');
  projects.forEach(tidy);
  projects.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.daysLeft - b.daysLeft);
  render(projects);
} catch (e) { failed(main, e); }

function render(all) {
  const add = () => openUpload({ onDone: ({ id }) => { location.href = `/projects/${id}`; } });
  const board = h('section', { class: 'projects', 'aria-label': '프로젝트 목록' });
  const kpis = h('div', { class: 'kpis' });
  main.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('h1', {}, '전체 현황'), h('p', { class: 'sub' }, all.length ? `프로젝트 ${all.length}개` : '등록된 프로젝트가 없습니다')),
      h('div', { class: 'actions' },
        all.length > 0 && h('input', { type: 'search', placeholder: '프로젝트 찾기', 'aria-label': '프로젝트 찾기', oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } }),
        h('a', { class: 'btn', href: '/api/template' }, '엑셀 양식 받기'), h('button', { class: 'btn primary', onclick: add }, '새 프로젝트'))));
  if (!all.length) {
    main.append(h('section', { class: 'card empty' }, h('h2', {}, '첫 프로젝트를 등록해 보세요'),
      h('p', {}, '엑셀 양식에 프로젝트명, 시작일, 마감일과 작업을 적어 올리면 현황이 만들어집니다.')));
    return;
  }
  main.append(h('div', { class: 'stack' }, kpis, board, attention(all)));
  draw();

  function draw() {
    const n = (s) => all.filter((p) => p.status === s).length;
    const share = (v) => `전체의 ${pct(v / all.length)}`;
    const card = (key, name, count, note) => h('button', { class: 'kpi', 'aria-pressed': String(filter === key), onclick: () => { filter = filter === key ? null : key; draw(); } },
      h('span', { class: 'label' }, name), h('span', { class: 'num' }, String(count), h('small', {}, '개')), h('span', { class: 'note' }, note));
    kpis.replaceChildren(
      card(null, '전체 프로젝트', all.length, `평균 진행률 ${pct(all.reduce((a, p) => a + p.actual, 0) / all.length)}`),
      card('지연', '지연', n('지연'), share(n('지연'))),
      card('주의', '주의', n('주의'), share(n('주의'))),
      card('진행', '정상 · 시작 전', n('정상') + n('시작 전'), `정상 ${n('정상')}개, 시작 전 ${n('시작 전')}개`),
      card('완료', '완료', n('완료'), share(n('완료'))));
    const list = all.filter((p) => (!filter || p.status === filter || (filter === '진행' && ['정상', '시작 전'].includes(p.status))) && p.name.toLowerCase().includes(query));
    board.replaceChildren(...(list.length ? list.map(projectCard) : [h('p', { class: 'card empty' }, '조건에 맞는 프로젝트가 없습니다.')]));
  }
}

function projectCard(p) {
  const c = p.counts, total = p.tasks.length, now = p.phases.find((f) => f.progress < 1 && f.start);
  const parts = [['완료', 'done', c['완료']], ['진행 중', 'run', c['진행 중']], ['지연', 'late', c['지연']], ['예정', 'todo', c['예정']], ['확인 필요', 'warn', c['입력 확인'] + c['일정 없음']]].filter(([, k, n]) => n || (k !== 'warn' && k !== 'late'));
  const days = num(p.deadline) - num(p.start) + 1, passed = Math.min(days, Math.max(0, num(p.today) - num(p.start) + 1));
  return h('article', { class: 'card project' },
    h('div', { class: 'title' }, h('h2', {}, h('a', { href: `/projects/${p.id}` }, p.name)), tag(p.status)),
    h('p', { class: 'muted' }, p.reasons.length ? p.reasons.join(', ') : p.status === '완료' ? '모든 작업이 끝났습니다' : now ? `${now.name} 단계` : '일정이 있는 작업이 없습니다'),
    h('p', { class: 'big' }, h('strong', {}, pct(p.actual)), h('span', { class: 'muted' }, `계획 ${pct(p.plan)} · 작업 ${total}건`)),
    h('div', { class: 'stackbar', role: 'img', 'aria-label': parts.map(([n, , v]) => `${n} ${v}건`).join(', ') }, parts.filter(([, , n]) => n).map(([, k, n]) => h('i', { class: k, style: { flex: `${n} 0 0` } }))),
    h('div', { class: 'key' }, parts.map(([n, k, v]) => h('span', {}, h('i', { class: k }), `${n} ${v}`))),
    h('div', { class: 'span' },
      h('p', { class: 'muted' }, `${p.start} ~ ${p.deadline} · 기간 ${pct(passed / days)} 지남`),
      h('div', { class: 'timebar' }, h('i', { style: { width: `${(passed / days) * 100}%` } })),
      h('p', {}, `완료 예정일 ${p.expectedEnd ?? '없음'}`, p.status !== '완료' && ` · 마감까지 ${dday(p.daysLeft)}`)),
    h('span', { class: 'go', 'aria-hidden': 'true' }, '프로젝트 보기'));
}

function attention(all) {
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p, left: num(t.end) - num(p.today) })));
  const box = (title, list, side, none) => h('section', { class: 'card' }, h('header', {}, h('h2', {}, title), h('span', { class: 'muted' }, `${list.length}건`)),
    list.length ? h('ul', { class: 'list' }, list.slice(0, 6).map((t) => h('li', {}, h('div', { class: 'r' }, h('a', { href: `/projects/${t.p.id}#schedule` }, t.name), h('span', {}, side(t))), h('div', { class: 'muted small' }, [t.p.name, t.phase, t.assignee].filter(Boolean).join(' · ')))),
      list.length > 6 && h('li', { class: 'muted' }, `외 ${list.length - 6}건`)) : h('p', { class: 'empty' }, none));
  return h('div', { class: 'three' },
    box('지연된 작업', tasks.filter((t) => t.state === '지연').sort((a, b) => b.overdue - a.overdue || b.late - a.late), (t) => (t.overdue ? `${t.late}일 지남` : '시작 늦음'), '지연된 작업이 없습니다.'),
    box('승인을 기다리는 작업', tasks.filter((t) => t.input === '승인 요청' && t.state !== '완료').sort((a, b) => a.left - b.left), (t) => dday(t.left), '승인을 기다리는 작업이 없습니다.'),
    box('7일 안에 끝나야 하는 작업', tasks.filter((t) => t.progress < 1 && t.left >= 0 && t.left <= 7).sort((a, b) => a.left - b.left), (t) => dday(t.left), '7일 안에 끝나야 하는 작업이 없습니다.'));
}
