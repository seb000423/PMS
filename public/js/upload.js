import { h, api, dialog, pct, tag, bare, field } from './common.js';

/** project가 있으면 업데이트, 없으면 새 프로젝트 등록 */
export function openUpload({ project, onDone, file: first }) {
  const title = project ? '엑셀로 업데이트' : '새 프로젝트 등록';
  dialog(title, (box, close) => {
    const url = project ? `/api/projects/${project.id}/file` : '/api/projects';
    const method = project ? 'PUT' : 'POST';
    const area = h('div', { class: 'stack' });
    const foot = h('footer', {});
    box.append(h('h2', {}, title), area, foot);
    const cancel = () => h('button', { class: 'btn', type: 'button', onclick: close }, '취소');

    function choose(error) {
      const input = h('input', { type: 'file', accept: '.xlsx', onchange: () => input.files[0] && check(input.files[0]) });
      const drop = h('label', { class: 'drop',
        ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
        ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) check(e.dataTransfer.files[0]); } },
        input, h('strong', {}, '간트차트 엑셀 파일을 여기에 놓거나 눌러서 고르세요'), h('span', { class: 'muted' }, '.xlsx 파일, 4MB까지'));
      area.replaceChildren(...[error && h('p', { class: 'error', role: 'alert' }, error), drop,
        !project && h('p', { class: 'muted small' }, ['양식이 없으면 ', h('a', { href: '/api/template' }, '간트차트 양식을 내려받아'), ' 프로젝트명, 시작일, 마감일을 채워 주세요.']),
        !project && h('div', {}, h('button', { class: 'btn', type: 'button', onclick: blank }, '엑셀 없이 만들기'))].filter(Boolean));
      foot.replaceChildren(cancel());
    }

    /** 엑셀 없이: 이름과 날짜만 받아 공통 양식의 기본 단계로 만든다. */
    function blank() {
      const err = h('p', { class: 'error', role: 'alert', hidden: true }), ok = h('button', { class: 'btn primary' }, '만들기');
      const form = h('form', { onsubmit: async (e) => {
        e.preventDefault(); ok.disabled = true; err.hidden = true;
        try { const done = await api('POST', '/api/projects/new', Object.fromEntries(new FormData(form))); close(); onDone(done); } catch (x) { err.textContent = x.message; err.hidden = false; ok.disabled = false; }
      } }, field('프로젝트명', { name: 'name', maxlength: 100 }), h('div', { class: 'pair' }, field('시작일', { name: 'start', type: 'date' }), field('마감일', { name: 'deadline', type: 'date' })),
      h('p', { class: 'muted small' }, '기획, 설계, 구현, 테스트, 배포 단계가 기본으로 들어갑니다. 만든 뒤 웹에서 고치거나 지울 수 있습니다.'), err, h('footer', {}, h('button', { class: 'btn', type: 'button', onclick: () => choose() }, '뒤로'), ok));
      area.replaceChildren(form); foot.replaceChildren(); form.elements.name.focus();
    }

    async function check(file) {
      if (!/\.xlsx$/i.test(file.name)) return choose('.xlsx 파일만 올릴 수 있습니다. 엑셀에서 .xlsx 형식으로 저장해 주세요.');
      if (file.size > 4 * 1048576) return choose('파일은 4MB까지 올릴 수 있습니다.');
      area.replaceChildren(h('p', { class: 'empty' }, '파일을 읽는 중입니다.')); foot.replaceChildren(cancel());
      const headers = { 'x-filename': encodeURIComponent(file.name) };
      let r;
      try { r = await api(method, `${url}?preview`, file, headers); } catch (e) { return choose(e.message); }
      const s = r.summary, none = project && r.diff.count === 0;
      const now = (get) => (r.before && get(r.before) !== get(s) ? [h('span', { class: 'muted small' }, `${get(r.before)} → `), get(s)] : get(s));
      const err = h('p', { class: 'error', role: 'alert', hidden: true });
      const ok = h('button', { class: 'btn primary', disabled: none, onclick: async () => {
        ok.disabled = true; err.hidden = true;
        try { const done = await api(method, project ? `${url}?version=${r.version}` : url, file, headers); close(); onDone(done); } catch (e) { err.textContent = e.message; err.hidden = false; ok.disabled = false; }
      } }, project ? '반영하기' : '등록하기');
      area.replaceChildren(...[
        h('p', {}, h('strong', {}, s.name), h('span', { class: 'muted' }, `  ${file.name}`)),
        project && r.diff.project.some((x) => x.label === '프로젝트명') && h('p', { class: 'notice' }, `지금 프로젝트는 "${r.before.name}"입니다. 다른 프로젝트의 파일이 아닌지 확인해 주세요.`),
        r.duplicate && h('p', { class: 'notice' }, '같은 이름의 프로젝트가 이미 있습니다. 기존 프로젝트를 고치려면 그 프로젝트에 들어가 업데이트해 주세요.'),
        h('div', { class: 'compare' },
          h('div', {}, '진행률', h('b', {}, now((x) => pct(x.actual)))), h('div', {}, '완료 예정일', h('b', {}, now((x) => x.expectedEnd ?? '없음'))),
          h('div', {}, '전체 상태', h('b', {}, tag(s.status)))),
        project ? (none ? h('p', { class: 'empty' }, '지금 내용과 같아서 반영할 것이 없습니다.') : changeList(r.diff))
          : h('p', { class: 'muted' }, `${s.phases.join(', ')} · 작업 ${s.tasks}건`),
        r.warnings.length > 0 && h('div', { class: 'notice' }, h('strong', {}, '확인해 주세요'), h('ul', {}, r.warnings.map((w) => h('li', {}, bare(w))))), err].filter(Boolean));
      foot.replaceChildren(cancel(), h('button', { class: 'btn', type: 'button', onclick: () => choose() }, '다른 파일 고르기'), ok);
    }
    if (first) check(first); else choose();
  });
}

export function changeList(d) {
  const part = (title, items) => items.length > 0 && [h('h3', {}, title), ...items];
  const fields = (list) => list.map((f, i) => [i > 0 && ', ', `${f.label} `, h('span', { class: 'muted' }, `${bare(f.from)} → `), h('strong', {}, bare(f.to))]);
  return h('div', { class: 'changes' },
    part('프로젝트 정보', d.project.map((f) => h('div', {}, fields([f])))),
    part(`바뀐 작업 ${d.changed.length}건`, d.changed.map((c) => h('div', {}, bare(c.key), h('br'), fields(c.fields)))),
    part(`새 작업 ${d.added.length}건`, d.added.map((k) => h('div', {}, bare(k)))),
    part(`없어진 작업 ${d.removed.length}건`, d.removed.map((k) => h('div', {}, bare(k)))),
    d.columns?.added.length > 0 && h('div', {}, `새 열: ${d.columns.added.join(', ')}`),
    d.columns?.removed.length > 0 && h('div', {}, `없어진 열: ${d.columns.removed.join(', ')}`),
    d.order && h('div', {}, '작업 순서나 단계 구분이 바뀌었습니다.'),
    d.settings && h('div', {}, '설정(상태별 진행률, 휴일, 담당자 목록, 기준일)이 바뀌었습니다.'));
}
export const changeText = (d) => (!d ? '처음 등록' : [d.project.length && `프로젝트 정보 ${d.project.length}건`, d.changed.length && `변경 ${d.changed.length}건`, d.added.length && `추가 ${d.added.length}건`, d.removed.length && `삭제 ${d.removed.length}건`, (d.columns?.added.length || d.columns?.removed.length) && '열 변경', d.order && '순서 변경', d.settings && '설정 변경'].filter(Boolean).join(', '));
