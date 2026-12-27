const $ = (id) => document.getElementById(id);
const POPULAR = ['רהט', 'תל שבע', 'ערערה בנגב', 'כסיפה', 'חורה', 'לקיה', 'שגב שלום', 'אל קסום', 'נווה מדבר', 'באר שבע'];
const params = new URLSearchParams(location.search);

// localStorage throws in some private modes; the site must work without it
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* nothing to keep */ } },
};

let lang = STRINGS[params.get('lang')] ? params.get('lang') : STRINGS[store.get('lang')] ? store.get('lang') : 'ar';
let t = STRINGS[lang];
let drivers = null, vehicle = 'all';
let place = null;    // a town, or { region } when the town is not in the list
let options = [], active = -1;

/* On a phone the page is three screens (body[data-screen]): home, results and
   search. On a wide screen the attribute is ignored and all of it is one page. */
const phone = matchMedia('(max-width: 640px)');
const searching = () => document.body.dataset.screen === 'search';
const setScreen = (name) => { document.body.dataset.screen = name; };

const placeName = (p) => (p.he ? p[lang] : REGIONS[p.region][lang]);
const nameOf = (d) => (lang === 'ar' && d.nameAr) || d.name;
const areaName = (a) => (REGIONS[a] || TOWNS.find((x) => x.he === a))[lang];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props)) if (k.includes('-') || k === 'role') node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/* ---- text ---- */
function applyLanguage() {
  t = STRINGS[lang];
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t[n.dataset.t]; });
  document.querySelectorAll('[data-label]').forEach((n) => { n.title = t[n.dataset.label]; n.setAttribute('aria-label', n.title); });
  document.title = `${t.title} · ${t.brand}`;
  document.querySelector('.logo').alt = t.brand;
  $('town').placeholder = t.placeholder;
  $('clear').setAttribute('aria-label', t.clear);
  $('options').setAttribute('aria-label', t.label);
  $('popular').setAttribute('aria-label', t.popular);
  for (const id of ['back', 'closeSearch']) $(id).setAttribute('aria-label', t.back);
  $('vehicles').setAttribute('aria-label', t.vehicle);
  document.querySelectorAll('.langs').forEach((box) => box.replaceChildren(...Object.keys(STRINGS).filter((l) => l !== lang).map((l) =>
    el('button', { type: 'button', className: 'lang', lang: l, textContent: STRINGS[l].langName,
      onclick() {
        const box = this.parentElement;
        setLanguage(l);
        box.querySelector('button').focus(); // the pressed button was replaced
      } }))));
  $('popular').replaceChildren(...POPULAR.map(findTown).map((town) =>
    el('button', { type: 'button', textContent: town[lang], onclick: () => choose(town) })),
    el('button', { type: 'button', className: 'phone other', textContent: t.otherTown, onclick: openSearch }),
    el('button', { type: 'button', className: 'phone every', textContent: t.allDrivers, onclick: () => choose('all') }));
  $('vehicles').replaceChildren(...['all', 'private', 'commercial'].map((v) =>
    el('button', { type: 'button', textContent: t[v], value: v, onclick() { vehicle = v; render(); if (phone.matches) scrollTo(0, 0); } })));
  render();
}

function setLanguage(l) {
  lang = l;
  store.set('lang', l);
  if (place?.he) $('town').value = place[l];
  const url = new URL(location.href); // a ?lang= link must not undo the choice on reload
  url.searchParams.delete('lang');
  history.replaceState(history.state, '', url);
  applyLanguage();
}

/* ---- results ---- */
const VAN = '<path d="M2 6h12v11H2zM14 9h4.5L22 13v4h-8z"/><circle cx="6.5" cy="17.5" r="2.2"/><circle cx="17.5" cy="17.5" r="2.2"/>';
const CAR = '<path d="M2 16v-4l3-1 2.5-4.5h8L19 11l3 1v4z"/><circle cx="6.5" cy="16.5" r="2.2"/><circle cx="17.5" cy="16.5" r="2.2"/>';

const PHONE = '<path d="M6.62 10.79a15.15 15.15 0 006.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02z"/>';
const WHATSAPP = '<path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>';
const BACK = '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
const icon = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

const CHEVRON = '<path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';

function card(d) {
  const name = nameOf(d);
  const shown = d.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
  const kind = el('p', { className: `kind ${d.vehicle}` });
  kind.innerHTML = icon(d.vehicle === 'commercial' ? VAN : CAR);
  kind.append(t[d.vehicle]);

  const call = el('a', { className: 'call', href: `tel:${d.phone}`, 'aria-label': t.callName(name), onclick: () => track('call', d.id) });
  call.innerHTML = icon(PHONE); call.append(t.call);
  const wa = el('a', { className: 'wa', target: '_blank', rel: 'noopener', 'aria-label': t.whatsappName(name),
    href: `https://wa.me/972${d.phone.slice(1)}?text=${encodeURIComponent(t.message)}`, onclick: () => track('whatsapp', d.id) });
  wa.innerHTML = icon(WHATSAPP); wa.append(t.whatsapp);

  // the number stays closed until asked for, so that asking can be counted
  const panel = el('div', { className: 'contact', id: `contact-${d.id}`, hidden: true },
    el('bdi', { className: 'number', dir: 'ltr', textContent: shown }), call, wa,
    el('p', { className: 'price', textContent: t.paidShort }), feedback(d, name));
  const open = el('button', { type: 'button', className: 'open', textContent: t.contact,
    'aria-label': t.contactName(name), 'aria-expanded': 'false', 'aria-controls': panel.id });
  open.insertAdjacentHTML('beforeend', icon(CHEVRON));

  const item = el('li', {},
    el('div', { className: 'row', onclick: () => toggle(item, d) },
      el('div', { className: 'who' }, el('h3', { textContent: name, ariaLevel: phone.matches ? 2 : 3 }), kind),
      el('dl', {},
        el('div', { className: 'home' }, el('dt', { textContent: t.livesIn }),
          el('dd', {}, el('span', { className: 'phone', textContent: t.from }), areaName(d.home))),
        el('div', {}, el('dt', { textContent: t.drivesTo }), el('dd', { textContent: d.areas.map(areaName).join(' · ') }))),
      open),
    panel);
  return item;
}

/* Stars and a note about a driver. They go to the initiative only, and never show here. */
const STAR = '<path d="M12 3l2.7 5.8 6.300.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300l1.200-6.300L3 9.600l6.300-.8z"/>';
function feedback(d, name) {
  const f = t.feedback, box = el('div', { className: 'feedback' });
  const ask = el('button', { type: 'button', className: 'ask', textContent: f.ask, 'aria-expanded': 'false' });
  let stars = 0;
  const labels = [1, 2, 3, 4, 5].map((n) => {
    const label = el('label', {}, el('input', { type: 'radio', name: `stars-${d.id}`, 'aria-label': f.star(n), onchange() {
      stars = n;
      labels.forEach((l, i) => l.classList.toggle('on', i < n));
      status.textContent = '';
    } }));
    label.insertAdjacentHTML('beforeend', icon(STAR));
    return label;
  });
  const text = el('textarea', { id: `note-${d.id}`, rows: 3, maxLength: 500 });
  const trap = el('input', { type: 'text', className: 'trap', tabIndex: -1, autocomplete: 'off', 'aria-hidden': 'true' });
  const status = el('p', { className: 'status', role: 'alert' });
  const send = el('button', { className: 'send', textContent: f.send });
  const form = el('form', { hidden: true, noValidate: true, async onsubmit(e) {
    e.preventDefault();
    if (!stars) { status.textContent = f.noStars; labels[0].firstChild.focus(); return; }
    send.disabled = true;
    try {
      const res = await fetch('/api/feedback', { method: 'POST', body: JSON.stringify({ driver: d.id, stars, text: text.value, website: trap.value }) });
      if (!res.ok) throw new Error(res.status);
      const thanks = el('p', { className: 'thanks', tabIndex: -1, textContent: f.thanks });
      box.replaceChildren(thanks);
      thanks.focus();
    } catch { status.textContent = f.failed; send.disabled = false; }
  } },
    el('fieldset', {}, el('legend', { textContent: f.title(name) }), el('div', { className: 'stars' }, ...labels)),
    el('label', { htmlFor: text.id, textContent: f.text }), text, trap,
    el('p', { className: 'note', textContent: f.privacy }), status, send);
  ask.onclick = () => {
    form.hidden = !form.hidden;
    ask.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) form.scrollIntoView({ block: 'nearest' });
  };
  box.append(ask, form);
  return box;
}

function setOpen(item, isOpen) {
  item.classList.toggle('is-open', isOpen);
  item.querySelector('.open').setAttribute('aria-expanded', String(isOpen));
  item.querySelector('.contact').hidden = !isOpen;
}

function toggle(item, d) {
  const opening = !item.classList.contains('is-open');
  document.querySelectorAll('#drivers .is-open').forEach((other) => setOpen(other, false));
  if (!opening) return;
  setOpen(item, true);
  item.scrollIntoView({ block: 'nearest' });
  track('reveal', d.id);
}

function render() {
  if (!drivers) return;
  $('clear').hidden = !$('town').value;
  document.querySelectorAll('#popular button').forEach((b) =>
    b.setAttribute('aria-pressed', String(!!place?.he && b.textContent === place[lang])));
  document.querySelectorAll('#vehicles button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === vehicle)));

  const found = place ? driversFor(drivers, place) : drivers;
  const list = found.filter((d) => vehicle === 'all' || d.vehicle === vehicle);
  $('heading').ariaLevel = phone.matches ? 1 : 2; // on a phone the page's own title is hidden here
  $('heading').replaceChildren(...(place
    ? [el('span', { className: 'lead', textContent: `${t.resultsFor} ` }), placeName(place)] : [t.allDrivers]));
  $('count').textContent = list.length ? t.count(list.length) : t.none;
  $('vehicles').hidden = !found.length;
  $('message').replaceChildren();
  if (!list.length && found.length) {
    $('message').append(el('button', { type: 'button', className: 'plain', textContent: t.showAllVehicles, onclick() { vehicle = 'all'; render(); $('heading').focus(); } }));
  }
  $('drivers').replaceChildren(...list.map(card));
  $('direct').hidden = !list.length;
}

/* ---- moving between screens: the address says what is shown ---- */
function route() {
  const q = new URLSearchParams(location.search);
  const region = q.get('region');
  place = findTown(q.get('town')) || (REGIONS[region] ? { region } : null);
  $('town').value = place?.he ? place[lang] : '';
  closeOptions();
  setScreen(place || q.has('all') ? 'results' : 'home');
  render();
}

/* next: a town, { region }, 'all', or null for home */
function choose(next, { scroll = true } = {}) {
  const url = new URL(location.href);
  for (const k of ['town', 'region', 'all']) url.searchParams.delete(k);
  if (next === 'all') url.searchParams.set('all', '');
  else if (next?.he) url.searchParams.set('town', next.he);
  else if (next) url.searchParams.set('region', next.region);
  // results take the search screen's place, so "back" from them leads home
  history[searching() || !next ? 'replaceState' : 'pushState'](next ? { inside: true } : null, '', url);
  if (phone.matches) vehicle = 'all'; // a new screen starts unfiltered
  $('town').blur(); // puts the phone keyboard away
  route();
  trackSearch();
  if (next) $('heading').focus({ preventScroll: true }); // says what is shown, and Tab goes on from there
  if (phone.matches) scrollTo(0, 0);
  else if (scroll) document.querySelector('main').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function goBack() {
  if (history.state?.inside) history.back();
  else choose(null); // opened straight from a shared link: nothing behind it
}

addEventListener('popstate', () => { $('town').blur(); route(); if (phone.matches) scrollTo(0, 0); });
phone.addEventListener('change', route);
for (const [id, onclick] of [['back', goBack], ['closeSearch', goBack]]) {
  $(id).innerHTML = icon(BACK);
  $(id).onclick = onclick;
}

/* ---- search box ---- */
function closeOptions() {
  options = []; active = -1;
  $('options').hidden = true;
  $('town').setAttribute('aria-expanded', 'false');
  $('town').removeAttribute('aria-activedescendant');
}

function showOptions() {
  const q = $('town').value.trim();
  if (!q && !searching()) return closeOptions();
  options = q ? suggestTowns(q, searching() ? 30 : 7) : TOWNS;
  active = -1;
  const rows = [];
  if (!options.length) { // not a town we know: ask for the region instead
    options = Object.keys(REGIONS).map((region) => ({ region }));
    rows.push(el('li', { role: 'presentation', className: 'note', textContent: t.unknown(q) }));
  }
  rows.push(...options.map((o, i) => el('li', { id: `opt${i}`, role: 'option', 'aria-selected': 'false', textContent: placeName(o),
    onmousedown: (e) => e.preventDefault(), // keep the focus, or the list closes before the click
    onclick: () => choose(o) })));
  $('options').replaceChildren(...rows);
  $('options').scrollTop = 0;
  $('options').hidden = false;
  $('town').setAttribute('aria-expanded', 'true');
  $('town').removeAttribute('aria-activedescendant');
}

function move(step) {
  if (!options.length) return showOptions();
  active = active < 0 ? (step > 0 ? 0 : options.length - 1) : (active + step + options.length) % options.length;
  options.forEach((_, i) => $(`opt${i}`).setAttribute('aria-selected', String(i === active)));
  $('town').setAttribute('aria-activedescendant', `opt${active}`);
  $(`opt${active}`).scrollIntoView({ block: 'nearest' });
}

// on a phone the search takes the whole screen, but only when asked to:
// passing through the box with Tab must not change the screen
function openSearch() {
  if (phone.matches && !searching()) {
    setScreen('search');
    history.pushState({ inside: true }, '');
    scrollTo(0, 0);
    showOptions();
  }
  $('town').focus();
}
$('town').addEventListener('click', openSearch);
$('town').addEventListener('input', () => {
  if (phone.matches && !searching()) return openSearch();
  $('clear').hidden = !$('town').value;
  if (!$('town').value.trim() && !searching()) choose(null, { scroll: false }), $('town').focus();
  else showOptions();
});
// on the phone's search screen, scrolling the list drops the keyboard; the list has to stay
$('town').addEventListener('blur', () => { if (!searching()) closeOptions(); });
$('town').addEventListener('keydown', (e) => {
  if (/^Arrow(Up|Down)$/.test(e.key) && phone.matches && !searching()) { e.preventDefault(); openSearch(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'Escape') { if (searching()) goBack(); else closeOptions(); }
});
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('town').value.trim();
  if (!q) return searching() ? undefined : choose(null);
  const close = suggestTowns(q);
  const pick = options[active] || findTown(q) || (close.length === 1 && close[0]);
  if (pick) choose(pick); else showOptions(); // several towns, or none: let her pick
});
$('clear').addEventListener('click', () => {
  $('town').value = '';
  if (searching()) { $('clear').hidden = true; showOptions(); } else choose(null, { scroll: false });
  $('town').focus();
});

/* ---- data ---- */
async function load() {
  $('message').replaceChildren();
  try {
    const res = await fetch('/api/drivers');
    if (!res.ok) throw new Error(res.status);
    drivers = await res.json();
  } catch {
    $('message').replaceChildren(el('p', { textContent: t.loadError }),
      el('button', { type: 'button', className: 'plain', textContent: t.retry, onclick: load }));
    return;
  }
  render();
}

/* ---- usage counts: a random id per browser, never a name or typed text ---- */
let visitor = store.get('visitor');
if (!visitor) { visitor = crypto.randomUUID(); store.set('visitor', visitor); }

function track(type, target) {
  if (store.get('dontCount')) return; // set on the management page, by whoever runs the site
  fetch('/api/event', { method: 'POST', body: JSON.stringify({ type, target, id: visitor }), keepalive: true }).catch(() => {});
}

function trackSearch() {
  const q = new URLSearchParams(location.search);
  if (place) track('search', place.he || place.region);
  else if (q.has('all')) track('search', 'all');
}

function countVisit() { // a visit ends after 30 quiet minutes
  const now = Date.now(), last = Number(store.get('lastSeen'));
  store.set('lastSeen', now);
  if (now - last < 30 * 60 * 1000) return;
  track('visit');
  trackSearch(); // arrived on a link to one town
}

if (phone.matches) history.scrollRestoration = 'manual';
applyLanguage();
route();
load();
countVisit();
