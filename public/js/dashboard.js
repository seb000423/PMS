import { h, api, shell, failed, pct, tag, num, dday, tidy, scrollList, setEveryone, person, risks, gapText } from './common.js';
import { openUpload } from './upload.js';
import { showTask, showTasks } from './calendar.js';

const { main } = await shell({ current: 'dashboard' });
const ORDER = ['지연', '주의', '정상', '시작 전', '완료'];
let filter = null, query = '';
await load();
async function load() { try {
  const { projects, everyone } = await api('GET', '/api/projects');
  setEveryone(everyone);
  projects.forEach(tidy);
  projects.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || risks(b).days - risks(a).days || b.slip - a.slip || risks(a).gap - risks(b).gap || a.daysLeft - b.daysLeft);
  render(projects);
} catch (e) { failed(main, e); } }

function render(all) {
  const add = () => openUpload({ onDone: ({ id }) => { location.href = `/projects/${id}`; } });
  const board = h('section', { class: 'projects', 'aria-label': '프로젝트 목록' });
  const kpis = h('div', { class: 'kpis compact' });
  main.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('h1', {}, '전체 현황'), h('p', { class: 'sub' }, all.length ? `프로젝트 ${all.length}개` : '등록된 프로젝트 없음')),
      h('div', { class: 'actions' },
        all.length > 0 && h('input', { type: 'search', placeholder: '프로젝트 찾기', 'aria-label': '프로젝트 찾기', value: query, oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } }),
        h('a', { class: 'btn', href: '/api/template' }, '엑셀 양식'), h('button', { class: 'btn primary', onclick: add }, '새 프로젝트'))));
  if (!all.length) {
    main.append(h('section', { class: 'card empty' }, h('h2', {}, '등록된 프로젝트 없음'),
      h('p', {}, '엑셀 양식 작성 후 새 프로젝트로 등록')));
    return;
  }
  main.append(h('div', { class: 'stack' }, kpis, board, attention(all)));
  draw();

  function draw() {
    const n = (s) => all.filter((p) => p.status === s).length;
    const share = (v) => `비중 ${pct(v / all.length)}`;
    const card = (key, name, count, note) => h('button', { class: 'kpi', 'aria-pressed': String(filter === key), onclick: () => { filter = filter === key ? null : key; draw(); } },
      h('span', { class: 'label' }, name), h('span', { class: 'num' }, String(count), h('small', {}, '개')), h('span', { class: 'note' }, note));
    kpis.replaceChildren(
      card(null, '전체', all.length, `평균 진행률 ${pct(all.reduce((a, p) => a + p.actual, 0) / all.length)}`),
      card('지연', '지연', n('지연'), share(n('지연'))),
      card('주의', '주의', n('주의'), share(n('주의'))),
      card('진행', '정상 · 시작 전', n('정상') + n('시작 전'), `시작 전 ${n('시작 전')}개`),
      card('완료', '완료', n('완료'), share(n('완료'))));
    const list = all.filter((p) => (!filter || p.status === filter || (filter === '진행' && ['정상', '시작 전'].includes(p.status))) && p.name.toLowerCase().includes(query));
    board.replaceChildren(...(list.length ? list.map(projectCard) : [h('p', { class: 'card empty' }, '검색 결과 없음')]));
  }
}

function badge(text) { return h('span', { class: 'badge' }, text); }
function due(n) { return n < 0 ? badge(dday(n)) : dday(n); }
function projectCard(p) {
  const r = risks(p), c = p.counts, now = p.phases.find((f) => f.progress < 1 && f.start);
  const parts = [['완료', 'done', c['완료']], ['진행 중', 'run', c['진행 중']], ['지연', 'late', c['지연']], ['예정', 'todo', c['예정']], ['확인 필요', 'warn', c['입력 확인'] + c['일정 없음']]].filter(([, k, n]) => n || (k !== 'warn' && k !== 'late'));
  const days = num(p.deadline) - num(p.start) + 1, passed = Math.min(days, Math.max(0, num(p.today) - num(p.start) + 1));
  const sign = (name, value, bad, list, title) => h(list?.length ? 'button' : 'div', { class: bad ? 'bad' : '', onclick: list?.length ? () => showTasks(title, list, (t) => t.phase, (t) => showTask(t, p, { link: true, onDone: load })) : null }, h('span', {}, name), h('b', {}, value));
  const cell = (name, ...value) => h('div', {}, h('dt', {}, name), h('dd', {}, value));
  const note = p.reasons.length ? p.reasons.join(' · ') : p.status === '완료' ? '전체 작업 완료' : now ? `${now.name} 단계` : '일정 없음';
  return h('article', { class: 'card project' },
    h('div', { class: 'title' }, h('h2', {}, h('a', { href: `/projects/${p.id}` }, p.name)), tag(p.status),
      h('svg', { class: 'arrow', viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true' }, h('path', { d: 'M4 10h12M11 5l5 5-5 5', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))),
    h('p', { class: 'muted small' }, note),
    h('div', { class: 'risks' },
      sign('계획 대비', gapText(r.gap), r.gap < 0),
      sign('최대 지연', r.days ? `${r.days}일` : '없음', r.days, r.late, `${p.name} · 지연`),
      sign('승인 대기', `${r.waiting.length}건`, false, r.waiting, `${p.name} · 승인 대기`),
      sign('미지정', `${r.nobody.length}건`, false, r.nobody, `${p.name} · 담당자 미지정`)),
    h('p', { class: 'rate' }, '진행률 ', h('b', {}, pct(p.actual)), h('span', { class: 'muted' }, `계획 ${pct(p.plan)}`)),
    h('div', { class: 'stackbar', role: 'img', 'aria-label': parts.map(([n, , v]) => `${n} ${v}건`).join(', ') }, parts.filter(([, , n]) => n).map(([, k, n]) => h('i', { class: k, style: { flex: `${n} 0 0` } }))),
    h('div', { class: 'key' }, parts.map(([n, k, v]) => h('button', { disabled: !v, 'aria-label': `${p.name} ${n} 작업 ${v}건 보기`, onclick: () => showTasks(`${p.name} · ${n}`, p.tasks.filter((t) => (n === '확인 필요' ? ['입력 확인', '일정 없음'].includes(t.state) : t.state === n)), (t) => t.phase, (t) => showTask(t, p, { link: true, onDone: load })) }, h('i', { class: k }), `${n} ${v}`))),
    h('dl', { class: 'facts' },
      cell('기간', h('span', { class: 'range' }, h('span', {}, `${p.start} ~`), ' ', h('span', {}, p.deadline))), cell('완료 예정일', p.expectedEnd ?? '-', p.slip > 0 && p.status !== '완료' && badge(`+${p.slip}일`)),
      cell('기간 경과', pct(passed / days)), cell('마감', p.status === '완료' ? '완료' : due(p.daysLeft))));
}

function attention(all) {
  const tasks = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p, left: num(t.end) - num(p.today) })));
  const box = (title, list, side, none) => h('section', { class: 'card taskbox' }, h('header', {}, h('h2', {}, title), h('span', { class: 'muted' }, `${list.length}건`)),
    list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': title }, list.map((t) => h('li', {}, h('div', { class: 'r' }, h('span', { class: 'who-what' }, person(t.assignee), h('button', { class: 'name one', title: t.name, onclick: () => showTask(t, t.p, { link: true, onDone: load }) }, t.name)), h('span', {}, side(t))), h('div', { class: 'muted small one' }, [t.p.name, t.phase].filter(Boolean).join(' · '))))) : h('p', { class: 'empty' }, none));
  return h('div', { class: 'three' },
    box('지연 작업', tasks.filter((t) => t.state === '지연').sort((a, b) => b.overdue - a.overdue || b.late - a.late), (t) => badge(t.overdue ? `${t.late}일 지남` : '시작 지연'), '지연 작업 없음'),
    box('승인 대기', tasks.filter((t) => t.input === '승인 요청' && t.state !== '완료').sort((a, b) => (a.left || 1e6) - (b.left || 1e6)), (t) => due(t.left), '승인 대기 없음'),
    box('마감 임박', tasks.filter((t) => t.progress < 1 && t.left >= 0 && t.left <= 7).sort((a, b) => a.left - b.left), (t) => due(t.left), '마감 임박 없음'));
}
