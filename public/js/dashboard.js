import { h, api, shell, failed, pct, tag, num, dday, tidy, scrollList, setEveryone, person, risks, meter, label } from './common.js';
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
  const kpis = h('div', { class: 'people', role: 'group', 'aria-label': '상태' });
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
  main.append(h('div', { class: 'stack' }, attention(all), kpis, board));
  draw();

  function draw() {
    const n = (s) => all.filter((p) => p.status === s).length;
    const pick = (key, name, count) => (key === null || count > 0) && h('button', { 'aria-pressed': String(filter === key), onclick: () => { filter = key; draw(); } }, name, h('span', {}, String(count)));
    kpis.replaceChildren(...[pick(null, '전체', all.length), pick('지연', '지연', n('지연')), pick('주의', '주의', n('주의')), pick('진행', '정상 · 시작 전', n('정상') + n('시작 전')), pick('완료', '완료', n('완료'))].filter(Boolean));
    const list = all.filter((p) => (!filter || p.status === filter || (filter === '진행' && ['정상', '시작 전'].includes(p.status))) && p.name.toLowerCase().includes(query));
    board.replaceChildren(...(list.length ? list.map(projectCard) : [h('p', { class: 'card empty' }, '검색 결과 없음')]));
  }
}

/** 카드 한 장에 이유 한 줄, 진행 막대 하나, 마감만 둔다. 나머지는 눌러서 본다. */
function projectCard(p) {
  const r = risks(p), over = r.late.filter((t) => t.overdue).length, now = p.phases.find((f) => f.progress < 1 && f.start), done = p.status === '완료';
  const why = [over && `지연 ${over}건, 최대 ${r.days}일`, p.slip > 0 && !done && `마감 ${p.slip}일 초과 예상`, !over && r.late.length && `시작 늦음 ${r.late.length}건`].filter(Boolean).join(' · ')
    || (done ? '전체 작업 완료' : p.reasons.length ? p.reasons.join(' · ') : now ? `${now.name} 단계` : '일정 없음');
  const more = (name, list) => list.length > 0 && h('button', { onclick: () => showTasks(`${p.name} · ${name}`, list, (t) => t.phase, (t) => showTask(t, p, { link: true, onDone: load })) }, `${name} ${list.length}건`);
  return h('article', { class: 'card project' },
    h('div', { class: 'title' }, h('h2', {}, h('a', { href: `/projects/${p.id}` }, p.name)), tag(p.status), h('span', { class: 'when' }, done ? '완료' : `마감 ${dday(p.daysLeft)}`)),
    h('p', { class: 'why' }, why),
    h('div', { class: 'pace' }, h('b', {}, pct(p.actual)), meter(p.actual, p.plan || undefined), h('span', { class: 'muted small' }, `계획 ${pct(p.plan)}`)),
    h('div', { class: 'more' }, more('승인 대기', r.waiting), more('담당자 미지정', r.nobody)));
}

/** 지연, 승인 대기, 7일 안에 끝나는 작업을 급한 순서로 한 목록에 모은다. 한 작업은 한 번만 나온다. */
function attention(all) {
  const list = all.flatMap((p) => p.tasks.map((t) => ({ ...t, p, left: t.end ? num(t.end) - num(p.today) : 1e6 })))
    .filter((t) => t.state !== '완료' && (t.state === '지연' || ['승인 요청', '반려'].includes(t.input) || (t.left >= 0 && t.left <= 7)))
    .sort((a, b) => a.left - b.left);
  return h('section', { class: 'card first' }, h('header', {}, h('h2', {}, '먼저 볼 작업'), h('span', { class: 'muted' }, `${list.length}건`)),
    list.length ? scrollList('ul', { class: 'list', tabindex: list.length > 5 ? 0 : null, 'aria-label': '먼저 볼 작업' }, list.map((t) => h('li', {},
      h('span', { class: 'who-what' }, person(t.assignee), h('button', { class: 'name one', title: t.name, onclick: () => showTask(t, t.p, { link: true, onDone: load }) }, t.name)),
      h('span', { class: 'muted one' }, [t.p.name, t.phase].filter(Boolean).join(' · ')), h('span', { class: 'st' }, label(t) === '진행 중' ? '진행 중' : ['승인 요청', '반려'].includes(t.input) ? t.input : t.overdue ? '지연' : t.state === '지연' ? '시작 늦음' : t.state),
      h('b', { class: t.left < 0 ? 'bad' : '' }, dday(t.left > 1e5 ? NaN : t.left))))) : h('p', { class: 'empty' }, '먼저 볼 작업 없음'));
}
