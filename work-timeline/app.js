'use strict';
/* Teacher page: official tasks (server), proposals and votes (server), personal records (this browser only). */
(function () {
  const { h, append, clear, api, banner, askConfirm, catClass, monthsOf, periodText, schoolYearOf, ymd, parseYmd, sortTasks, SCHOOL_MONTHS } = WT;

  const KEY = 'wt.personal.v1';
  const VIEW_KEY = 'wt.view';
  const VOTER_KEY = 'wt.voter';
  const NAME_KEY = 'wt.proposer';
  const STATUS_TEXT = { done: '완료', doing: '진행 중', todo: '시작 전' };

  const today = new Date();
  const curYear = schoolYearOf(today);
  const curMonth = today.getMonth() + 1;

  const state = { cfg: null, tasks: [], proposals: [], history: [], year: curYear, view: 'cards', q: '', editing: null, detailId: null };
  const $ = (id) => document.getElementById(id);

  /* ---------- browser storage ---------- */
  function lsGet(k) {
    try { return localStorage.getItem(k); } catch { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); return true; } catch {
      banner('이 브라우저에 기록을 저장하지 못했습니다. 브라우저 설정에서 사이트 데이터 저장을 허용해 주세요.', 'error');
      return false;
    }
  }
  function voterId() {
    let v = lsGet(VOTER_KEY);
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) {
      // getRandomValues works on plain http (randomUUID needs https).
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      v = 'v' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      lsSet(VOTER_KEY, v);
    }
    return v;
  }

  const emptyPersonal = () => ({ app: 'work-timeline', version: 1, entries: {} });
  let personal = emptyPersonal();

  /** Returns an error message, or null when the object is a valid personal record file. */
  function checkPersonal(p) {
    const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
    const okDate = (s) => s === '' || (typeof s === 'string' && parseYmd(s) !== null);
    const okStr = (s, max) => typeof s === 'string' && s.length <= max;
    if (!isObj(p) || p.app !== 'work-timeline') return '업무 타임라인의 내 기록 백업 파일이 아닙니다.';
    if (p.version !== 1) return '이 화면이 읽을 수 없는 백업 버전입니다.';
    if (!isObj(p.entries)) return '백업 파일에 기록 목록(entries)이 없습니다.';
    for (const [id, e] of Object.entries(p.entries)) {
      if (!/^[\w-]{1,64}$/.test(id) || !isObj(e)) return `기록 '${id}'의 형식이 올바르지 않습니다.`;
      const label = okStr(e.name, 100) && e.name ? `'${e.name}'` : `'${id}'`;
      if (!okStr(e.name, 100)) return `${label} 기록의 업무 이름이 올바르지 않습니다.`;
      if (!isObj(e.years)) return `${label} 기록의 연도별 실적이 올바르지 않습니다.`;
      for (const [y, r] of Object.entries(e.years)) {
        if (!/^\d{4}$/.test(y) || !isObj(r)) return `${label} 기록의 ${y} 실적 형식이 올바르지 않습니다.`;
        if (!okDate(r.start) || !okDate(r.end)) return `${label} ${y}학년도 날짜는 YYYY-MM-DD 모양이어야 합니다.`;
        if (typeof r.done !== 'boolean' || !okStr(r.memo, 2000) || !isObj(r.steps)) return `${label} ${y}학년도 실적 형식이 올바르지 않습니다.`;
        for (const [k, v] of Object.entries(r.steps)) if (k.length > 100 || typeof v !== 'boolean') return `${label} ${y}학년도 절차 체크 형식이 올바르지 않습니다.`;
      }
      if (!Array.isArray(e.docs) || e.docs.length > 500) return `${label} 기록의 공문 목록이 올바르지 않습니다.`;
      for (const d of e.docs) {
        if (!isObj(d) || !okStr(d.id, 64) || !okDate(d.date) || !okStr(d.title, 200) || !d.title || !okStr(d.docNo, 100) || !okStr(d.sender, 100) || !okStr(d.path, 300)) {
          return `${label} 기록의 공문 항목 형식이 올바르지 않습니다.`;
        }
      }
    }
    return null;
  }

  function loadPersonal() {
    const raw = lsGet(KEY);
    if (!raw) return emptyPersonal();
    try {
      const p = JSON.parse(raw);
      const err = checkPersonal(p);
      if (err) throw new Error(err);
      return p;
    } catch {
      lsSet(`${KEY}.broken-${Date.now()}`, raw); // keep a copy, never silently lose it
      banner('이 브라우저에 저장된 내 기록을 읽지 못해 빈 기록으로 시작합니다. 원래 내용은 따로 보관해 두었습니다. 백업 파일이 있으면 "백업 가져오기"를 해 주세요.', 'error');
      return emptyPersonal();
    }
  }
  const savePersonal = () => lsSet(KEY, JSON.stringify(personal));

  function entryOf(task, create) {
    let e = personal.entries[task.id];
    if (!e && create) e = personal.entries[task.id] = { name: task.name, years: {}, docs: [] };
    if (e && create) e.name = task.name;
    return e || null;
  }
  function recOf(task, year, create) {
    const e = entryOf(task, create);
    if (!e) return null;
    let r = e.years[year];
    if (!r && create) r = e.years[year] = { start: '', end: '', done: false, memo: '', steps: {} };
    return r || null;
  }
  const checkedCount = (task, r) => (r ? task.steps.filter((s) => r.steps[s.name]).length : 0);
  function statusOf(task, year) {
    const r = recOf(task, year, false);
    if (r && r.done) return 'done';
    if (r && (r.start || checkedCount(task, r) > 0)) return 'doing';
    return 'todo';
  }

  /* ---------- helpers ---------- */
  const taskById = (id) => state.tasks.find((t) => t.id === id);
  const fileHref = (p) => '/files/' + p.split('/').map(encodeURIComponent).join('/');
  const monthLabel = (m, year) => (m <= 2 ? `${m}월 (${year + 1})` : `${m}월`);
  function filteredTasks() {
    const q = state.q.trim().toLowerCase();
    const list = q ? state.tasks.filter((t) => `${t.name} ${t.category} ${t.notes}`.toLowerCase().includes(q)) : state.tasks;
    return sortTasks(list);
  }
  const dot = (cat) => h('span', { class: `chip-dot ${catClass(cat)}`, 'aria-hidden': 'true' });
  function statusBadge(st) {
    return h('span', { class: `badge badge-st-${st}` }, st === 'done' ? '✓ 완료' : STATUS_TEXT[st]);
  }

  /* ---------- 지금 할 일 ---------- */
  function lastYearItems() {
    const target = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    const from = new Date(target); from.setDate(from.getDate() - 14);
    const to = new Date(target); to.setDate(to.getDate() + 14);
    const inWin = (s) => { const d = parseYmd(s); return d && d >= from && d <= to; };
    const items = [];
    for (const [id, e] of Object.entries(personal.entries)) {
      for (const r of Object.values(e.years)) {
        if (inWin(r.start)) items.push({ date: r.start, kind: '시작', text: e.name, id, memo: r.memo });
        if (inWin(r.end)) items.push({ date: r.end, kind: '완료', text: e.name, id, memo: r.memo });
      }
      for (const d of e.docs) if (inWin(d.date)) items.push({ date: d.date, kind: '공문', text: `${d.title}${d.sender ? ` (${d.sender})` : ''}`, id, sub: e.name });
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }

  function linkBtn(text, onclick) {
    return h('button', { type: 'button', class: 'link-btn', onclick }, text);
  }

  function renderNow() {
    const list = clear($('now-list'));
    const monthTasks = sortTasks(state.tasks.filter((t) => monthsOf(t.startMonth, t.endMonth).includes(curMonth)));
    const left = monthTasks.filter((t) => statusOf(t, curYear) !== 'done');
    const done = monthTasks.length - left.length;
    append(list, h('li', {},
      h('strong', {}, `이번 달(${curMonth}월) 업무 ${monthTasks.length}개`),
      monthTasks.length ? ` 중 완료 ${done}개, 남은 업무 ${left.length}개` : '가 없습니다.',
      left.length ? [': ', left.map((t, i) => [i ? ', ' : '', linkBtn(t.name, () => openDetail(t.id))])] : ''));

    const next = (curMonth % 12) + 1;
    const starting = sortTasks(state.tasks.filter((t) => t.startMonth === next));
    if (starting.length) {
      append(list, h('li', {}, h('strong', {}, `다음 달(${next}월)에 시작`), ': ', starting.map((t, i) => [i ? ', ' : '', linkBtn(t.name, () => openDetail(t.id))]), ' — 미리 준비해 두세요.'));
    }
    const open = state.proposals.filter((p) => p.status === 'open');
    const notVoted = open.filter((p) => !p.myVote);
    append(list, h('li', {},
      notVoted.length
        ? [h('strong', {}, `투표를 기다리는 의견 ${notVoted.length}개`), ' — ', linkBtn('의견 · 투표로 가기', () => $('prop-title').scrollIntoView({ behavior: 'smooth' }))]
        : (open.length ? '진행 중인 의견에 모두 투표했습니다.' : '지금 투표할 의견이 없습니다.')));
    const rec = state.proposals.filter((p) => p.recommended).length;
    if (rec) append(list, h('li', {}, `추천을 받은 의견 ${rec}개가 관리자 등록을 기다리고 있습니다.`));
    const ly = lastYearItems().length;
    append(list, h('li', {}, ly ? `작년 이맘때 내 기록이 ${ly}건 있습니다. 아래 '작년 이맘때'를 확인하세요.` : '업무를 눌러 시작일·완료일을 적어 두면, 내년 이맘때 "작년 이맘때"에 보여 드립니다.'));
  }

  function renderMonth() {
    const list = clear($('month-list'));
    $('month-title').textContent = `이번 달 업무 (${curMonth}월)`;
    const monthTasks = sortTasks(state.tasks.filter((t) => monthsOf(t.startMonth, t.endMonth).includes(curMonth)));
    if (!monthTasks.length) return append(list, h('li', { class: 'muted empty' }, '이번 달에 해당하는 업무가 없습니다.'));
    for (const t of monthTasks) {
      const st = statusOf(t, curYear);
      const r = recOf(t, curYear, false);
      append(list, h('li', {},
        h('button', { type: 'button', class: `task-row ${st === 'done' ? 'is-done' : ''}`, onclick: () => openDetail(t.id) },
          dot(t.category),
          h('span', { class: 'task-name' }, t.name),
          h('span', { class: 'muted small' }, periodText(t)),
          h('span', { class: 'spacer' }),
          t.steps.length ? h('span', { class: 'progress', title: '절차 진행' }, `절차 ${checkedCount(t, r)}/${t.steps.length}`) : null,
          statusBadge(st))));
    }
  }

  function renderLastYear() {
    const list = clear($('lastyear-list'));
    const items = lastYearItems();
    if (!items.length) {
      return append(list, h('li', { class: 'muted empty' }, '작년 이맘때(오늘 앞뒤 2주) 내 기록이 없습니다. 업무 상세에서 시작일·완료일과 공문을 적어 두면 내년부터 여기에 나옵니다.'));
    }
    for (const it of items) {
      const task = taskById(it.id);
      const body = [h('span', { class: 'mono small' }, it.date), h('span', { class: `badge badge-kind` }, it.kind), h('span', { class: 'task-name' }, it.text), it.sub ? h('span', { class: 'muted small' }, it.sub) : null];
      append(list, h('li', {}, task ? h('button', { type: 'button', class: 'task-row', onclick: () => openDetail(task.id) }, body) : h('div', { class: 'task-row' }, body)));
    }
  }

  /* ---------- 한 해 업무 보기 ---------- */
  function lastYearMonths(task, year) {
    const r = recOf(task, year - 1, false);
    if (!r) return [];
    const s = parseYmd(r.start);
    const e = parseYmd(r.end);
    if (s && e) return e < s ? [s.getMonth() + 1] : monthsOf(s.getMonth() + 1, e.getMonth() + 1);
    if (s) return [s.getMonth() + 1];
    if (e) return [e.getMonth() + 1];
    return [];
  }

  function renderView() {
    for (const b of document.querySelectorAll('.seg-btn')) b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
    const lg = clear($('legend'));
    append(lg, WT.legend(state.view === 'bars'
      ? [h('li', {}, h('span', { class: 'ly-sample', 'aria-hidden': 'true' }), `작년 실제 시기(${state.year - 1}학년도 내 기록)`), h('li', {}, '흐린 줄 = 완료')]
      : [h('li', {}, '✓ 흐리고 줄 그은 글씨 = 완료')]));
    const view = clear($('view'));
    const tasks = filteredTasks();
    if (state.q && !tasks.length) append(view, h('p', { class: 'muted empty' }, `'${state.q}'에 맞는 업무가 없습니다.`));
    if (state.view === 'bars') renderBars(view, tasks);
    else renderCards(view, tasks);
  }

  function renderCards(view, tasks) {
    const grid = h('div', { class: 'month-grid' });
    for (const m of SCHOOL_MONTHS) {
      const isNow = state.year === curYear && m === curMonth;
      const inMonth = tasks.filter((t) => monthsOf(t.startMonth, t.endMonth).includes(m));
      const card = h('section', { class: `month-card ${isNow ? 'is-now' : ''}`, 'aria-label': `${m}월 업무 ${inMonth.length}개` },
        h('h3', { class: 'month-name' }, monthLabel(m, state.year), isNow && h('span', { class: 'badge badge-now' }, '이번 달')));
      const ul = h('ul', { class: 'chips' });
      for (const t of inMonth) {
        const done = statusOf(t, state.year) === 'done';
        append(ul, h('li', {}, h('button', {
          type: 'button', class: `chip ${catClass(t.category)} ${done ? 'is-done' : ''}`, onclick: () => openDetail(t.id),
          title: `${t.name} · ${t.category} · ${periodText(t)}${done ? ' · 완료' : ''}`,
        }, done && h('span', { 'aria-hidden': 'true' }, '✓ '), t.name, done && h('span', { class: 'sr-only' }, ' (완료)'))));
      }
      if (!inMonth.length) append(ul, h('li', { class: 'muted small' }, '업무 없음'));
      append(grid, append(card, [ul]));
    }
    append(view, grid);
  }

  function renderBars(view, tasks) {
    const head = h('tr', {}, h('th', { scope: 'col', class: 'bar-name' }, '업무'),
      SCHOOL_MONTHS.map((m) => h('th', { scope: 'col', class: state.year === curYear && m === curMonth ? 'is-now' : '' }, `${m}월`)));
    const body = h('tbody', {});
    for (const t of tasks) {
      const months = monthsOf(t.startMonth, t.endMonth);
      const ly = lastYearMonths(t, state.year);
      const done = statusOf(t, state.year) === 'done';
      append(body, h('tr', { class: done ? 'is-done' : '' },
        h('th', { scope: 'row', class: 'bar-name' },
          h('button', { type: 'button', class: 'link-btn', onclick: () => openDetail(t.id) }, t.name),
          done && h('span', { class: 'badge badge-st-done' }, '✓ 완료')),
        SCHOOL_MONTHS.map((m) => {
          const on = months.includes(m);
          const last = ly.includes(m);
          const label = [`${m}월`, on ? t.category : '', last ? '작년 실제 시기' : ''].filter(Boolean).join(', ');
          return h('td', { class: `bar-cell ${on ? `on ${catClass(t.category)}` : ''} ${last ? 'has-ly' : ''}`, title: label },
            h('span', { class: 'sr-only' }, on || last ? label : ''),
            last && h('span', { class: 'ly', 'aria-hidden': 'true' }));
        })));
    }
    append(view, h('div', { class: 'bars-wrap' }, h('table', { class: 'bars' }, h('thead', {}, head), body)));
  }

  /* ---------- 의견 · 투표 ---------- */
  function renderProposals() {
    $('criteria').textContent = WT.criteriaText(state.cfg);
    const box = clear($('proposals'));
    if (!state.proposals.length) {
      return append(box, h('p', { class: 'muted empty' }, '지금 진행 중인 의견이 없습니다. 고칠 점이 있으면 업무를 눌러 "수정 의견 올리기"를 하거나, 위의 "새 업무 의견 올리기"를 눌러 주세요.'));
    }
    for (const p of state.proposals) {
      const actions = p.status === 'open'
        ? h('div', { class: 'vote-btns', role: 'group', 'aria-label': '투표' },
          h('button', { type: 'button', class: `btn vote vote-up ${p.myVote === 'up' ? 'is-mine' : ''}`, 'aria-pressed': String(p.myVote === 'up'), onclick: () => vote(p, 'up') }, `찬성 ${p.up}`),
          h('button', { type: 'button', class: `btn vote vote-down ${p.myVote === 'down' ? 'is-mine' : ''}`, 'aria-pressed': String(p.myVote === 'down'), onclick: () => vote(p, 'down') }, `반대 ${p.down}`),
          p.myVote && h('span', { class: 'muted small' }, `내 투표: ${p.myVote === 'up' ? '찬성' : '반대'} (바꿀 수 있어요)`))
        : h('p', { class: 'muted small' }, '보류 중인 의견이라 지금은 투표할 수 없습니다.');
      append(box, h('article', { class: `prop-card ${p.recommended ? 'is-rec' : ''}` }, WT.proposalBody(p, state.cfg), actions));
    }
  }

  async function vote(p, v) {
    try {
      const r = await api(`/api/proposals/${encodeURIComponent(p.id)}/vote`, { method: 'POST', body: { voter: voterId(), vote: v } });
      const i = state.proposals.findIndex((x) => x.id === p.id);
      if (i >= 0) state.proposals[i] = r.proposal;
      renderProposals();
      renderNow();
    } catch (e) {
      banner(e.message, 'error');
      if (e.status === 400 || e.status === 404) loadProposals();
    }
  }

  function renderHistory() {
    const ul = clear($('history'));
    if (!state.history.length) return append(ul, h('li', { class: 'muted empty' }, '아직 결정된 의견이 없습니다.'));
    for (const x of state.history) append(ul, WT.historyItem(x));
  }

  /* ---------- 업무 상세 ---------- */
  function section(title, ...children) {
    return h('section', { class: 'detail-sec' }, h('h3', {}, title), children);
  }

  function openDetail(id) {
    const t = taskById(id);
    if (!t) return;
    state.detailId = id;
    renderDetail();
    const dlg = $('detail');
    if (!dlg.open) dlg.showModal();
  }

  function renderDetail() {
    const t = taskById(state.detailId);
    if (!t) return;
    const y = state.year;
    $('detail-title').textContent = t.name;
    const body = clear($('detail-body'));
    const r = recOf(t, y, false) || { start: '', end: '', done: false, memo: '', steps: {} };
    const write = (fn) => { fn(recOf(t, y, true)); savePersonal(); refreshMain(); };

    append(body, h('p', { class: 'detail-meta' },
      h('span', { class: `chip ${catClass(t.category)} chip-static` }, t.category), ' ',
      h('span', {}, `기간: ${periodText(t)}`), ' ',
      statusBadge(statusOf(t, y))));
    if (t.notes) append(body, h('p', { class: 'detail-notes' }, t.notes));

    // 절차 체크 (단계 이름으로 저장)
    const progress = h('span', { class: 'muted small' });
    const updateProgress = () => { progress.textContent = ` ${checkedCount(t, recOf(t, y, false))}/${t.steps.length} 완료`; };
    const steps = h('ol', { class: 'steps' }, t.steps.map((s) => h('li', {}, h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: !!r.steps[s.name], onchange: (e) => { write((rr) => { if (e.target.checked) rr.steps[s.name] = true; else delete rr.steps[s.name]; }); updateProgress(); } }),
      h('span', {}, s.name), h('span', { class: 'muted small' }, ` (${s.days}일)`)))));
    updateProgress();
    append(body, section(`업무 순서 — ${y}학년도 내 체크`, t.steps.length ? [progress, steps] : h('p', { class: 'muted' }, '등록된 절차가 없습니다.')));

    // 실적
    const warn = h('p', { class: 'warn small', hidden: true }, '완료일이 시작일보다 앞섭니다.');
    const checkDates = () => { const rr = recOf(t, y, false); warn.hidden = !(rr && rr.start && rr.end && rr.end < rr.start); };
    const rec = h('div', { class: 'rec-grid' },
      h('label', { class: 'field' }, h('span', {}, '시작일'), h('input', { type: 'date', value: r.start, onchange: (e) => { write((rr) => { rr.start = parseYmd(e.target.value) ? e.target.value : ''; }); checkDates(); } })),
      h('label', { class: 'field' }, h('span', {}, '완료일'), h('input', { type: 'date', value: r.end, onchange: (e) => { write((rr) => { rr.end = parseYmd(e.target.value) ? e.target.value : ''; }); checkDates(); } })),
      h('label', { class: 'check field-check' }, h('input', { type: 'checkbox', checked: r.done, onchange: (e) => write((rr) => { rr.done = e.target.checked; }) }), h('span', {}, '완료했어요')),
      h('label', { class: 'field field-wide' }, h('span', {}, '메모'), h('textarea', { rows: 2, maxlength: 2000, onchange: (e) => write((rr) => { rr.memo = e.target.value; }) }, r.memo)));
    checkDates();
    const others = Object.entries((entryOf(t, false) || { years: {} }).years).filter(([yy, rr]) => Number(yy) !== y && (rr.start || rr.end || rr.memo || rr.done)).sort((a, b) => b[0] - a[0]);
    append(body, section(`내 실적 — ${y}학년도`, rec, warn,
      others.length ? h('ul', { class: 'other-years' }, others.map(([yy, rr]) => h('li', {}, h('strong', {}, `${yy}학년도`), ` ${rr.start || '?'} ~ ${rr.end || '?'}${rr.done ? ' · 완료' : ''}${rr.memo ? ` · ${rr.memo}` : ''}`))) : null));

    // 붙임 (공용, 읽기 전용)
    append(body, section('붙임 파일 (공용)', t.attachments.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, '종류'), h('th', {}, '파일 이름'), h('th', {}, '경로'))),
        h('tbody', {}, t.attachments.map((a) => h('tr', {}, h('td', {}, a.kind || '-'), h('td', {}, h('a', { href: fileHref(a.path), target: '_blank', rel: 'noopener' }, a.name)), h('td', { class: 'mono small' }, a.path))))))
      : h('p', { class: 'muted' }, '등록된 붙임이 없습니다. 붙임은 "수정 의견 올리기"로 추가를 요청할 수 있습니다.')));

    // 내 공문 기록 (개인)
    const docs = (entryOf(t, false) || { docs: [] }).docs;
    const docTable = docs.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, '접수일'), h('th', {}, '제목'), h('th', {}, '문서번호'), h('th', {}, '발신처'), h('th', {}, '원문 경로'), h('th', {}, h('span', { class: 'sr-only' }, '지우기')))),
        h('tbody', {}, [...docs].sort((a, b) => b.date.localeCompare(a.date)).map((d) => h('tr', {},
          h('td', { class: 'mono small' }, d.date || '-'), h('td', {}, d.title), h('td', {}, d.docNo || '-'), h('td', {}, d.sender || '-'), h('td', { class: 'mono small' }, d.path || '-'),
          h('td', {}, h('button', { type: 'button', class: 'btn btn-small btn-plain', onclick: () => removeDoc(t, d) }, '지우기')))))))
      : h('p', { class: 'muted' }, '적어 둔 공문이 없습니다.');
    const docErr = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const form = h('form', { class: 'doc-form', novalidate: true },
      h('label', { class: 'field' }, h('span', {}, '접수일'), h('input', { type: 'date', name: 'date', value: ymd(today) })),
      h('label', { class: 'field field-wide' }, h('span', {}, '제목 (꼭 적기)'), h('input', { name: 'title', maxlength: 200 })),
      h('label', { class: 'field' }, h('span', {}, '문서번호'), h('input', { name: 'docNo', maxlength: 100 })),
      h('label', { class: 'field' }, h('span', {}, '발신처'), h('input', { name: 'sender', maxlength: 100 })),
      h('label', { class: 'field field-wide' }, h('span', {}, '원문 경로'), h('input', { name: 'path', maxlength: 300, placeholder: '예: D:\\공문\\2026\\학교교육계획.pdf' })),
      h('div', { class: 'field-wide' }, h('button', { type: 'submit', class: 'btn' }, '공문 추가')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const doc = { id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date: String(f.get('date') || ''), title: String(f.get('title') || '').trim(), docNo: String(f.get('docNo') || '').trim(), sender: String(f.get('sender') || '').trim(), path: String(f.get('path') || '').trim() };
      if (!doc.title) { docErr.hidden = false; docErr.textContent = '공문 제목을 적어 주세요.'; return; }
      if (doc.date && !parseYmd(doc.date)) doc.date = '';
      entryOf(t, true).docs.push(doc);
      savePersonal();
      refreshMain();
      renderDetail();
    });
    append(body, section('내 공문 기록 (이 브라우저에만 저장)', docTable, docErr, form));

    append(body, h('div', { class: 'detail-foot' },
      h('p', { class: 'muted small' }, '업무 이름·기간·절차·붙임이 실제와 다르면 수정 의견을 올려 주세요. 원본은 투표와 관리자 등록을 거쳐 바뀝니다.'),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { $('detail').close(); openPropose(t); } }, '수정 의견 올리기')));
  }

  async function removeDoc(t, d) {
    if (!(await askConfirm(`공문 '${d.title}' 기록을 지울까요?`, { ok: '지우기', danger: true }))) return;
    const e = entryOf(t, false);
    if (!e) return;
    e.docs = e.docs.filter((x) => x.id !== d.id);
    savePersonal();
    refreshMain();
    renderDetail();
  }

  /* ---------- 의견 올리기 폼 ---------- */
  function fillSelect(sel, values, labelFn) {
    clear(sel);
    for (const v of values) append(sel, h('option', { value: v }, labelFn ? labelFn(v) : v));
  }

  function openPropose(task) {
    state.editing = task || null;
    const f = $('propose-form');
    fillSelect(f.category, state.cfg.categories);
    fillSelect(f.startMonth, SCHOOL_MONTHS, (m) => `${m}월`);
    fillSelect(f.endMonth, SCHOOL_MONTHS, (m) => `${m}월`);
    $('propose-error').hidden = true;
    if (task) {
      $('propose-title').textContent = `수정 의견 올리기: ${task.name}`;
      $('propose-help').textContent = '고칠 칸만 바꾸고 올려 주세요. 바뀐 내용은 "이전 → 새 내용"으로 보입니다. 원본은 투표와 관리자 등록을 거쳐 바뀝니다.';
      $('propose-submit').textContent = '수정 의견 올리기';
      if (!state.cfg.categories.includes(task.category)) append(f.category, h('option', { value: task.category }, task.category));
      f.name.value = task.name;
      f.category.value = task.category;
      f.startMonth.value = String(task.startMonth);
      f.endMonth.value = String(task.endMonth);
      f.notes.value = task.notes || '';
      f.steps.value = WT.stepsToText(task.steps);
      f.attachments.value = WT.attachmentsToText(task.attachments);
    } else {
      $('propose-title').textContent = '새 업무 의견 올리기';
      $('propose-help').textContent = '올린 의견은 바로 반영되지 않습니다. 선생님들의 투표를 거쳐 관리자가 등록합니다.';
      $('propose-submit').textContent = '의견 올리기';
      f.reset();
      f.category.value = state.cfg.categories[0];
      f.startMonth.value = String(curMonth);
      f.endMonth.value = String(curMonth);
    }
    f.proposer.value = lsGet(NAME_KEY) || '';
    $('propose').showModal();
    f.name.focus();
  }

  async function submitPropose(e) {
    e.preventDefault();
    const f = $('propose-form');
    const errBox = $('propose-error');
    const fail = (msg) => { errBox.hidden = false; errBox.textContent = msg; errBox.scrollIntoView({ block: 'nearest' }); };
    errBox.hidden = true;
    let task;
    try {
      task = {
        name: f.name.value.trim(), category: f.category.value, startMonth: Number(f.startMonth.value), endMonth: Number(f.endMonth.value),
        notes: f.notes.value.trim(), steps: WT.textToSteps(f.steps.value), attachments: WT.textToAttachments(f.attachments.value),
      };
    } catch (err) {
      return fail(err.message);
    }
    if (!task.name) return fail('업무 이름을 적어 주세요.');
    if (state.editing && WT.sameTask(state.editing, task)) return fail('바뀐 내용이 없습니다. 고칠 칸을 바꾼 뒤 올려 주세요.');
    const proposer = f.proposer.value.trim();
    lsSet(NAME_KEY, proposer);
    const btn = $('propose-submit');
    btn.disabled = true;
    try {
      await api('/api/proposals', { method: 'POST', body: { type: state.editing ? 'edit' : 'new', targetId: state.editing ? state.editing.id : null, proposer, task } });
      $('propose').close();
      banner('의견이 등록되었습니다. 투표가 진행되며, 추천 기준을 충족하면 관리자가 검토합니다.', 'success');
      await loadProposals();
    } catch (err) {
      fail(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- 백업 ---------- */
  function backup() {
    const data = { ...personal, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `업무타임라인-내기록-${ymd(new Date())}.json` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    const n = Object.keys(personal.entries).length;
    banner(`내 기록 백업 파일을 내려받았습니다(업무 ${n}개). 안전한 곳에 보관하세요.`, 'success');
  }

  async function restore(file) {
    let data;
    try {
      data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    } catch {
      return banner('백업 파일을 읽지 못했습니다. "내 기록 백업"으로 받은 .json 파일인지 확인해 주세요.', 'error');
    }
    const err = checkPersonal(data);
    if (err) return banner(`가져오지 않았습니다: ${err}`, 'error');
    const entries = Object.entries(data.entries);
    const docs = entries.reduce((n, [, e]) => n + e.docs.length, 0);
    const ok = await askConfirm(`백업 파일의 기록(업무 ${entries.length}개, 공문 ${docs}건)으로 지금 이 브라우저의 내 기록을 바꿉니다. 지금 기록은 사라집니다. 계속할까요?`, { ok: '바꾸기', danger: true });
    if (!ok) return banner('가져오기를 취소했습니다.', 'info');
    // Tasks are matched by id; when an id is unknown here (e.g. another school's list), match by the same task name.
    const out = emptyPersonal();
    let moved = 0;
    for (const [id, e] of entries) {
      let key = id;
      if (!taskById(id)) {
        const same = state.tasks.find((t) => t.name === e.name && !data.entries[t.id] && !out.entries[t.id]);
        if (same) { key = same.id; moved++; }
      }
      out.entries[key] = { name: e.name, years: e.years, docs: e.docs };
    }
    personal = out;
    if (!savePersonal()) return;
    refreshMain();
    banner(`백업을 가져왔습니다(업무 ${entries.length}개, 공문 ${docs}건${moved ? `, 이름으로 맞춘 업무 ${moved}개` : ''}).`, 'success');
  }

  /* ---------- load & wire ---------- */
  function refreshMain() {
    renderNow();
    renderMonth();
    renderLastYear();
    renderView();
  }

  async function loadProposals() {
    try {
      const r = await api(`/api/proposals?voter=${encodeURIComponent(voterId())}`);
      state.proposals = r.proposals;
      state.history = r.history;
      renderProposals();
      renderHistory();
      renderNow();
    } catch (e) {
      banner(e.message, 'error');
    }
  }

  function renderYearSelect() {
    const sel = $('year-select');
    fillSelect(sel, [curYear - 1, curYear, curYear + 1], (y) => `${y}학년도${y === curYear ? ' (올해)' : y < curYear ? ' (작년)' : ' (내년)'}`);
    sel.value = String(state.year);
  }

  async function init() {
    if (location.protocol === 'file:') {
      clear($('now-list'));
      banner('파일을 직접 열면 동작하지 않습니다. server 폴더의 start.bat로 서버를 켠 뒤 브라우저에서 http://localhost:8080/ 로 들어가 주세요.', 'error');
      return;
    }
    personal = loadPersonal();
    const saved = lsGet(VIEW_KEY);
    state.view = saved === 'bars' ? 'bars' : 'cards';
    renderYearSelect();

    document.addEventListener('click', (e) => {
      const c = e.target.closest('[data-close]');
      if (c) c.closest('dialog').close();
    });
    $('detail').addEventListener('close', () => { state.detailId = null; });
    $('year-select').addEventListener('change', (e) => { state.year = Number(e.target.value); renderView(); });
    $('search').addEventListener('input', (e) => { state.q = e.target.value; renderView(); });
    for (const b of document.querySelectorAll('.seg-btn')) {
      b.addEventListener('click', () => { state.view = b.dataset.view; lsSet(VIEW_KEY, state.view); renderView(); });
    }
    $('btn-new').addEventListener('click', () => openPropose(null));
    $('btn-new-2').addEventListener('click', () => openPropose(null));
    $('propose-form').addEventListener('submit', submitPropose);
    $('btn-backup').addEventListener('click', backup);
    $('btn-restore').addEventListener('click', () => $('restore-file').click());
    $('restore-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) await restore(file);
    });

    try {
      const [cfg, tasks] = await Promise.all([api('/api/config'), api('/api/tasks')]);
      state.cfg = cfg;
      state.tasks = tasks.tasks;
    } catch (e) {
      clear($('now-list'));
      append($('now-list'), h('li', { class: 'warn' }, '업무 목록을 불러오지 못했습니다.'));
      return banner(e.message, 'error');
    }
    refreshMain();
    await loadProposals();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
