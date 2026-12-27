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
const townName = (id) => (id === 'all' ? t.everyone : REGIONS[id] ? t.region(areaName(id)) : areaName(id));
const nameOf = (d) => (lang === 'ar' && d.nameAr) || d.name;
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), lang);
const dateOf = (at) => new Date(at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
const known = (id) => id === 'all' || REGIONS[id] || TOWNS.some((x) => x.he === id);

function table(heads, rows) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col', textContent: h })))),
    el('tbody', {}, ...rows.map(([first, ...rest]) => el('tr', {}, el('th', { scope: 'row' }, first),
      ...rest.map((v) => el('td', {}, v instanceof Node ? v : num(v)))))));
}
const empty = () => el('p', { className: 'empty', textContent: t.noData });

function daily(series) {
  if (!series.length) return empty();
  // every day gets a place, including the ones nobody came
  const by = new Map(series.map((d) => [d.date, d])), all = [];
  const end = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()) + 'T00:00Z');
  for (let d = new Date(series[0].date + 'T00:00Z'); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    all.push(by.get(date) || { date, visits: 0, users: 0 });
  }
  const max = Math.max(...all.map((d) => d.visits)), short = (s) => `${+s.slice(8)}.${+s.slice(5, 7)}`;
  const readout = el('p', { className: 'readout' });
  const say = (d) => { readout.textContent = t.day(short(d.date), num(d.visits), num(d.users)); };
  const chart = el('div', { className: 'days' }, ...all.map((d) => {
    const col = el('button', { type: 'button', onmouseenter: () => say(d), onfocus: () => say(d), onclick: () => say(d) },
      el('i', { style: `height:${d.visits ? Math.max(3, (d.visits / max) * 100) : 0}%` }));
    col.setAttribute('aria-label', t.day(short(d.date), d.visits, d.users));
    return col;
  }));
  say(all.at(-1));
  return el('div', {}, readout, chart, el('div', { className: 'ends' },
    el('span', { textContent: short(all[0].date) }), el('span', { textContent: all.length > 1 ? short(all.at(-1).date) : '' })));
}

function show(r) {
  last = r;
  const tiles = Object.entries({ visits: r.visits, users: r.users, reveal: r.totals.reveal, call: r.totals.call, whatsapp: r.totals.whatsapp, contacted: r.contacted });
  $('tiles').replaceChildren(...tiles.map(([k, v]) => el('div', {}, el('dt', { textContent: t.tiles[k] }), el('dd', { textContent: num(v) }))));
  $('daily').replaceChildren(daily(r.daily));

  const towns = r.towns.filter((x) => known(x.target)), top = towns[0]?.count;
  $('towns').replaceChildren(towns.length ? table(t.townHeads, towns.map((x) => [townName(x.target),
    el('span', { className: 'meter' }, el('i', { style: `width:calc((100% - 44px) * ${x.count / top})` }), el('b', { textContent: num(x.count) })), x.people])) : empty());

  // drivers nobody opened are listed too: a zero is worth seeing
  const none = { reveal: 0, call: 0, whatsapp: 0, people: 0 };
  const rows = people.map((d) => ({ name: nameOf(d), ...none, ...r.drivers[d.id] }));
  const gone = Object.entries(r.drivers).filter(([id]) => !people.some((d) => d.id === id));
  if (gone.length) rows.push(gone.reduce((sum, [, d]) => { for (const k in none) sum[k] += d[k]; return sum; }, { name: t.removed, ...none }));
  rows.sort((a, b) => b.call + b.whatsapp - a.call - a.whatsapp || b.reveal - a.reveal);
  $('drivers').replaceChildren(table(t.driverHeads, rows.map((d) => [d.name, d.reveal, d.call, d.whatsapp, d.people])));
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
    const [list, waiting, opinions] = await Promise.all([fetch('/api/drivers'), fetch('/api/requests', mine), fetch('/api/feedback-list', mine)]);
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
function showList() {
  $('total').textContent = t.total(people.length);
  $('list').replaceChildren(...[...people].sort(byName).map((d) => {
    const edit = el('button', { type: 'button', textContent: t.edit, onclick: () => openEditor(d) });
    edit.setAttribute('aria-label', t.editOf(nameOf(d)));
    return el('li', {}, el('div', {},
      el('h3', {}, nameOf(d), d.nameAr ? el('span', { lang: lang === 'ar' ? 'he' : 'ar', textContent: lang === 'ar' ? d.name : d.nameAr }) : el('em', { textContent: t.noArabic })),
      el('p', {}, el('bdi', { dir: 'ltr', textContent: d.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3') }), ` · ${areaName(d.home)}`),
      el('p', { textContent: details(d) })), edit);
  }));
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
    showRequests();
    $('requests-done').textContent = t.rejected(r.name);
  } catch { $('requests-done').textContent = t.notRejected; }
}

/* ---- feedback: private, for the initiative only ---- */
const driverName = (id) => { const d = people.find((x) => x.id === id); return d ? nameOf(d) : t.removedOne; };
const starsText = (n) => el('span', { className: 'stars', role: 'img', ariaLabel: t.stars(n), textContent: '★'.repeat(n) + '☆'.repeat(5 - n) });
function showFeedback() {
  const by = new Map();
  for (const f of feedback) by.set(f.driver, [...(by.get(f.driver) || []), f.stars]);
  const rows = [...by].map(([id, s]) => [driverName(id), s.reduce((a, b) => a + b) / s.length, s.length]).sort((a, b) => a[1] - b[1]);
  $('averages').replaceChildren(...(rows.length ? [table(t.averageHeads,
    rows.map(([name, average, n]) => [name, Math.round(average * 10) / 10, n]))] : []));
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
    showFeedback();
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
  $('f-name').value = d?.name || ''; $('f-nameAr').value = d?.nameAr || ''; $('f-phone').value = d?.phone || '';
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
  const driver = { name: $('f-name').value, nameAr: $('f-nameAr').value, phone: $('f-phone').value, home: $('f-home').value, areas,
    vehicle: document.querySelector('[name=vehicle]:checked')?.value,
    sizes: [...document.querySelectorAll('[name=sizes]:checked')].map((c) => c.value) };
  if (!editing && !$('consent').checked) return problem(t.problems.consent, 'consent');
  if (editing) change('PUT', { id: editing.id, driver }, t.saved);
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
