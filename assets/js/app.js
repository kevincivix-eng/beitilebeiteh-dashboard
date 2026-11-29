/* App shell: load data once, route between views, init each view lazily. */
const App = {
  data: {},
  initialized: {},
  views: {
    home: () => MapView.init(App.data),
    movement: () => MovementView.init(App.data),
    items: () => ItemsView.init(App.data),
    members: () => MembersView.init(App.data),
    'items-time': () => ItemsTimeView.init(App.data),
    weights: () => WeightsView.init(App.data),
    social: () => SocialView.init(App.data),
    // Static content: nothing to initialise, but it has to be a known
    // route or #accessibility would silently land on the home map.
    accessibility: () => {},
  },
};

// Brand palette shared with views
const BRAND = {
  pink: '#da91bf',
  pinkDeep: '#c46ca6',
  green: '#4e724d',
  cream: '#f5f3e6',
  ink: '#3a3340',
  // categorical palette for charts (brand-tinted)
  cats: ['#da91bf', '#4e724d', '#c46ca6', '#7fa37e', '#e8b6d6', '#9bbf9a', '#a85a8c', '#6b8f6a', '#f0cfe5', '#3f5c3e'],
};

// Per-council brand palette — each municipality keeps its colour consistently
// across every view that breaks data down by council (map, sankey, weights…).
const COUNCIL_COLORS = {
  'ערערה בנגב': '#8f3d77',
  'חורה': '#6a8769',
  'רהט': '#5f1b4d',
  'כסיפה': '#97af94',
  'תל שבע': '#b86aa1',
  'שגב שלום': '#5d605c',
  'לקיה': '#929990',
  'נווה מדבר': '#d49bbe',
  'באר שבע': '#eec7de',
  'אל קסום': '#4c4c4d',
  // councils not in the supplied palette — consistent brand-toned fallbacks
  'חברון': '#a8577f',
  'ערד': '#7d9b7a',
  'אופקים': '#c08fb4',
  'להבים': '#bcae9e',
  'אחר': '#b3aeb6',
};
const COUNCIL_FALLBACK = '#9b8fa6';
// normalize a few known short/spelling variants to the canonical data names
const COUNCIL_ALIASES = {
  'ערערה': 'ערערה בנגב',
  'שגב': 'שגב שלום',
  'אל קאסום': 'אל קסום',
};
function councilColor(name) {
  const key = COUNCIL_ALIASES[(name || '').trim()] || (name || '').trim();
  return COUNCIL_COLORS[key] || COUNCIL_FALLBACK;
}

const fmt = (n) => (n == null ? '—' : n.toLocaleString('he-IL'));

function kpiCard(val, label, green) {
  // "161.55 טון" -> number + smaller unit, so the value fits on one line
  const m = String(val).match(/^([\d.,]+)\s+(\S.*)$/);
  const v = m ? `${m[1]}<span class="kpi__unit">${m[2]}</span>` : val;
  // very long values ("161,550 ק\"ג") step down a size so they still fit a narrow card
  const long = String(val).replace(/<[^>]*>/g, '').length >= 10;
  // <li>, because the strip around it is a <ul>: a screen reader then says
  // "list, 6 items" instead of running six unrelated numbers together.
  return `<li class="kpi ${green ? 'kpi--green' : ''}"><div class="kpi__val${long ? ' kpi__val--long' : ''}">${v}</div><div class="kpi__label">${label}</div></li>`;
}

async function loadData() {
  const files = ['kpis', 'flows', 'categories', 'weights', 'items-timeline', 'members', 'social', 'social-history'];
  const results = await Promise.all(
    files.map((f) => fetch(`data/${f}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
  );
  files.forEach((f, i) => (App.data[f.replace('-', '')] = results[i]));
  // normalize keys
  App.data.itemsTimeline = App.data.itemstimeline;
}

function showView(name) {
  if (!App.views[name]) name = 'home';
  document.querySelectorAll('.view').forEach((v) => (v.hidden = true));
  const el = document.getElementById('view-' + name);
  if (el) el.hidden = false;
  document.querySelectorAll('.nav__item').forEach((a) =>
    a.classList.toggle('active', a.dataset.view === name)
  );
  if (!App.initialized[name]) {
    try { App.views[name](); } catch (e) { console.error('view init failed', name, e); }
    App.initialized[name] = true;
  }
  // close mobile sidebar
  closeSidebar();
  // 2.4.2 / 4.1.3 / 2.4.8 — see a11y.js
  A11y.onView(name);
  // KPI strips and post lists are written after the view initialises, so any
  // data-tip inside them needs its off-screen copy adding now.
  A11y.exposeTips(document.getElementById('view-' + name));
}

// 1.3.2 Meaningful Sequence + 2.4.3 Focus Order: the drawer is closed from
// several places, and each one has to put the button's state back as well.
function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const toggle = document.getElementById('menuToggle');
  sidebar.classList.remove('open');
  document.querySelector('.sidebar__scrim')?.classList.remove('show');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

function router() {
  const name = (location.hash || '#home').slice(1);
  showView(name);
}

document.addEventListener('DOMContentLoaded', async () => {
  // mobile menu
  const sidebar = document.getElementById('sidebar');
  const scrim = document.createElement('div');
  scrim.className = 'sidebar__scrim';
  document.body.appendChild(scrim);
  const toggle = document.getElementById('menuToggle');
  toggle.addEventListener('click', () => {
    const open = !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', open);
    scrim.classList.toggle('show', open);
    // 4.1.2: the button's name says "menu"; aria-expanded is what says whether
    // the menu is currently open.
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) sidebar.querySelector('.nav__item')?.focus();
  });
  scrim.addEventListener('click', closeSidebar);
  // 2.1.2 No Keyboard Trap: Escape closes the drawer and hands focus back to
  // the button that opened it, so the keyboard never ends up inside a panel
  // that is sliding off-screen.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !sidebar.classList.contains('open')) return;
    closeSidebar();
    toggle.focus();
  });

  await loadData();

  if (App.data.kpis?.updated) {
    const d = new Date(App.data.kpis.updated);
    document.getElementById('lastUpdated').textContent =
      'עודכן: ' + d.toLocaleDateString('he-IL');
    document.getElementById('lastUpdated')
      .setAttribute('aria-label', 'הנתונים עודכנו בתאריך ' + d.toLocaleDateString('he-IL'));
  }

  A11y.init();
  window.addEventListener('hashchange', router);
  router();
});

/* ---------- Hover notes: any element with data-tip ----------
   Native title tooltips proved unreliable here — they wait ~1s for the mouse to
   rest, never appear on touch screens, and some embedded browsers don't render
   them at all, so the ⓘ explanations were effectively invisible. One floating
   element, shown immediately on hover, keyboard focus or tap, and kept inside
   the viewport. */
(() => {
  let tipEl = null;
  let current = null; // the element whose note is showing
  const ensure = () => {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'tip-pop';
      tipEl.setAttribute('role', 'tooltip');
      tipEl.addEventListener('mouseleave', hide);
      tipEl.hidden = true;
      document.body.appendChild(tipEl);
    }
    return tipEl;
  };
  const show = (target) => {
    const text = target.getAttribute('data-tip');
    if (!text) return;
    const el = ensure();
    current = target;
    el.textContent = text;
    el.hidden = false;
    const r = target.getBoundingClientRect();
    const pad = 8;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(pad, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - pad));
    let top = r.top - h - 8;
    if (top < pad) top = r.bottom + 8; // no room above: open below
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };
  const hide = () => { if (tipEl) tipEl.hidden = true; current = null; };
  // 1.4.13 Dismissable: the note can be closed from the keyboard without
  // moving focus, so it can never sit on top of the thing it explains.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tipEl && !tipEl.hidden) { e.stopPropagation(); hide(); }
  });
  const tipOf = (e) => (e.target && e.target.closest ? e.target.closest('[data-tip]') : null);

  document.addEventListener('mouseover', (e) => { const t = tipOf(e); if (t) show(t); });
  document.addEventListener('mouseout', (e) => {
    const t = tipOf(e);
    // 1.4.13 Hoverable: moving the pointer onto the note itself must not close
    // it — someone magnifying the screen reads the note by travelling over it.
    if (t && !t.contains(e.relatedTarget) && e.relatedTarget !== tipEl) hide();
  });
  document.addEventListener('focusin', (e) => { const t = tipOf(e); if (t) show(t); });
  document.addEventListener('focusout', (e) => { if (tipOf(e)) hide(); });
  // touch: tapping a note opens it, tapping anywhere else closes it
  // (notes inside links are left alone so the link still works)
  document.addEventListener('click', (e) => {
    const t = tipOf(e);
    if (t && !t.closest('a')) show(t);
    else if (!t) hide();
  });
  // While the page scrolls the note follows its element, closing only once the
  // element leaves the screen. (Hiding on any scroll broke keyboard use:
  // focusing an off-screen note scrolls it into view, which closed it at once.)
  // capture: also catches scrolling inside inner scroll containers.
  let raf = 0;
  window.addEventListener('scroll', () => {
    if (!current || !tipEl || tipEl.hidden || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!current) return;
      const r = current.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight || !current.isConnected) hide();
      else show(current);
    });
  }, { passive: true, capture: true });
})();
