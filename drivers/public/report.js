const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const num = (n) => n.toLocaleString('he-IL');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* not kept */ } },
};
let code = store.get('reportCode'), days = '30', people = null, requests = [], feedback = [], last = null, view = 'report';

let lang = TEXT[store.get('reportLang')] ? store.get('reportLang') : 'he';
let t = TEXT[lang];

const areaName = (id) => (REGIONS[id] || TOWNS.find((x) => x.he === id))?.[lang] || id;
const townName = (id) => (REGIONS[id] ? t.region(areaName(id)) : areaName(id));
const nameOf = (d) => (lang === 'ar' && d.nameAr) || d.name;
const onSite = () => people.filter((d) => !d.hidden);
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), lang);
const dateOf = (at) => new Date(at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
const known = (id) => REGIONS[id] || TOWNS.some((x) => x.he === id);

function table(heads, rows) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col', textContent: h })))),
    el('tbody', {}, ...rows.map(([first, ...rest]) => el('tr', {}, el('th', { scope: 'row' }, first),
      ...rest.map((v) => el('td', {}, typeof v === 'number' ? num(v) : v))))));
}
const average = (stars) => Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10;
const empty = () => el('p', { className: 'empty', textContent: t.noData });

const DAY = 86400_000;
const short = (s) => `${+s.slice(8)}.${+s.slice(5, 7)}`;
function daily(r) {
  if (!r.daily.length) return empty();
  // every day gets a place, including the ones nobody came
  const by = new Map(r.daily.map((d) => [d.date, d])), all = [];
  const end = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()) + 'T00:00Z');
  for (let d = new Date(r.since + 'T00:00Z'); d <= end; d = new Date(+d + DAY)) {
    const date = d.toISOString().slice(0, 10);
    all.push(by.get(date) || { date, visits: 0, users: 0, contacts: 0 });
  }
  let bars = all.map((d) => ({ label: short(d.date), text: t.day(short(d.date), num(d.visits), num(d.users), num(d.contacts)), visits: d.visits }));
  if (all.length > 62) { // days would be too thin to see or tap: weeks, counted back from today
    bars = [];
    for (let i = all.length; i > 0; i -= 7) {
      const week = all.slice(Math.max(0, i - 7), i), sum = (k) => week.reduce((n, d) => n + d[k], 0);
      const label = `${short(week[0].date)}–${short(week.at(-1).date)}`;
      bars.unshift({ label, text: t.week(label, num(sum('visits')), num(sum('contacts'))), visits: sum('visits') });
    }
  }
  const max = Math.max(1, ...bars.map((d) => d.visits));
  const readout = el('p', { className: 'readout' });
  // one control for the whole chart: single days are too narrow for a finger
  const chart = el('div', { className: 'days', tabIndex: 0 }, ...bars.map((d) =>
    el('span', {}, el('i', { style: `height:${d.visits ? Math.max(3, (d.visits / max) * 100) : 0}%` }))));
  let at;
  const say = (i) => {
    at = Math.min(bars.length - 1, Math.max(0, i));
    [...chart.children].forEach((bar, n) => bar.classList.toggle('on', n === at));
    readout.textContent = bars[at].text;
    chart.setAttribute('aria-valuenow', at + 1);
    chart.setAttribute('aria-valuetext', bars[at].text);
  };
  for (const [k, v] of [['role', 'slider'], ['aria-label', t.daily], ['aria-valuemin', 1], ['aria-valuemax', bars.length]]) chart.setAttribute(k, v);
  chart.onpointermove = chart.onpointerdown = (e) => { // the first day is on the right
    const box = chart.getBoundingClientRect();
    say(Math.floor(((box.right - e.clientX) / box.width) * bars.length));
  };
  chart.onkeydown = (e) => {
    const to = { ArrowLeft: at + 1, ArrowUp: at + 1, ArrowRight: at - 1, ArrowDown: at - 1, Home: 0, End: bars.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    say(to);
  };
  say(bars.length - 1);
  return el('div', {}, readout, chart, el('div', { className: 'ends' },
    el('span', { textContent: bars[0].label }), el('span', { textContent: bars.length > 1 ? bars.at(-1).label : '' })));
}

/* What someone should act on, whatever period is chosen, except for the searched towns */
function showTodo(noDriver) {
  const recent = new Date(Date.now() - 30 * DAY).toISOString();
  const low = feedback.filter((f) => f.stars <= 2 && f.at > recent).length;
  const noAr = onSite().filter((d) => !d.nameAr).length;
  const items = [
    requests.length && [t.todo.requests(requests.length), 'requests'],
    low && [t.todo.low(low), 'feedback'],
    noDriver.length && [t.todo.noDriver(listOf(noDriver.slice(0, 5).map((x) => townName(x.target))), Math.max(0, noDriver.length - 5))],
    noAr && [t.todo.noAr(noAr), 'manage'],
  ].filter(Boolean);
  $('todo').hidden = !items.length;
  $('todo-list').replaceChildren(...items.map(([text, tab]) => el('li', {}, el('span', { textContent: text }),
    ...(tab ? [el('button', { type: 'button', textContent: t.todo.go[tab], onclick: () => { setView(tab); scrollTo(0, 0); $('tabs').querySelector(`[value=${tab}]`).focus(); } })] : []))));
}

let allTowns = false;
function showTowns(towns, everyone) {
  if (!towns.length) return $('towns').replaceChildren(empty());
  const top = towns[0].count, some = allTowns ? towns : towns.slice(0, 10);
  $('towns').replaceChildren(table(t.townHeads, some.map((x) => [townName(x.target),
    el('span', { className: 'meter' }, el('i', { style: `width:calc((100% - 44px) * ${x.count / top})` }), el('b', { textContent: num(x.count) })),
    x.people, x.reach || el('strong', { className: 'none', textContent: t.nobody })])),
  ...(everyone ? [el('p', { className: 'hint', textContent: t.everyone(everyone.count) })] : []),
  ...(towns.length > 10 ? [el('button', { type: 'button', className: 'more', textContent: allTowns ? t.fewer : t.allTowns(towns.length),
    onclick() { allTowns = !allTowns; showTowns(towns, everyone); $('towns').querySelector('.more').focus(); } })] : []));
}

function show(r) {
  last = r;
  const was = r.previous;
  const tiles = [['users', r.users, was?.users], ['visits', r.visits, was?.visits], ['call', r.totals.call, was?.totals.call], ['whatsapp', r.totals.whatsapp, was?.totals.whatsapp]];
  $('tiles').replaceChildren(...tiles.map(([k, v, before]) => el('div', {}, el('dt', { textContent: t.tiles[k] }), el('dd', { textContent: num(v) }),
    ...(was ? [el('dd', { className: 'was', textContent: t.before(num(before)) })] : []))));

  const share = (n) => (r.users ? Math.min(100, Math.round((n / r.users) * 100)) : 0);
  $('funnel').replaceChildren(...[['entered', r.users], ['revealed', r.revealed], ['contacted', r.contacted]].map(([k, n], i) => el('li', {},
    el('span', { textContent: t.funnel[k] }), el('b', { textContent: num(n) }), el('small', { textContent: i && r.users ? t.ofPeople(share(n)) : '' }),
    el('i', { style: `width:${n ? Math.max(1, i ? share(n) : 100) : 0}%` }))));
  $('daily').replaceChildren(daily(r));

  const towns = r.towns.filter((x) => x.target !== 'all' && known(x.target)).map((x) => ({ ...x,
    reach: driversFor(onSite(), REGIONS[x.target] ? { region: x.target } : TOWNS.find((y) => y.he === x.target)).length }));
  showTowns(towns, r.towns.find((x) => x.target === 'all'));
  showTodo(towns.filter((x) => !x.reach));

  // drivers nobody opened are listed too: a zero is worth seeing
  const none = { reveal: 0, call: 0, whatsapp: 0, people: 0 };
  const rows = people.map((d) => ({ name: d.hidden ? `${nameOf(d)} (${t.hidden})` : nameOf(d), stars: feedback.filter((f) => f.driver === d.id).map((f) => f.stars), ...none, ...r.drivers[d.id] }));
  rows.sort((a, b) => b.call + b.whatsapp - a.call - a.whatsapp || b.reveal - a.reveal);
  const gone = Object.entries(r.drivers).filter(([id]) => !people.some((d) => d.id === id));
  if (gone.length) rows.push(gone.reduce((sum, [, d]) => { for (const k in none) sum[k] += d[k]; return sum; }, { name: t.removed, stars: [], ...none }));
  $('drivers').replaceChildren(table(t.driverHeads, rows.map((d) => [d.name, d.reveal,
    el('span', {}, num(d.call + d.whatsapp), ...(d.call + d.whatsapp ? [el('small', { textContent: t.split(d.call, d.whatsapp) })] : [])), d.people,
    d.stars.length ? el('span', {}, `${average(d.stars)} ★`, el('small', { textContent: t.opinions(d.stars.length) })) : '–'])));
  $('updated').textContent = t.updated(new Date(r.updated).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }));
}

function askCode(message = '') {
  $('login').hidden = false;
  for (const id of ['tabs', 'report', 'manage', 'requests', 'feedback']) $(id).hidden = true;
  $('error').textContent = message;
  $('code').focus();
}

async function load() {
  if (!code) return askCode();
  document.querySelectorAll('.period button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === days)));
  try {
    const asked = days;
    const res = await fetch(`/api/report?days=${days}`, { headers: { Authorization: `Bearer ${code}` } });
    if (res.status === 401) { code = null; store.set('reportCode', null); return askCode(t.wrongCode); }
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    const mine = { headers: { Authorization: `Bearer ${code}` } };
    const [list, waiting, opinions] = await Promise.all([fetch('/api/manage', mine), fetch('/api/requests', mine), fetch('/api/feedback-list', mine)]);
    if (!list.ok || !waiting.ok || !opinions.ok) throw new Error('lists');
    people = await list.json();
    requests = await waiting.json();
    feedback = await opinions.json();
    if (asked !== days) return; // a later choice is already on its way
    store.set('reportCode', code);
    $('login').hidden = true; $('tabs').hidden = false;
    last = data;
    showAll(); setView(view);
  } catch { askCode(t.loadFailed); }
}

function showAll() { show(last); showList(); showRequests(); showFeedback(); }

function applyLanguage() {
  t = TEXT[lang];
  const other = lang === 'he' ? 'ar' : 'he';
  document.documentElement.lang = lang;
  document.title = t.title;
  document.querySelector('header img').alt = t.brand;
  document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t[n.dataset.t]; });
  $('period').setAttribute('aria-label', t.period);
  Object.assign($('lang'), { lang: other, textContent: TEXT[other].langName, onclick() { lang = other; store.set('reportLang', lang); applyLanguage(); } });
  for (const id of ['error', 'done', 'requests-done', 'feedback-done']) $(id).textContent = ''; // said in the other language
  if (last) showAll();
}

$('login').addEventListener('submit', (e) => { e.preventDefault(); code = $('code').value.trim(); load(); });
$('logout').onclick = () => { code = null; store.set('reportCode', null); $('code').value = ''; askCode(); };
document.querySelectorAll('.period button').forEach((b) => { b.onclick = () => { days = b.value; load(); }; });

/* ---- editing the drivers ---- */
function setView(v) {
  view = v;
  for (const id of ['report', 'manage', 'requests', 'feedback']) $(id).hidden = id !== v;
  document.querySelectorAll('#tabs [value]').forEach((b) => { if (b.value) b.setAttribute('aria-pressed', String(b.value === v)); });
}
document.querySelectorAll('#tabs button[value]').forEach((b) => { if (b.value) b.onclick = () => { $('done').textContent = $('requests-done').textContent = $('feedback-done').textContent = ''; setView(b.value); }; });

const listOf = (words) => words.join(lang === 'ar' ? '، ' : ', ');
const details = (d) => `${t[d.vehicle]} · ${listOf(d.areas.map(areaName))}${d.sizes ? ` · ${t.carries}: ${listOf(d.sizes.map((s) => t[s]))}` : ''}`;
const emailLine = (d) => (d.email ? [el('p', {}, el('a', { href: `mailto:${encodeURIComponent(d.email)}`, dir: 'ltr', textContent: d.email }))] : []);
function showList() {
  const away = people.length - onSite().length;
  $('total').textContent = t.total(onSite().length) + (away ? ` · ${t.away(away)}` : '');
  $('list').replaceChildren(...[...people].sort(byName).map((d) => {
    const edit = el('button', { type: 'button', textContent: t.edit, onclick: () => openEditor(d) });
    edit.setAttribute('aria-label', t.editOf(nameOf(d)));
    const toggle = el('button', { type: 'button', textContent: d.hidden ? t.unhide : t.hide, onclick: () => setHidden(d, !d.hidden) });
    toggle.setAttribute('aria-label', d.hidden ? t.unhideOf(nameOf(d)) : t.hideOf(nameOf(d)));
    toggle.dataset.toggle = d.id;
    return el('li', { className: d.hidden ? 'away' : '' }, el('div', {},
      ...(d.hidden ? [el('p', { className: 'badge', textContent: t.hidden })] : []),
      el('h3', {}, nameOf(d), d.nameAr ? el('span', { lang: lang === 'ar' ? 'he' : 'ar', textContent: lang === 'ar' ? d.name : d.nameAr }) : el('em', { textContent: t.noArabic })),
      el('p', {}, el('bdi', { dir: 'ltr', textContent: d.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3') }), ` · ${areaName(d.home)}`),
      ...emailLine(d),
      el('p', { textContent: details(d) })), el('div', { className: 'buttons' }, edit, toggle));
  }));
}

// a break: off the site at once, everything about her is kept. Sends only this, so it never undoes someone else's edit
async function setHidden(d, hidden) {
  const buttons = $('list').querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  $('done').textContent = '';
  try {
    const res = await fetch('/api/manage', { method: 'PUT', headers: { Authorization: `Bearer ${code}` }, body: JSON.stringify({ id: d.id, hidden }) });
    if (!res.ok) throw new Error(res.status);
    people = await res.json();
    showAll();
    $('done').textContent = hidden ? t.hiddenDone(nameOf(d)) : t.unhiddenDone(nameOf(d));
    $('list').querySelector(`[data-toggle="${d.id}"]`)?.focus({ preventScroll: true });
  } catch (error) {
    buttons.forEach((b) => { b.disabled = false; });
    // not in the line above the list, which may be out of sight
    alert({ 401: t.problems.code, 404: t.problems.gone }[error.message] || t.problems.failed);
  }
}

/* ---- requests to join ---- */
const isArabic = (s) => /[\u0600-\u06FF]/.test(s);
function showRequests() {
  $('waiting').textContent = requests.length || '';
  $('request-list').replaceChildren(...(requests.length ? requests.map((r) => {
    const twin = people.find((d) => d.phone === r.phone);
    const review = el('button', { type: 'button', className: 'main', textContent: t.review, onclick: () => openEditor(null, r) });
    review.setAttribute('aria-label', t.reviewOf(r.name));
    const drop = el('button', { type: 'button', textContent: t.reject, onclick: () => reject(r) });
    drop.setAttribute('aria-label', t.rejectOf(r.name));
    return el('li', {}, el('div', {}, el('h3', { textContent: r.name }),
      el('p', {}, el('a', { href: `tel:${r.phone}`, dir: 'ltr', textContent: r.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3') }), ` · ${areaName(r.home)}`),
      ...emailLine(r),
      el('p', { textContent: details(r) }),
      el('p', { textContent: t.sent(dateOf(r.at)) }),
      ...(twin ? [el('p', { className: 'warn', textContent: t.twin(nameOf(twin)) })] : [])),
    el('div', { className: 'buttons' }, review, drop));
  }) : [el('li', { className: 'empty', textContent: t.noRequests })]));
}

async function reject(r) {
  if (!confirm(t.sureReject(r.name))) return;
  try {
    const res = await fetch('/api/requests', { method: 'DELETE', headers: { Authorization: `Bearer ${code}` }, body: JSON.stringify({ id: r.id }) });
    if (!res.ok) throw new Error(res.status);
    requests = await res.json();
    showAll();
    $('requests-done').textContent = t.rejected(r.name);
  } catch { $('requests-done').textContent = t.notRejected; }
}

/* ---- feedback: private, for the initiative only ---- */
const driverName = (id) => { const d = people.find((x) => x.id === id); return d ? nameOf(d) : t.removedOne; };
const starsText = (n) => el('span', { className: 'stars', role: 'img', ariaLabel: t.stars(n), textContent: '★'.repeat(n) + '☆'.repeat(5 - n) });
function showFeedback() {
  const by = new Map();
  for (const f of feedback) by.set(f.driver, [...(by.get(f.driver) || []), f.stars]);
  const rows = [...by].map(([id, s]) => [driverName(id), average(s), s.length]).sort((a, b) => a[1] - b[1]);
  $('averages').replaceChildren(...(rows.length ? [table(t.averageHeads, rows)] : []));
  $('feedback-list').replaceChildren(...(feedback.length ? feedback.map((f) => {
    const drop = el('button', { type: 'button', textContent: t.drop, onclick: () => dropFeedback(f) });
    drop.setAttribute('aria-label', t.dropOf(driverName(f.driver)));
    return el('li', {}, el('div', {}, el('h3', {}, driverName(f.driver), starsText(f.stars)),
      ...(f.text ? [el('p', { className: 'said', dir: 'auto', textContent: f.text })] : []),
      el('p', { textContent: dateOf(f.at) })), drop);
  }) : [el('li', { className: 'empty', textContent: t.noFeedback })]));
}

async function dropFeedback(f) {
  if (!confirm(t.sureDrop(driverName(f.driver)))) return;
  try {
    const res = await fetch('/api/feedback-list', { method: 'DELETE', headers: { Authorization: `Bearer ${code}` }, body: JSON.stringify({ id: f.id }) });
    if (!res.ok) throw new Error(res.status);
    feedback = await res.json();
    showAll();
    $('feedback-done').textContent = t.dropped;
  } catch { $('feedback-done').textContent = t.notDropped; }
}

let editing = null, approving = null, areas = [];
const townOptions = (first) => [el('option', { value: '', textContent: first }), ...Object.keys(REGIONS).map((r) => {
  const group = el('optgroup', { label: REGIONS[r][lang] });
  group.append(...TOWNS.filter((x) => x.region === r).sort((a, b) => a[lang].localeCompare(b[lang], lang)).map((x) => el('option', { value: x.he, textContent: x[lang] })));
  return group;
})];

function showAreas() {
  $('regions').replaceChildren(...Object.keys(REGIONS).map((r) => el('label', {}, el('input', { type: 'checkbox', checked: areas.includes(r),
    onchange(e) { areas = e.target.checked ? [...areas, r] : areas.filter((a) => a !== r); } }), REGIONS[r][lang])));
  $('area-towns').replaceChildren(...areas.filter((a) => !REGIONS[a]).map((a) => {
    const chip = el('button', { type: 'button', textContent: `${areaName(a)} ✕`, onclick() { areas = areas.filter((x) => x !== a); showAreas(); $('add-town').focus(); } });
    chip.setAttribute('aria-label', t.removeTown(areaName(a)));
    return chip;
  }));
}
$('add-town').onchange = (e) => { if (e.target.value && !areas.includes(e.target.value)) areas.push(e.target.value); e.target.value = ''; showAreas(); };

// d: a driver on the site, or null for a new one, which may start from a request
function openEditor(d, request = null) {
  editing = d; approving = request;
  if (request) d = { ...request, name: isArabic(request.name) ? '' : request.name, nameAr: isArabic(request.name) ? request.name : '' };
  areas = [...(d?.areas || [])];
  $('editor-title').textContent = request ? t.approveOf(request.name) : d ? t.editOf(nameOf(d)) : t.add;
  $('f-name').value = d?.name || ''; $('f-nameAr').value = d?.nameAr || ''; $('f-phone').value = d?.phone || ''; $('f-email').value = d?.email || '';
  $('f-home').replaceChildren(...townOptions(t.pickTown)); $('f-home').value = d?.home || '';
  $('add-town').replaceChildren(...townOptions(t.pickTown));
  document.querySelectorAll('[name=vehicle]').forEach((r) => { r.checked = r.value === d?.vehicle; });
  document.querySelectorAll('[name=sizes]').forEach((c) => { c.checked = Boolean(d?.sizes?.includes(c.value)); });
  $('consent').checked = false; $('consent-row').hidden = Boolean(editing); // asked once, when she is added
  $('save').textContent = request ? t.approve : t.save;
  $('remove').hidden = !editing; $('sure').hidden = true;
  $('form-error').textContent = '';
  showAreas();
  $('editor').showModal();
  $('editor').scrollTop = 0;
}

function problem(message, field) { $('form-error').textContent = message; if (field) $(field).focus(); }

async function change(method, body, done) {
  const buttons = $('form').querySelectorAll('.actions button');
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const res = await fetch('/api/manage', { method, headers: { Authorization: `Bearer ${code}` }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      people = data;
      if (body.request) requests = requests.filter((r) => r.id !== body.request);
      showList(); showRequests(); showFeedback(); show(last);
      $('editor').close();
      $(body.request ? 'requests-done' : 'done').textContent = done;
      return;
    }
    buttons.forEach((b) => { b.disabled = false; });
    if (res.status === 400 && t.problems[data.error]) problem(t.problems[data.error], `f-${data.error}`);
    else if (res.status === 409) problem(t.problems.twin(nameOf(people.find((d) => d.name === data.error) || { name: data.error })), 'f-phone');
    else if (res.status === 404) problem(t.problems.gone);
    else if (res.status === 401) problem(t.problems.code);
    else problem(t.problems.failed);
  } catch { problem(t.problems.offline); }
  finally { buttons.forEach((b) => { b.disabled = false; }); }
}

$('form').onsubmit = (e) => {
  e.preventDefault();
  $('form-error').textContent = '';
  const driver = { name: $('f-name').value, nameAr: $('f-nameAr').value, phone: $('f-phone').value, email: $('f-email').value, home: $('f-home').value, areas,
    vehicle: document.querySelector('[name=vehicle]:checked')?.value,
    sizes: [...document.querySelectorAll('[name=sizes]:checked')].map((c) => c.value) };
  if (!editing && !$('consent').checked) return problem(t.problems.consent, 'consent');
  if (editing) change('PUT', { id: editing.id, driver }, editing.hidden ? t.savedHidden : t.saved);
  else change('POST', { driver, request: approving?.id }, t.added(nameOf({ name: driver.name.trim(), nameAr: driver.nameAr.trim() })));
};
$('add').onclick = () => openEditor(null);
$('cancel').onclick = () => $('editor').close();
$('remove').onclick = () => {
  $('sure-text').textContent = t.sureRemove(nameOf(editing));
  $('sure').hidden = false;
  $('remove-no').focus();
  $('sure').scrollIntoView({ block: 'nearest' });
};
$('remove-no').onclick = () => { $('sure').hidden = true; $('remove').focus(); };
$('remove-yes').onclick = () => change('DELETE', { id: editing.id }, t.removedDone(nameOf(editing)));

applyLanguage();
load();
