'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('ent.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ent.' + k, JSON.stringify(v)); } catch {} }
};
const LETTERS = 'ABCDEF';
function mediaHtml(q) {
  const imgs = [...(q.ctxImages || []), ...(q.images || [])];
  return (q.context ? `<div class="ctx"><b>${esc(q.contextTitle || 'Источник')}</b>${esc(q.context)}</div>` : '') +
    (imgs.length ? `<div class="qimgs">${imgs.map(s => `<img src="${esc(s)}" loading="lazy" alt="Иллюстрация к заданию">`).join('')}</div>` : '');
}
const MAX_Q = 20, DAILY_GOAL = 20;
let DATA = { subjects: [], questions: [] };
let S = null, tick = null, tab = 'home', lastKey = '', chartView = 'chart', page = null;

/* ---------- иконки ---------- */
const P = {
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  chart: 'M5 20v-8M12 20V5M19 20v-5',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  lib: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10',
  history: 'M12 2.5v2.5M5 13.5a7 7 0 0 1 14 0M3 13.5h18M5 13.5V20h14v-6.5M10 20v-4a2 2 0 0 1 4 0v4',
  geography: 'M2 19l7-12 4 7 3-4 6 9zM16.5 5.5h.01',
  math: 'M18 5H6.5l6 7-6 7H18',
  check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
  right: 'M5 12h14M13 6l6 6-6 6', left: 'M19 12H5M11 6l-6 6 6 6',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  clock: 'M12 3a9 9 0 1 0 .01 0M12 7.5V12l3 2', retry: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  chev: 'M9 6l6 6-6 6', plus: 'M12 5v14M5 12h14', half: 'M5 12h14'
};
const ic = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const ring = (p, c, track = 'var(--surface2)', w = 9) => {
  const r = 50 - w / 2, L = 2 * Math.PI * r;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" fill="none" stroke="${track}" stroke-width="${w}"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${L * Math.min(p, 1)} ${L}"/></svg>`;
};

/* ---------- данные ---------- */
async function loadData() {
  DATA = await (await fetch('data/questions.json')).json();
  const packs = await Promise.all((DATA.packs || []).map(p => fetch(p).then(r => r.ok ? r.json() : null).catch(() => null)));
  for (const pk of packs) {
    if (!pk) continue;
    for (const q of pk.questions) {
      const c = q.ctx && pk.contexts[q.ctx];
      if (c) { q.context = c.text; q.contextTitle = c.title; q.ctxImages = c.images; }
      DATA.questions.push(q);
    }
  }
  const ids = new Set(DATA.questions.map(q => q.id));
  for (const q of store.get('custom', [])) if (!ids.has(q.id)) DATA.questions.push(q);
}
const byId = id => DATA.questions.find(q => q.id === id);
const subj = id => DATA.subjects.find(s => s.id === id);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mistakesOf = sid => Object.keys(store.get('mistakes', {})).map(byId).filter(q => q && q.subject === sid);
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

// один ответ: 1 балл; несколько ответов: 2 балла (1 балл при одной ошибке) — как на ЕНТ
function score(q, sel) {
  const a = new Set(q.answer), s = new Set(sel || []);
  if (q.type === 'single') return { got: s.size === 1 && a.has([...s][0]) ? 1 : 0, max: 1 };
  let err = 0;
  for (const x of a) if (!s.has(x)) err++;
  for (const x of s) if (!a.has(x)) err++;
  return { got: err === 0 ? 2 : err === 1 ? 1 : 0, max: 2 };
}
function streakInfo() {
  const h = store.get('history', []), days = new Set(h.map(x => dayKey(x.t)));
  let d = new Date(), n = 0;
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  const today = h.filter(x => dayKey(x.t) === dayKey(Date.now())).reduce((s, x) => s + (x.n || 0), 0);
  return { streak: n, today };
}

/* ---------- каркас ---------- */
const TABS = [['home', 'Тесты', 'home'], ['stats', 'Прогресс', 'chart'], ['remind', 'Напоминания', 'bell'], ['bank', 'Вопросы', 'lib']];
$('#tabs').innerHTML = TABS.map(([k, l, i]) => `<button data-tab="${k}">${ic(i)}<span>${l}</span></button>`).join('');
document.addEventListener('click', e => { const b = e.target.closest('#tabs button'); if (b) { tab = b.dataset.tab; page = null; S = null; stopTimer(); render(); window.scrollTo(0, 0); } });
const go = t => { tab = t; page = null; S = null; stopTimer(); render(); window.scrollTo(0, 0); };
const openPage = (type, sid) => { S = null; stopTimer(); tab = 'home'; page = { type, sid }; render(); window.scrollTo(0, 0); };
const openSubject = sid => openPage('subject', sid), openReview = sid => openPage('review', sid);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3200); }

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#tabs').hidden = !!(S && !S.finished);
  const el = $('#app'), key = S ? (S.finished ? 'r' : 'q' + S.i) : page ? page.type + page.sid : tab;
  el.className = key !== lastKey ? 'view' : ''; lastKey = key;
  $('#timer').hidden = !S;
  if (S) return S.finished ? viewResult(el) : viewQuestion(el);
  if (page) return (page.type === 'review' ? viewReview : viewSubject)(el);
  $('#title').textContent = { home: 'ЕНТ Тренер', stats: 'Прогресс', remind: 'Напоминания', bank: 'База вопросов' }[tab];
  ({ home: viewHome, stats: viewStats, remind: viewRemind, bank: viewBank })[tab](el);
}

/* ---------- главная ---------- */
function viewHome(el) {
  const { streak, today } = streakInfo(), h = new Date().getHours();
  const hi = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  const ex = store.get('examDate', ''), days = ex ? Math.ceil((new Date(ex + 'T00:00') - new Date().setHours(0, 0, 0, 0)) / 864e5) : null;
  el.innerHTML = `<div class="stack">
    <section class="hero">
      <div class="grow"><h2>${hi}!<br>${today >= DAILY_GOAL ? 'Норма на сегодня выполнена' : 'Время решать задания'}</h2>
        <p>${today ? `Сегодня решено ${today} из ${DAILY_GOAL} вопросов.` : 'Начните с любого предмета, а ошибки разберём вместе.'}</p>
        <div class="chips"><span class="chip">${ic('flame')} ${streak} ${plural(streak, 'день', 'дня', 'дней')} подряд</span>
        ${days != null && days >= 0 ? `<span class="chip">${ic('clock')} до ЕНТ ${days} ${plural(days, 'день', 'дня', 'дней')}</span>` : ''}</div></div>
      <div class="ringwrap">${ring(today / DAILY_GOAL, 'var(--gold)', 'rgba(255,255,255,.22)')}<div class="ringc"><div>${Math.min(today, DAILY_GOAL)}<small>из ${DAILY_GOAL}</small></div></div></div>
    </section>
    ${DATA.subjects.map(s => {
      const n = DATA.questions.filter(q => q.subject === s.id).length, m = mistakesOf(s.id).length;
      const t = Object.entries(store.get('topics', {})).filter(([k]) => k.startsWith(s.id + '|')).reduce((a, [, v]) => [a[0] + v.ok, a[1] + v.total], [0, 0]);
      const mast = pct(t[0], t[1]);
      const nv = variantList(s.id).reduce((t, g) => t + g.items.length, 0);
      return `<button class="card subject sub-${s.id}" data-open="${s.id}">
        <div class="chipico">${ic(s.id)}</div>
        <h2>${esc(s.name)}</h2>
        <span class="go" aria-hidden="true">${ic('chev')}</span>
        <div class="meta"><span class="muted">${n} вопросов${nv ? ` · ${nv} ${plural(nv, 'готовый тест', 'готовых теста', 'готовых тестов')}` : ''}</span>${m ? `<span class="pill bad">${m} ${plural(m, 'ошибка', 'ошибки', 'ошибок')}</span>` : t[1] ? '<span class="pill ok">без ошибок</span>' : ''}</div>
        ${t[1] ? `<div class="mastery" title="Освоение: ${mast}%"><i style="width:${mast}%"></i></div>` : ''}
      </button>`;
    }).join('')}
    <p class="muted">Баллы как на ЕНТ: 1 балл за вопрос с одним ответом, 2 балла за вопрос с несколькими ответами (1 балл при одной ошибке).</p></div>`;
  el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openSubject(b.dataset.open));
}

/* ---------- страница предмета ---------- */
const numSort = (x, y) => String(x).localeCompare(String(y), undefined, { numeric: true });
function staticOpts(q) {
  return q.options.map((o, k) => { const ok = q.answer.includes(k); return `<div class="opt static ${ok ? 'ok' : ''}"><span class="k">${ok ? ic('check') : LETTERS[k]}</span><span>${esc(o)}</span></div>`; }).join('');
}
function variantList(sid) {
  const ser = new Map();
  for (const q of DATA.questions) {
    if (q.subject !== sid || !q.variant) continue;
    const name = q.series || 'Пробные варианты';
    if (!ser.has(name)) ser.set(name, new Map());
    const m = ser.get(name);
    if (!m.has(q.variant)) m.set(q.variant, { id: q.variant, label: String(q.vlabel || q.variant), n: 0 });
    m.get(q.variant).n++;
  }
  return [...ser].map(([name, m]) => ({ name, items: [...m.values()] }));
}
function viewSubject(el) {
  const sid = page.sid, sd = subj(sid), m = mistakesOf(sid).length, h = store.get('history', []);
  $('#title').textContent = sd.name;
  const last = id => { const a = h.filter(x => x.subject === sid && x.mode === 'variant' && x.variant === id); return a[a.length - 1]; };
  const cls = x => !x ? '' : pct(x.got, x.max) >= 70 ? 'ok' : pct(x.got, x.max) >= 50 ? 'gold' : 'bad';
  const groups = variantList(sid);
  const groupHtml = g => {
    const done = g.items.filter(v => last(v.id)).length, grid = g.items.length > 6 && g.items.every(v => /^\d+$/.test(v.label));
    return `<details class="series" ${g.items.length <= 12 ? 'open' : ''}><summary><span class="grow"><b>${esc(g.name)}</b><br><span class="muted">${g.items.length} ${plural(g.items.length, 'тест', 'теста', 'тестов')} · пройдено ${done}</span></span><span class="chev">${ic('chev')}</span></summary>
      ${grid ? `<div class="vgrid">${g.items.map(v => { const l = last(v.id); return `<button class="vtile ${cls(l)}" data-var="${esc(v.id)}" title="${v.n} вопросов${l ? ' · ' + pct(l.got, l.max) + '%' : ''}">${esc(v.label)}</button>`; }).join('')}</div><p class="muted legendv">Зелёный: от 70%, жёлтый: от 50%, красный: ниже 50%.</p>`
      : `<div class="stack" style="margin-top:10px">${g.items.map((v, i) => { const l = last(v.id), p = l ? pct(l.got, l.max) : 0;
        return `<button class="card vrow" data-var="${esc(v.id)}"><span class="vnum">${/^\d+$/.test(v.label) ? esc(v.label) : i + 1}</span><span class="grow"><b>${/^\d+$/.test(v.label) ? 'Вариант ' + esc(v.label) : esc(v.label)}</b><br><span class="muted">${v.n} вопросов${l ? '' : ' · ещё не проходили'}</span></span>${l ? `<span class="pill ${p >= 70 ? 'ok' : p >= 50 ? 'gold' : 'bad'}">${l.got}/${l.max} · ${p}%</span>` : ''}${ic('chev')}</button>`; }).join('')}</div>`}</details>`;
  };
  el.innerHTML = `<div class="stack sub-${sid}">
    <button class="btn ghost back" id="back">${ic('left')} Все предметы</button>
    <section class="card sub-head"><div class="chipico">${ic(sid)}</div><div><h2>${esc(sd.name)}</h2><span class="muted">${DATA.questions.filter(q => q.subject === sid).length} вопросов в базе</span></div></section>
    <h3 class="sect">Пробные тесты</h3>
    ${groups.length ? groups.map(groupHtml).join('') : '<p class="muted">Готовых тестов пока нет. Добавьте их во вкладке «Вопросы».</p>'}
    <h3 class="sect">Случайный тест</h3>
    <section class="card"><p class="muted" style="margin:0 0 12px">${MAX_Q} случайных вопросов из всей базы предмета.</p><button class="btn" id="rand">Начать тест ${ic('right')}</button></section>
    <h3 class="sect">Работа над ошибками</h3>
    <section class="card"><p class="muted" style="margin:0 0 12px">${m ? `Накопилось ${m} ${plural(m, 'неверный вопрос', 'неверных вопроса', 'неверных вопросов')}. Сначала разберите их с правильными ответами, потом откроется тест.` : 'Ошибок нет. Они появятся здесь после первого теста.'}</p>
      <button class="btn sec" id="rev" ${m ? '' : 'disabled'}>${ic('bulb')} Разобрать ошибки${m ? ' (' + m + ')' : ''}</button></section></div>`;
  $('#back').onclick = () => go('home');
  $('#rand').onclick = () => startTest(sid, 'exam');
  $('#rev').onclick = () => openReview(sid);
  el.querySelectorAll('[data-var]').forEach(b => b.onclick = () => startTest(sid, 'variant', b.dataset.var));
}
function viewReview(el) {
  const sid = page.sid, sd = subj(sid), qs = mistakesOf(sid);
  $('#title').textContent = 'Разбор ошибок';
  el.innerHTML = `<div class="stack sub-${sid}">
    <button class="btn ghost back" id="back">${ic('left')} ${esc(sd.name)}</button>
    <section class="card"><h2 style="font-size:17px">${qs.length} ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} к разбору</h2>
      <p class="muted" style="margin:6px 0 0">Прочитайте вопросы и правильные ответы. Кнопка теста по ошибкам в самом конце страницы.</p></section>
    ${qs.map((q, i) => `<section class="card"><div class="row" style="justify-content:space-between"><span class="pill">${i + 1} / ${qs.length}</span><span class="muted">${esc(q.topic)}</span></div>
      ${mediaHtml(q)}
      <p class="qtext">${esc(q.q)}</p>${staticOpts(q)}
      ${q.unverified ? '<div class="status warn" style="margin-top:10px">Ответ не подтверждён: официального ключа не было, ответ подобран вручную. Сверьте его.</div>' : ''}
      ${q.explanation ? `<div class="hint">${ic('bulb')}<span>${esc(q.explanation)}</span></div>` : ''}</section>`).join('')}
    ${qs.length ? `<section class="card" style="text-align:center"><p class="muted" style="margin:0 0 12px">Разобрали все ответы? Теперь проверьте себя.</p><button class="btn gold" id="go">Пройти тест по ошибкам ${ic('right')}</button></section>` : '<p class="muted">Ошибок больше нет.</p>'}</div>`;
  $('#back').onclick = () => openSubject(sid);
  if ($('#go')) $('#go').onclick = () => startTest(sid, 'mistakes');
}
const vars = sid => [...new Set(DATA.questions.filter(q => q.subject === sid && q.variant).map(q => q.variant))];
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const d = n % 10; return n > 10 && n < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };

/* ---------- тест ---------- */
function startTest(sid, mode, variant) {
  const bank = DATA.questions.filter(q => q.subject === sid && !q.variant);
  const pool = mode === 'mistakes' ? mistakesOf(sid) : mode === 'variant' ? DATA.questions.filter(q => q.subject === sid && q.variant === variant) : bank.concat(DATA.questions.filter(q => q.subject === sid && q.variant));
  if (!pool.length) return toast('Нет вопросов');
  const qs = mode === 'variant' ? pool.slice().sort((x, y) => x.n - y.n) : shuffle(pool).slice(0, MAX_Q);
  const vl = mode === 'variant' && qs[0] ? String(qs[0].vlabel || variant) : '';
  S = { sid, mode, variant, vtitle: /^\d+$/.test(vl) ? 'вариант ' + vl : vl, qs, ans: qs.map(() => []), i: 0, start: Date.now(), finished: false };
  startTimer(); render(); window.scrollTo(0, 0);
}
function startTimer() {
  stopTimer();
  const t = $('#timer'), upd = () => { const s = ((S.end || Date.now()) - S.start) / 1000 | 0; t.innerHTML = `${ic('clock')}${String(s / 60 | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  upd(); tick = setInterval(upd, 1000);
}
function stopTimer() { clearInterval(tick); tick = null; }

function viewQuestion(el) {
  const q = S.qs[S.i], sel = S.ans[S.i], sd = subj(S.sid), multi = q.type === 'multiple';
  $('#title').textContent = sd.name + (S.mode === 'mistakes' ? ' · ошибки' : S.mode === 'variant' ? ' · ' + S.vtitle : '');
  el.innerHTML = `<div class="sub-${S.sid}">
    <div class="segs">${S.qs.map((_, k) => `<i class="${k === S.i ? 'cur' : S.ans[k].length ? 'done' : ''}"></i>`).join('')}</div>
    <section class="card qcard">
      <div class="row" style="justify-content:space-between"><span class="tag">${esc(q.topic)}</span><span class="pill">${S.i + 1} / ${S.qs.length}</span></div>
      ${mediaHtml(q)}
      <p class="qtext">${esc(q.q)}</p>
      <p class="muted" style="margin:0 0 2px">${multi ? 'Выберите все верные ответы' : 'Выберите один ответ'}</p>
      ${q.options.map((o, k) => `<button class="opt ${sel.includes(k) ? 'sel' : ''}" data-k="${k}" aria-pressed="${sel.includes(k)}"><span class="k">${sel.includes(k) ? ic('check') : LETTERS[k]}</span><span>${esc(o)}</span></button>`).join('')}
    </section>
    <div class="navs" id="navs">${S.qs.map((_, k) => `<button data-j="${k}" class="${S.ans[k].length ? 'done' : ''} ${k === S.i ? 'cur' : ''}" aria-label="Вопрос ${k + 1}">${k + 1}</button>`).join('')}</div>
    <div class="actionbar">
      <button class="btn ghost quit" id="quit" aria-label="Выйти">${ic('x')}</button>
      <button class="btn sec" id="prev" ${S.i ? '' : 'disabled'}>${ic('left')} Назад</button>
      ${S.i < S.qs.length - 1 ? `<button class="btn" id="next">Далее ${ic('right')}</button>` : `<button class="btn gold" id="fin">Завершить ${ic('check')}</button>`}
    </div></div>`;
  const cur = el.querySelector('.navs .cur'); if (cur) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
  el.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    const k = +b.dataset.k;
    S.ans[S.i] = multi ? (sel.includes(k) ? sel.filter(x => x !== k) : [...sel, k].sort()) : [k];
    render();
  });
  el.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { S.i = +b.dataset.j; render(); window.scrollTo(0, 0); });
  $('#prev').onclick = () => { S.i--; render(); window.scrollTo(0, 0); };
  if ($('#next')) $('#next').onclick = () => { S.i++; render(); window.scrollTo(0, 0); };
  if ($('#fin')) $('#fin').onclick = () => {
    const left = S.ans.filter(a => !a.length).length;
    if (left && !confirmStep($('#fin'), `Без ответа: ${left}. Завершить?`)) return;
    finish();
  };
  $('#quit').onclick = () => { if (confirmStep($('#quit'), 'Выйти без сохранения? Нажмите ещё раз')) openSubject(S.sid); };
}
// подтверждение двойным нажатием (confirm() может быть недоступен в установленном приложении)
function confirmStep(btn, msg) {
  if (btn._armed) return true;
  btn._armed = true; toast(msg); setTimeout(() => btn._armed = false, 3000); return false;
}

function finish() {
  S.end = Date.now(); S.finished = true; stopTimer();
  const mist = store.get('mistakes', {}), topics = store.get('topics', {});
  let got = 0, max = 0;
  S.res = S.qs.map((q, i) => {
    const r = score(q, S.ans[i]); got += r.got; max += r.max;
    const full = r.got === r.max, tk = q.subject + '|' + q.topic;
    topics[tk] = topics[tk] || { ok: 0, total: 0 };
    topics[tk].total++; if (full) topics[tk].ok++;
    if (!full) mist[q.id] = { streak: 0 };
    else if (mist[q.id] && ++mist[q.id].streak >= 2) delete mist[q.id];
    return { ...r, full };
  });
  S.got = got; S.max = max;
  const h = store.get('history', []);
  h.push({ t: Date.now(), subject: S.sid, mode: S.mode, variant: S.variant, vl: S.vtitle, got, max, n: S.qs.length, secs: (S.end - S.start) / 1000 | 0 });
  store.set('history', h.slice(-200)); store.set('mistakes', mist); store.set('topics', topics);
  render(); window.scrollTo(0, 0);
}

function viewResult(el) {
  const p = pct(S.got, S.max), wrong = S.res.filter(r => !r.full).length, secs = (S.end - S.start) / 1000 | 0;
  const msg = p >= 85 ? 'Отличный результат' : p >= 70 ? 'Хорошо, чуть-чуть до отличного' : p >= 50 ? 'Есть над чем поработать' : 'Разберём ошибки и повторим';
  const col = p >= 70 ? 'var(--ok)' : p >= 50 ? 'var(--gold)' : 'var(--bad)';
  $('#title').textContent = 'Результат';
  el.innerHTML = `<div class="stack sub-${S.sid}">
    <section class="card result">
      <span class="eyebrow">${esc(subj(S.sid).name)}${S.mode === 'mistakes' ? ' · работа над ошибками' : S.mode === 'variant' ? ' · ' + S.vtitle : ''}</span>
      <div class="bigring">${ring(p / 100, col, 'var(--surface2)', 8)}<div class="c"><b>${S.got}/${S.max}</b><span>${p}%</span></div></div>
      <h2>${msg}</h2>
      <p class="muted" style="margin:0">Ошибок: ${wrong} · Время: ${String(secs / 60 | 0).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}</p>
      <div class="row" style="justify-content:center;margin-top:8px">
        ${wrong ? `<button class="btn" id="retry">${ic('bulb')} Разобрать ошибки</button>` : ''}
        <button class="btn sec" id="again">Новый тест</button><button class="btn ghost" id="home">К предмету</button>
      </div>
    </section>
    <h3 style="font-size:15px;margin-top:6px">Разбор</h3>
    ${S.qs.map((q, i) => {
      const r = S.res[i], sel = S.ans[i], cls = r.full ? '' : r.got ? 'half' : 'bad';
      return `<details class="rv ${cls}" ${r.full ? '' : 'open'}><summary><span class="st">${ic(r.full ? 'check' : r.got ? 'half' : 'x')}</span><span class="q">${i + 1}. ${esc(q.q)}</span><span class="chev">${ic('chev')}</span></summary>
        <div class="body">${mediaHtml(q)}
        ${q.options.map((o, k) => {
          const a = q.answer.includes(k), s = sel.includes(k);
          return `<div class="opt static ${a ? 'ok' : s ? 'no' : ''}"><span class="k">${a ? ic('check') : s ? ic('x') : LETTERS[k]}</span><span>${esc(o)}${s ? ' <i class="muted">(ваш ответ)</i>' : ''}</span></div>`;
        }).join('')}
        ${q.unverified ? '<div class="status warn" style="margin-top:10px">Ответ не подтверждён: официального ключа не было, ответ подобран вручную. Сверьте его.</div>' : ''}
        ${q.explanation ? `<div class="hint">${ic('bulb')}<span>${esc(q.explanation)}</span></div>` : ''}</div></details>`;
    }).join('')}</div>`;
  $('#home').onclick = () => openSubject(S.sid);
  $('#again').onclick = () => startTest(S.sid, S.mode === 'variant' ? 'variant' : 'exam', S.variant);
  if ($('#retry')) $('#retry').onclick = () => openReview(S.sid);
}

/* ---------- прогресс ---------- */
const SUBJ_SHORT = { history: 'История', geography: 'География', math: 'Математика' };
function viewStats(el) {
  const h = store.get('history', []), topics = store.get('topics', {});
  const total = h.reduce((s, x) => s + (x.n || 0), 0), avg = pct(h.reduce((s, x) => s + x.got, 0), h.reduce((s, x) => s + x.max, 0));
  const best = h.reduce((m, x) => Math.max(m, pct(x.got, x.max)), 0), { streak } = streakInfo();
  const weak = Object.entries(topics).map(([k, v]) => ({ s: k.split('|')[0], t: k.split('|')[1], ...v, p: v.ok / v.total })).sort((a, b) => a.p - b.p || b.total - a.total).slice(0, 8);
  const last = h.slice(-20);
  el.innerHTML = `<div class="stack">
    <div class="tiles">
      <div class="tile"><b>${total}</b><span>вопросов решено</span></div>
      <div class="tile"><b>${h.length ? avg + '%' : '—'}</b><span>средний результат</span></div>
      <div class="tile"><b>${h.length ? best + '%' : '—'}</b><span>лучший тест</span></div>
      <div class="tile"><b>${streak}</b><span>${plural(streak, 'день', 'дня', 'дней')} подряд</span></div>
    </div>
    <section class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><h3 style="font-size:15px">Результаты тестов</h3>
        <div class="seg" role="tablist"><button class="${chartView === 'chart' ? 'on' : ''}" data-v="chart">График</button><button class="${chartView === 'table' ? 'on' : ''}" data-v="table">Таблица</button></div></div>
      ${last.length ? (chartView === 'chart' ? `<div class="chartbox" id="cb">${lineChart(last)}</div>${legend(last)}` : tableView(last)) : '<p class="muted">Пройдите первый тест, и здесь появится динамика по предметам.</p>'}
    </section>
    <section class="card"><h3 style="font-size:15px;margin-bottom:6px">Освоение тем</h3>
      <p class="muted" style="margin:0 0 6px">Доля верных ответов. Сверху — темы, где вы чаще ошибаетесь.</p>
      ${weak.length ? weak.map(r => `<div class="hbar sub-${r.s}"><span class="t" title="${esc(r.t)}">${esc(r.t)}</span><span class="track"><i style="width:${Math.max(r.p * 100, 2)}%"></i></span><em>${Math.round(r.p * 100)}%</em></div>`).join('') : '<p class="muted">Данных пока нет.</p>'}
    </section>
    <button class="btn bad" id="reset">Сбросить прогресс</button></div>`;
  el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { chartView = b.dataset.v; render(); });
  $('#reset').onclick = () => { if (!confirmStep($('#reset'), 'Удалить историю и ошибки? Нажмите ещё раз')) return; store.set('history', []); store.set('mistakes', {}); store.set('topics', {}); render(); };
  if ($('#cb')) wireTip(last);
}
const legend = last => `<div class="legend">${[...new Set(last.map(x => x.subject))].map(s => `<span class="sub-${s}"><i></i>${SUBJ_SHORT[s] || s}</span>`).join('')}</div>`;
function tableView(last) {
  return `<div class="scroll"><table class="t"><thead><tr><th>Дата</th><th>Предмет</th><th>Баллы</th><th>%</th></tr></thead><tbody>${last.slice().reverse().map(x =>
    `<tr><td>${new Date(x.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</td><td>${SUBJ_SHORT[x.subject] || x.subject}${x.mode === 'mistakes' ? ' (ошибки)' : x.mode === 'variant' ? ' (' + (x.vl || x.variant) + ')' : ''}</td><td>${x.got}/${x.max}</td><td>${pct(x.got, x.max)}%</td></tr>`).join('')}</tbody></table></div>`;
}
const CH = { w: 640, h: 250, l: 34, r: 14, t: 14, b: 26 };
const cx = (i, n) => CH.l + (n < 2 ? (CH.w - CH.l - CH.r) / 2 : i * (CH.w - CH.l - CH.r) / (n - 1));
const cy = v => CH.t + (1 - v / 100) * (CH.h - CH.t - CH.b);
function lineChart(last) {
  const n = last.length, subs = [...new Set(last.map(x => x.subject))];
  let g = [0, 50, 100].map(v => `<line class="grid" x1="${CH.l}" x2="${CH.w - CH.r}" y1="${cy(v)}" y2="${cy(v)}"/><text x="${CH.l - 8}" y="${cy(v) + 4}" text-anchor="end">${v}%</text>`).join('');
  const dates = last.map((x, i) => [i, new Date(x.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })]);
  const stepX = Math.max(1, Math.ceil(n / 6));
  g += dates.filter(([i]) => i % stepX === 0).map(([i, d]) => `<text x="${cx(i, n)}" y="${CH.h - 6}" text-anchor="middle">${d}</text>`).join('');
  const series = subs.map(s => {
    const pts = last.map((x, i) => x.subject === s ? [cx(i, n), cy(pct(x.got, x.max)), i] : null).filter(Boolean);
    const col = `var(--s-${s === 'history' ? 'hist' : s === 'geography' ? 'geo' : 'math'})`;
    return `<g><polyline fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}"/>` +
      pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="${col}" stroke="var(--surface)" stroke-width="2"/>`).join('') + '</g>';
  }).join('');
  return `<svg viewBox="0 0 ${CH.w} ${CH.h}" role="img" aria-label="График результатов по тестам">${g}${series}<line id="xh" class="grid" y1="${CH.t}" y2="${CH.h - CH.b}" stroke-dasharray="3 3" visibility="hidden"/><rect id="hit" x="${CH.l - 10}" y="0" width="${CH.w - CH.l - CH.r + 20}" height="${CH.h}" fill="transparent"/></svg><div class="tip" id="tip" hidden></div>`;
}
function wireTip(last) {
  const cb = $('#cb'), svg = cb.querySelector('svg'), tip = $('#tip'), xh = $('#xh'), n = last.length;
  const move = e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * CH.w;
    let bi = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = Math.abs(cx(i, n) - x); if (d < bd) { bd = d; bi = i; } }
    const a = last[bi], p = pct(a.got, a.max);
    xh.setAttribute('x1', cx(bi, n)); xh.setAttribute('x2', cx(bi, n)); xh.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.style.left = (cx(bi, n) / CH.w * r.width) + 'px'; tip.style.top = (cy(p) / CH.h * r.height) + 'px';
    tip.innerHTML = `<b>${SUBJ_SHORT[a.subject] || a.subject}</b>${a.mode === 'mistakes' ? ' · ошибки' : ''}<br>${a.got}/${a.max} · ${p}%<br>${new Date(a.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`;
  };
  const hide = () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); };
  const hit = $('#hit'); hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move); hit.addEventListener('pointerleave', hide);
}

/* ---------- напоминания ---------- */
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const rem = () => ({ enabled: false, times: ['19:00'], days: [1, 2, 3, 4, 5, 6, 7], push: false, ...store.get('reminders', {}) });
const MSG = { title: 'ЕНТ Тренер', body: 'Пора заниматься! Реши тест и разбери ошибки.' };

function viewRemind(el) {
  const r = rem(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
  let times = r.times.slice(), days = r.days.slice();
  const status = !r.enabled ? ['', 'Напоминания выключены.'] : r.push ? ['ok', `${ic('check')}<span>Включено. Уведомления приходят с сервера, даже когда приложение закрыто.</span>`] : ['warn', '<span>Включено локально: уведомление придёт, пока приложение открыто. Чтобы получать push при закрытом приложении, нужен сервер (см. README).</span>'];
  el.innerHTML = `<div class="stack">
    <section class="card">
      <h3 style="font-size:16px">Время занятий</h3>
      <p class="muted" style="margin:6px 0 12px">Укажите, когда прислать напоминание. Можно до четырёх раз в день.</p>
      <div id="times" class="stack" style="gap:8px">${times.map((t, i) => `<div class="row"><input type="time" id="t${i}" value="${t}" data-t="${i}" aria-label="Время ${i + 1}">${times.length > 1 ? `<button class="btn bad" data-rm="${i}" aria-label="Удалить время">${ic('x')}</button>` : ''}</div>`).join('')}</div>
      ${times.length < 4 ? `<button class="btn sec" id="addt" style="margin-top:10px">${ic('plus')} Добавить время</button>` : ''}
      <h3 style="font-size:14px;margin:18px 0 8px">Дни недели</h3>
      <div class="row" style="gap:6px">${DAYS.map((d, i) => `<button class="chip ${days.includes(i + 1) ? 'on' : ''}" data-d="${i + 1}" aria-pressed="${days.includes(i + 1)}">${d}</button>`).join('')}</div>
      <div class="row" style="margin-top:18px"><button class="btn" id="save">${r.enabled ? 'Сохранить' : 'Включить напоминания'}</button>
        ${r.enabled ? `<button class="btn sec" id="test">Проверить</button><button class="btn bad" id="off">Выключить</button>` : ''}</div>
      <div class="status ${status[0]}" style="margin-top:14px">${status[1]}</div>
      <p class="muted" style="margin:8px 0 0">Разрешение браузера: ${perm === 'granted' ? 'выдано' : perm === 'denied' ? 'запрещено (измените в настройках сайта)' : perm === 'default' ? 'ещё не запрошено' : 'не поддерживается'}.</p>
    </section>
    <section class="card"><h3 style="font-size:16px">Дата ЕНТ</h3>
      <p class="muted" style="margin:6px 0 12px">Покажем обратный отсчёт на главной.</p>
      <input type="date" id="exam" value="${store.get('examDate', '')}"></section>
    <section class="card"><h3 style="font-size:16px">Как получать на телефоне</h3>
      <p class="muted" style="margin:8px 0 0"><b>Android (Chrome):</b> меню ⋮ → «Установить приложение», затем включите напоминания.<br>
      <b>iPhone (Safari, iOS 16.4+):</b> «Поделиться» → «На экран Домой», откройте иконку и включите напоминания. В обычной вкладке Safari push не работает.<br>
      <b>Компьютер:</b> значок установки в адресной строке Chrome или Edge.</p></section></div>`;
  const keep = () => store.set('reminders', { ...r, times, days });
  el.querySelectorAll('[data-t]').forEach(i => i.onchange = () => times[+i.dataset.t] = i.value);
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { times.splice(+b.dataset.rm, 1); keep(); render(); });
  if ($('#addt')) $('#addt').onclick = () => { times.push('20:00'); keep(); render(); };
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const d = +b.dataset.d; days = days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort(); b.classList.toggle('on'); b.setAttribute('aria-pressed', days.includes(d)); });
  $('#exam').onchange = e => { store.set('examDate', e.target.value); toast('Дата сохранена'); };
  $('#save').onclick = async () => {
    times = times.filter(Boolean);
    if (!times.length || !days.length) return toast('Выберите время и дни');
    const res = await enableReminders(times, days);
    toast(res.push ? 'Напоминания включены' : res.msg); render();
  };
  if ($('#off')) $('#off').onclick = async () => { await disableReminders(); toast('Выключено'); render(); };
  if ($('#test')) $('#test').onclick = async () => {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub && rem().push) {
      const ok = await fetch('api/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).then(r => r.ok).catch(() => false);
      return toast(ok ? 'Отправлено, ждите уведомление' : 'Сервер не ответил');
    }
    reg.showNotification(MSG.title, { body: MSG.body, icon: 'icons/icon-192.png' });
  };
}
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function enableReminders(times, days) {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return { msg: 'Этот браузер не поддерживает уведомления' };
  if (await Notification.requestPermission() !== 'granted') return { msg: 'Разрешите уведомления в настройках браузера' };
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let push = false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const key = await fetch('api/vapid').then(r => r.ok ? r.text() : Promise.reject());
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key.trim()) });
    push = await fetch('api/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub, times, days, tz, ...MSG }) }).then(r => r.ok);
  } catch { /* сервер не подключен — локальный режим */ }
  store.set('reminders', { enabled: true, times, days, push });
  return { push, msg: 'Включено локально. Без сервера push при закрытом приложении не придёт' };
}
async function disableReminders() {
  store.set('reminders', { ...rem(), enabled: false, push: false });
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { await fetch('api/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {}); await sub.unsubscribe(); }
  } catch {}
}
setInterval(async () => { // запасной вариант без сервера: пока приложение открыто
  const r = rem(); if (!r.enabled || r.push || !('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Date(), hm = n.toTimeString().slice(0, 5), d = n.getDay() || 7, key = n.toDateString() + hm;
  if (!r.times.includes(hm) || !r.days.includes(d) || store.get('lastFired') === key) return;
  store.set('lastFired', key);
  (await navigator.serviceWorker.ready).showNotification(MSG.title, { body: MSG.body, icon: 'icons/icon-192.png' });
}, 20000);

/* ---------- импорт вопросов ---------- */
function viewBank(el) {
  const custom = store.get('custom', []);
  el.innerHTML = `<div class="stack">
    <section class="card"><h3 style="font-size:16px">Добавить задания из пробных ЕНТ</h3>
      <p class="muted" style="margin:6px 0 12px">В базе ${DATA.questions.length} вопросов, добавлено вами: ${custom.length}. Вставьте JSON в формате ниже. Claude может перевести задания пробного ЕНТ в этот формат.</p>
      <textarea id="json" aria-label="JSON с вопросами" placeholder='[{"id":"h101","subject":"history","topic":"Тема","q":"Текст вопроса","options":["A","B","C","D"],"answer":[1],"explanation":"Почему"}]'></textarea>
      <div class="row" style="margin-top:12px"><button class="btn" id="imp">Импортировать</button>${custom.length ? '<button class="btn bad" id="clr">Удалить свои</button>' : ''}</div></section>
    <section class="card"><details class="fmt"><summary>Формат вопроса</summary><pre>{
 "id": "уникальный id",
 "subject": "history | geography | math",
 "topic": "тема (для статистики)",
 "context": "текст-источник (необязательно)",
 "q": "вопрос",
 "options": ["вариант 1", "вариант 2", ...],
 "answer": [индексы верных, с нуля],
 "explanation": "пояснение"
}</pre></details></section></div>`;
  $('#imp').onclick = () => {
    try {
      const arr = JSON.parse($('#json').value), ok = [], sids = DATA.subjects.map(s => s.id);
      for (const q of (Array.isArray(arr) ? arr : arr.questions || [])) {
        if (!q.id || !sids.includes(q.subject) || !q.q || !Array.isArray(q.options) || q.options.length < 2 || !Array.isArray(q.answer) || !q.answer.length || q.answer.some(a => !(a in q.options))) throw new Error('Неверный вопрос: ' + JSON.stringify(q).slice(0, 80));
        q.type = q.answer.length > 1 ? 'multiple' : 'single'; q.topic = q.topic || 'Без темы'; ok.push(q);
      }
      const map = new Map(custom.map(q => [q.id, q])); ok.forEach(q => map.set(q.id, q));
      store.set('custom', [...map.values()]); toast(`Импортировано: ${ok.length}`); loadData().then(render);
    } catch (e) { toast(e.message); }
  };
  if ($('#clr')) $('#clr').onclick = () => { if (!confirmStep($('#clr'), 'Удалить свои вопросы? Нажмите ещё раз')) return; store.set('custom', []); loadData().then(render); };
}

/* ---------- старт ---------- */
// запрет масштабирования щипком (iOS) и фиксация вертикальной ориентации, где браузер позволяет
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault()));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(() => {}); } catch {}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
loadData().then(render).catch(() => { $('#app').innerHTML = '<div class="card">Не удалось загрузить вопросы. Проверьте соединение.</div>'; });
