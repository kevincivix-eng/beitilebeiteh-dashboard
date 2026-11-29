/* ===========================================================================
   Accessibility layer — IS 5568 level AA (WCAG 2.1 AA)
   ---------------------------------------------------------------------------
   Loaded before the views so that the Chart.js wrapper below is in place by the
   time any chart is built. Every function here answers a specific success
   criterion, named in its comment, because "make it accessible" is otherwise
   impossible to review: a later reader needs to know which line is a
   requirement and which is taste.

   The one rule this file follows throughout: a text alternative is built from
   the same data the picture was built from, never written by hand. A
   hand-written summary goes stale the moment the data moves, and a stale
   alternative is worse than none — it tells a screen-reader user something the
   sighted user is not being told.
   =========================================================================== */
const A11y = (() => {
  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('he-IL') : (v == null ? '—' : String(v)));

  /* ---- 4.1.3 Status Messages -----------------------------------------------
     One polite live region for the whole app. Views change without a page
     load, so without this a screen-reader user presses a nav link and hears
     nothing at all. */
  let announcer = null;
  function announce(msg) {
    if (!announcer) {
      announcer = document.createElement('div');
      announcer.className = 'a11y-announcer';
      announcer.setAttribute('role', 'status');
      announcer.setAttribute('aria-live', 'polite');
      document.body.appendChild(announcer);
    }
    // Re-announce an identical message: clearing first forces the region to fire.
    announcer.textContent = '';
    window.setTimeout(() => { announcer.textContent = msg; }, 60);
  }

  /* ---- 1.1.1 Non-text Content ----------------------------------------------
     The generic text alternative: a real table, in a <details> so it does not
     bury the page, and open to everyone rather than hidden off-screen. A
     sighted keyboard or touch user cannot reach a canvas tooltip either, so
     hiding the numbers from them would be solving half the problem. */
  function dataTable({ id, host, caption, columns, rows, label }) {
    if (!host || !rows || !rows.length) return null;
    document.getElementById(id)?.remove();

    const head = columns.map((c, i) => {
      const dot = c && c.color
        ? `<span class="series-dot" style="background:${esc(c.color)}" aria-hidden="true"></span>`
        : '';
      const text = esc(typeof c === 'string' ? c : c.label);
      return `<th scope="col">${i === 0 ? text : dot + text}</th>`;
    }).join('');

    const body = rows.map((r) => {
      const cells = r.map((cell, i) => (i === 0
        ? `<th scope="row">${esc(cell)}</th>`
        : `<td>${esc(typeof cell === 'number' ? num(cell) : cell)}</td>`)).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const el = document.createElement('details');
    el.className = 'chart-data';
    el.id = id;
    el.innerHTML = `<summary>${esc(label || 'הצג את הנתונים כטבלה')}</summary>
      <div class="chart-data__scroll">
        <table>
          <caption>${esc(caption)}</caption>
          <thead><tr>${head}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
    host.appendChild(el);
    return el;
  }

  /* ---- Chart.js: every chart gets a name and a table ----------------------- */
  const TYPE_NAME = {
    bar: 'תרשים עמודות', line: 'תרשים קו', doughnut: 'תרשים טבעת',
    pie: 'תרשים עוגה', radar: 'תרשים מכ"ם', scatter: 'תרשים פיזור',
  };

  function chartTitle(canvas) {
    const fromOpts = canvas.__a11yTitle;
    if (fromOpts) return fromOpts;
    const card = canvas.closest('.card');
    const t = card && card.querySelector('.card__title');
    // Only the visible label, without the ⓘ affordance glued to the end of it.
    if (t) return t.textContent.replace(/ⓘ/g, '').replace(/\s+/g, ' ').trim();
    return canvas.getAttribute('aria-label') || 'תרשים';
  }

  // Chart.js accepts labels on data.labels, or points as {x, y} objects with no
  // labels at all. Both shapes appear in this dashboard, so read whichever is
  // actually there rather than assuming.
  function chartRows(chart) {
    const d = chart.config.data || {};
    const sets = (d.datasets || []).filter((s) => s && Array.isArray(s.data) && s.data.length);
    if (!sets.length) return null;

    const flat = (v) => (Array.isArray(v) ? v.join(' ') : v);
    let labels = (d.labels || []).map(flat);
    if (!labels.length) {
      labels = sets[0].data.map((p, i) => (p && typeof p === 'object' && 'x' in p ? p.x : i + 1));
    }
    const valueAt = (set, i) => {
      const p = set.data[i];
      return p && typeof p === 'object' ? ('y' in p ? p.y : null) : p;
    };
    const colorOf = (set) => {
      const c = set.backgroundColor ?? set.borderColor;
      return Array.isArray(c) ? null : (typeof c === 'string' ? c : null);
    };

    const columns = [{ label: 'קטגוריה' }].concat(sets.map((s, i) => ({
      label: s.label || `סדרה ${i + 1}`, color: colorOf(s),
    })));
    const rows = labels.map((lab, i) => [lab].concat(sets.map((s) => valueAt(s, i))));
    // A single unnamed series makes the first column header meaningless.
    if (sets.length === 1 && !sets[0].label) columns[1].label = 'כמות';
    return { columns, rows, series: sets.length };
  }

  function describeChart(chart) {
    const canvas = chart.canvas;
    if (!canvas) return;
    const title = chartTitle(canvas);
    const data = chartRows(chart);
    const kind = TYPE_NAME[chart.config.type] || 'תרשים';

    // 1.1.1: the canvas is a picture, so it is announced as one, with a name
    // that says what it shows and where the numbers are.
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', data
      ? `${title}. ${kind} ובו ${data.rows.length} ערכים${data.series > 1 ? ` ב-${data.series} סדרות` : ''}. `
        + 'הנתונים המלאים בטבלה שמיד לאחר התרשים.'
      : `${title}. ${kind}.`);

    if (!data) return;
    const host = canvas.closest('.card') || canvas.parentElement;
    dataTable({
      id: `chartdata-${canvas.id || Math.random().toString(36).slice(2)}`,
      host,
      caption: `${title} — נתוני התרשים`,
      columns: data.columns,
      rows: data.rows,
      label: `הצג את נתוני התרשים כטבלה — ${title}`,
    });
  }

  /* Wrap Chart.js once, so a chart added later is covered without anyone
     having to remember this file exists. Subclassing keeps the statics
     (Chart.register, Chart.getChart, Chart.defaults) reachable. */
  function patchChart() {
    if (typeof Chart === 'undefined' || Chart.__a11yWrapped) return;
    const Base = Chart;
    class AccessibleChart extends Base {
      constructor(item, cfg) {
        super(item, cfg);
        try { describeChart(this); } catch (e) { console.warn('a11y: could not describe chart', e); }
      }
      destroy() {
        const id = this.canvas && this.canvas.id;
        super.destroy();
        // The social view rebuilds its charts on every tab switch; a table left
        // behind would describe data that is no longer on screen.
        if (id) document.getElementById(`chartdata-${id}`)?.remove();
      }
    }
    AccessibleChart.__a11yWrapped = true;
    window.Chart = AccessibleChart;
  }

  /* ---- 4.1.2 Name, Role, Value + 2.1.1 Keyboard ---------------------------
     The tab strips and the toggle pairs already keep their state in an
     `.active` class, and the views own that class. Rather than duplicating the
     logic (and risking the two disagreeing), ARIA is mirrored FROM the class by
     an observer — whoever sets .active, the ARIA follows. */
  function mirrorState(root) {
    const sync = () => {
      root.querySelectorAll('[role="tab"]').forEach((t) => {
        const on = t.classList.contains('active');
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
      root.querySelectorAll('button[aria-pressed]').forEach((b) => {
        b.setAttribute('aria-pressed', b.classList.contains('active') ? 'true' : 'false');
      });
    };
    sync();
    new MutationObserver(sync).observe(root, {
      subtree: true, attributes: true, attributeFilter: ['class'],
    });
  }

  // Arrow-key movement inside a tab strip. The page is RTL, so the LEFT arrow
  // moves to the next tab — matching where the next tab actually is on screen.
  function initTablistKeys(list) {
    list.addEventListener('keydown', (e) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const rtl = (document.documentElement.dir || '').toLowerCase() === 'rtl';
      const fwd = rtl ? 'ArrowLeft' : 'ArrowRight';
      const back = rtl ? 'ArrowRight' : 'ArrowLeft';
      let j = null;
      if (e.key === fwd) j = (i + 1) % tabs.length;
      else if (e.key === back) j = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = tabs.length - 1;
      if (j === null) return;
      e.preventDefault();
      tabs[j].click();   // let the view's own handler do the switching
      tabs[j].focus();
    });
  }

  /* ---- 1.3.1: the ⓘ explanations were visible on hover only ---------------
     The note lived in data-tip, which no screen reader reads. The same text is
     added once as off-screen text, so it is available without hovering. */
  function exposeTips(root) {
    (root || document).querySelectorAll('[data-tip]').forEach((el) => {
      if (el.dataset.tipSr === 'skip' || el.querySelector(':scope > .sr-only')) return;
      const sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.textContent = ` (${el.getAttribute('data-tip')})`;
      el.appendChild(sr);
    });
  }

  /* ---- 2.4.2 Page Titled + 2.4.8 Location --------------------------------- */
  const VIEW_TITLES = {
    home: 'מיפוי העברות פריטים במרחב',
    movement: 'ניתוח תנועות במרחב',
    items: 'ניתוח חפצים',
    members: 'פילוח משתתפים על ציר הזמן',
    'items-time': 'חפצים מועברים על ציר הזמן',
    weights: 'ניתוח משקלים',
    social: 'רשתות חברתיות',
    accessibility: 'הצהרת נגישות',
  };

  let firstRoute = true;
  function onView(name) {
    const label = VIEW_TITLES[name] || name;
    document.title = `${label} · מביתי לביתך · דשבורד מעקב`;

    document.querySelectorAll('.nav__item').forEach((a) => {
      if (a.dataset.view === name) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });

    // On the first paint nothing has moved, so there is nothing to announce and
    // nowhere to send focus. Afterwards the user asked for this view: say which
    // one arrived, and put focus at its top so the next Tab continues inside
    // the new view instead of back at the menu.
    if (firstRoute) { firstRoute = false; return; }
    announce(`מוצג כעת: ${label}`);
    const h = document.getElementById(`h-${name}`);
    if (h) {
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: false });
    }
  }

  function init() {
    patchChart();
    exposeTips(document);
    document.querySelectorAll('[role="tablist"]').forEach((l) => { mirrorState(l); initTablistKeys(l); });
    document.querySelectorAll('[role="group"]').forEach((g) => mirrorState(g));
  }

  return { init, onView, announce, dataTable, describeChart, exposeTips, patchChart, num };
})();

// The wrapper must be in place before any view builds a chart, and views run
// later than this file, so it is safe to patch at load time as well as in init.
A11y.patchChart();
