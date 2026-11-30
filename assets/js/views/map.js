/* Home view: Leaflet flow map + KPI strip.
   Restores the original map behaviour (inbound/outbound toggle, animated flow
   lines, thickness + location filters, auto-zoom) in the new brand styling. */
const MapView = (() => {
  const locations = {
    'אל קסום': { lat: 31.28444, lng: 34.91611 },
    'חורה': { lat: 31.3004, lng: 34.935688 },
    'כסיפה': { lat: 31.245278, lng: 35.092778 },
    'לקיה': { lat: 31.324884, lng: 34.866219 },
    'תל שבע': { lat: 31.246667, lng: 34.856111 },
    'ערערה בנגב': { lat: 31.160927, lng: 35.019757 },
    'נווה מדבר': { lat: 31.02417, lng: 34.70417 },
    'רהט': { lat: 31.39547, lng: 34.75699 },
    'שגב שלום': { lat: 31.19918, lng: 34.83956 },
    'ערד': { lat: 31.2588, lng: 35.2128 },
    'חברון': { lat: 31.5326, lng: 35.0998 },
    'אופקים': { lat: 31.3147, lng: 34.6203 },
    'באר שבע': { lat: 31.2518, lng: 34.7913 },
  };

  // Per-council colours come from the shared palette (councilColor in app.js)
  const locColors = {};

  let map, flows = [], kpiData = {};

  /**
   * Keep a Leaflet map honest about the size of its own container.
   *
   * Leaflet measures the container when the map is created and then only when
   * it is told to measure again. Every call to invalidateSize() below names a
   * moment someone predicted — a tab switch, the end of init. Anything that
   * resizes the container WITHOUT a window resize is missed, and the failure
   * is quiet and confusing: the tiles redraw to fill the new box, but the
   * overlay keeps the old origin, so the basemap looks fine while every flow
   * line sits thousands of pixels off screen. That is precisely how this map
   * broke — a stylesheet changed under an already-open page and the lines
   * vanished while the map stayed.
   *
   * Watching the element removes the guessing. Two guards matter:
   *   - the work is deferred to the next frame, so we never write layout from
   *     inside ResizeObserver's callback and trip its own loop detection;
   *   - a zero size is ignored. The volume map lives in a hidden tab panel and
   *     reports 0x0 until it is shown; invalidating there would just record a
   *     wrong origin that something else has to correct later.
   */
  const watchSize = (instance, el) => {
    if (typeof ResizeObserver === 'undefined' || !instance || !el) return;
    let lastW = 0, lastH = 0, queued = false;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (Math.abs(r.width - lastW) < 1 && Math.abs(r.height - lastH) < 1) return;
      lastW = r.width; lastH = r.height;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        try { instance.invalidateSize(false); } catch (e) { /* map already removed */ }
      });
    });
    ro.observe(el);
  };
  const filters = { location: null, thickness: null, viewMode: 'outbound' };

  const HOME_SUBTITLE = 'זרימת המסירות בין יישובי הנגב המזרחי';

  // Render the home KPI strip — global totals, or scoped to a single city when
  // a location filter is active on the map. When scoped, the numbers follow the
  // map's direction toggle: outbound = items the city sent, inbound = received.
  function renderKpis(loc) {
    const k = kpiData || {};
    const entry = loc && k.byCity ? k.byCity[loc] : null;
    const inbound = filters.viewMode === 'inbound';
    // entry may be the new {out,in} shape or (legacy) a flat object
    const c = entry ? (entry.out ? entry[inbound ? 'in' : 'out'] : entry) : null;
    const el = document.getElementById('homeKpis');
    if (!el) return;
    if (c) {
      el.innerHTML =
        kpiCard(fmt(c.deliveries), inbound ? 'מסירות שהתקבלו' : 'מסירות שיצאו') +
        kpiCard(fmt(c.items), inbound ? 'פריטים שהתקבלו' : 'פריטים שנמסרו', true) +
        // weight is only meaningful on the outbound side (origin-based measure)
        (inbound ? '' : kpiCard(fmt(c.weightTon) + ' טון', 'משקל שנמסר')) +
        kpiCard(fmt(c.people), 'נהנים', true) +
        kpiCard(fmt(c.partners), inbound ? 'יישובי מוצא' : 'יישובי יעד');
    } else {
      el.innerHTML =
        (k.members != null ? kpiCard(fmt(k.members), 'מספר משתתפות', true) : '') +
        kpiCard(fmt(k.deliveries), 'מסירות') +
        kpiCard(fmt(k.items), 'פריטים שנמסרו', true) +
        kpiCard(fmt(k.weightTon) + ' טון', 'משקל כולל') +
        kpiCard(fmt(k.people), 'נהנים', true) +
        kpiCard(fmt(k.cities), 'יישובים פעילים');
    }
    const sub = document.querySelector('#view-home .view__head p');
    if (sub) sub.textContent = loc
      ? `מציג נתונים עבור: ${loc} (${inbound ? 'פריטים נכנסים' : 'פריטים יוצאים'})`
      : HOME_SUBTITLE;
  }

  const getWeight = (c) => (c <= 10 ? 4 : c <= 50 ? 8 : 14);
  const getColor = (k) => locColors[k] || '#9b8fa6';
  const checkThickness = (c, r) =>
    r === 'low' ? c <= 10 : r === 'medium' ? c > 10 && c <= 50 : r === 'high' ? c > 50 : true;

  // Quadratic bezier anchored EXACTLY at the two city points; only the middle
  // bows out (to the right of travel direction) so A→B and B→A separate while
  // both endpoints still touch their markers precisely.
  function curvedPath(start, end, curvature) {
    const [lat1, lng1] = start, [lat2, lng2] = end;
    const dx = lng2 - lng1, dy = lat2 - lat1;
    const len = Math.hypot(dx, dy);
    if (len === 0) return [start, end];
    // perpendicular (right normal) unit vector, scaled by distance for a gentle arc
    const nLat = (-dx / len) * len * curvature;
    const nLng = (dy / len) * len * curvature;
    const cLat = (lat1 + lat2) / 2 + nLat;
    const cLng = (lng1 + lng2) / 2 + nLng;
    const pts = [];
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      pts.push([a * lat1 + b * cLat + c * lat2, a * lng1 + b * cLng + c * lng2]);
    }
    return pts;
  }

  function drawFlows() {
    const bounds = [];
    flows.forEach((fl) => {
      (fl.layers || []).forEach((l) => map.removeLayer(l));
      fl.layers = [];
    });

    flows.forEach((fl) => {
      const outbound = filters.viewMode === 'outbound';
      const srcKey = outbound ? fl.from : fl.to;
      const dstKey = outbound ? fl.to : fl.from;
      const start = locations[srcKey], end = locations[dstKey];
      if (!start || !end) return;
      bounds.push([start.lat, start.lng], [end.lat, end.lng]);

      const color = getColor(outbound ? fl.from : fl.to);
      const tip = `<div class="popup-title">${fl.from} &larr; ${fl.to}</div><div class="popup-stat">העברות: <strong>${fl.count}</strong></div>`;

      // Self-loop → ring marker
      if (fl.from === fl.to) {
        const circle = L.circleMarker([start.lat, start.lng], {
          radius: 9 + getWeight(fl.count), color, fill: false, weight: getWeight(fl.count) / 2, opacity: 0.85,
        }).addTo(map).bindTooltip(tip, { sticky: true, direction: 'top', className: 'custom-tooltip' });
        fl.layers.push(circle);
        return;
      }

      const latlngs = curvedPath([start.lat, start.lng], [end.lat, end.lng], 0.18);
      const base = L.polyline(latlngs, { color, weight: getWeight(fl.count), opacity: 0.8, lineCap: 'round' })
        .addTo(map)
        .bindTooltip(tip, { sticky: true, direction: 'top', className: 'custom-tooltip' });
      fl.layers.push(base);

      // animated dash always moves physically from→to
      const anim = L.polyline(outbound ? latlngs : latlngs.slice().reverse(), {
        // The dash pattern lives in CSS, on .flow-anim, together with the
        // keyframe that slides it: the loop is only seamless while the travel
        // equals one dash+gap period, and keeping the two numbers in one place
        // is what stops them drifting apart.
        color: '#fff', weight: Math.max(2, getWeight(fl.count) / 3), opacity: 0.7,
        className: 'flow-anim',
      }).addTo(map);
      fl.layers.push(anim);
    });

    updateMapVisibility();
    if (bounds.length) {
      const b = L.latLngBounds(bounds);
      if (b.isValid()) map.fitBounds(b, { padding: [50, 50] });
    }
  }

  function updateMapVisibility() {
    flows.forEach((fl) => {
      if (!fl.layers) return;
      const loc = filters.viewMode === 'outbound' ? fl.from : fl.to;
      const visible = (!filters.location || loc === filters.location) &&
        (!filters.thickness || checkThickness(fl.count, filters.thickness));
      fl.layers.forEach((l) => (visible ? l.addTo(map) : map.removeLayer(l)));
    });
    updateLegendUI();
    renderKpis(filters.location);
  }

  function updateLegendUI() {
    // 1.4.3 Contrast: the dimming used to be 0.4 opacity, which drops this
    // text to 2.21:1 — unreadable, and these rows are still operable while
    // dimmed. 0.7 measures 4.81:1 and still reads as "not the active filter".
    const DIM = '0.7';
    document.querySelectorAll('#mapLegend .legend-item[data-type="location"]').forEach((it) => {
      const on = filters.location === it.dataset.value;
      it.classList.toggle('active-filter', on);
      it.setAttribute('aria-pressed', on ? 'true' : 'false');
      it.style.opacity = filters.location && !on ? DIM : '1';
    });
    document.querySelectorAll('#mapLegend .legend-item[data-type="thickness"]').forEach((it) => {
      const on = filters.thickness === it.dataset.value;
      it.classList.toggle('active-filter', on);
      it.setAttribute('aria-pressed', on ? 'true' : 'false');
      it.style.opacity = filters.thickness && !on ? DIM : '1';
    });
    const reset = document.getElementById('mapReset');
    if (reset) reset.style.display = filters.location || filters.thickness ? 'block' : 'none';
  }

  // Cities shown in the legend depend on direction: origins when looking at
  // outbound flows, destinations when looking at inbound — so receiving-only
  // cities (e.g. חברון) are selectable in inbound mode.
  function legendCities() {
    const out = filters.viewMode === 'outbound';
    return [...new Set(flows.map((f) => (out ? f.from : f.to)))].sort();
  }

  function buildLegend() {
    const out = filters.viewMode === 'outbound';
    const cities = legendCities();
    const el = document.getElementById('mapLegend');
    el.innerHTML = `
      <div class="legend-mode">
        <span class="legend-mode__label" id="mapModeLabel">${out ? 'מוצא החפץ' : 'יעד החפץ'}</span>
        <button type="button" class="legend-mode__btn" id="mapModeBtn"
          aria-describedby="mapModeLabel">${out ? '↗︎ יוצא' : '↙︎ נכנס'}<span class="sr-only"> — החלפת כיוון בין פריטים יוצאים לנכנסים</span></button>
      </div>
      <h2>מקרא (לחצו לסינון)</h2>
      ${cities.map((o) => `
        <button type="button" class="legend-item" aria-pressed="false" data-type="location" data-value="${o}">
          <span class="legend-dot" style="background:${locColors[o]}" aria-hidden="true"></span><span>${o}</span>
        </button>`).join('')}
      <hr class="legend-hr">
      <h2>עובי קו (כמות)</h2>
      <button type="button" class="legend-item" aria-pressed="false" data-type="thickness" data-value="low"><span class="legend-dot" style="height:3px" aria-hidden="true"></span><span>1–10</span></button>
      <button type="button" class="legend-item" aria-pressed="false" data-type="thickness" data-value="medium"><span class="legend-dot" style="height:6px" aria-hidden="true"></span><span>11–50</span></button>
      <button type="button" class="legend-item" aria-pressed="false" data-type="thickness" data-value="high"><span class="legend-dot" style="height:10px" aria-hidden="true"></span><span>50+</span></button>
      <button type="button" id="mapReset" class="legend-reset">נקה סינון</button>
      <!-- 2.2.2 Pause, Stop, Hide: the flow lines animate indefinitely -->
      <button type="button" id="mapMotionBtn" class="a11y-toggle" aria-pressed="false">
        <span aria-hidden="true">⏸</span><span id="mapMotionLabel">עצירת האנימציה</span>
      </button>`;

    el.querySelectorAll('.legend-item').forEach((it) =>
      it.addEventListener('click', () => {
        const t = it.dataset.type, v = it.dataset.value;
        if (t === 'location') filters.location = filters.location === v ? null : v;
        else filters.thickness = filters.thickness === v ? null : v;
        updateMapVisibility();
      })
    );
    document.getElementById('mapReset').addEventListener('click', () => {
      filters.location = null; filters.thickness = null; updateMapVisibility();
    });
    // 2.2.2: stopping the animation is a CSS class on <body>, so it survives a
    // legend rebuild and applies to every animated line at once.
    const motionBtn = document.getElementById('mapMotionBtn');
    const paintMotion = () => {
      const paused = document.body.classList.contains('motion-paused');
      motionBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      document.getElementById('mapMotionLabel').textContent = paused ? 'הפעלת האנימציה' : 'עצירת האנימציה';
    };
    motionBtn.addEventListener('click', () => {
      document.body.classList.toggle('motion-paused');
      paintMotion();
    });
    paintMotion();
    document.getElementById('mapModeBtn').addEventListener('click', () => {
      filters.viewMode = filters.viewMode === 'outbound' ? 'inbound' : 'outbound';
      filters.location = null;
      buildLegend(); // rebuild location list for the new direction
      drawFlows();
    });
  }


  // ---------------------------------------------------------------- volume tab
  // Second home tab. The flow map answers "what moved between which councils";
  // this one answers "how much came out of each council". They need separate
  // maps because the WhatsApp source records only an item's ORIGIN — there is
  // no destination to draw a line to — so its volume is invisible on the flow
  // map even though it is part of the same combined totals.
  let volumeMap = null;

  function drawVolumeMap() {
    if (volumeMap) { setTimeout(() => volumeMap.invalidateSize(), 60); return; }

    volumeMap = L.map('volumeMap', { center: [31.22, 34.92], zoom: 10, zoomControl: false });
    watchSize(volumeMap, volumeMap.getContainer());
    L.control.zoom({ position: 'topleft' }).addTo(volumeMap);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; OpenStreetMap &copy; Esri', maxZoom: 19, maxNativeZoom: 16,
    }).addTo(volumeMap);

    const byCity = (kpiData && kpiData.byCity) || {};
    const rows = Object.entries(byCity)
      .map(([name, v]) => ({ name, ...(v.out || {}) }))
      .filter((r) => r.deliveries > 0);
    const placed = rows.filter((r) => locations[r.name]);
    const offMap = rows.filter((r) => !locations[r.name]).map((r) => r.name);
    const max = Math.max(...placed.map((r) => r.deliveries), 1);

    placed.forEach((r) => {
      const loc = locations[r.name];
      const color = councilColor(r.name);
      // area ∝ deliveries, so the radius follows the square root
      const radius = 9 + Math.sqrt(r.deliveries / max) * 40;
      L.circleMarker([loc.lat, loc.lng], {
        radius, color, weight: 2, fillColor: color, fillOpacity: 0.45,
      }).addTo(volumeMap)
        .bindTooltip(`${r.name} · ${fmt(r.deliveries)} מסירות`, { direction: 'top', className: 'custom-tooltip' })
        .bindPopup(
          `<div class="popup-title">${r.name}</div>`
          + `<div class="vol-row"><span>מסירות</span><b>${fmt(r.deliveries)}</b></div>`
          + `<div class="vol-row"><span>חפצים</span><b>${fmt(r.items)}</b></div>`
          + `<div class="vol-row"><span>משקל</span><b>${fmt(r.weightTon)} טון</b></div>`
        );
      L.marker([loc.lat, loc.lng], {
        // keyboard: false — a label is not a control. These were focusable with
        // no accessible name, so tabbing the map hit a run of silent stops.
        keyboard: false,
        icon: L.divIcon({ className: 'location-label', html: r.name, iconSize: [90, 18], iconAnchor: [45, -8] }),
      }).addTo(volumeMap);
    });

    const pts = placed.map((r) => [locations[r.name].lat, locations[r.name].lng]);
    if (pts.length) volumeMap.fitBounds(L.latLngBounds(pts).pad(0.3));
    // councils with no coordinates would otherwise vanish without a trace
    if (offMap.length) {
      L.control({ position: 'bottomleft' }).onAdd = null;
      const note = L.control({ position: 'bottomleft' });
      note.onAdd = () => {
        const d = L.DomUtil.create('div', 'vol-note');
        d.innerHTML = `ללא מיקום על המפה: ${offMap.join(', ')}`;
        return d;
      };
      note.addTo(volumeMap);
    }
    setTimeout(() => volumeMap.invalidateSize(), 120);
  }

  function wireTabs() {
    const tabs = document.getElementById('homeTabs');
    if (!tabs) return;
    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      [...tabs.querySelectorAll('.seg-btn')].forEach((b) => b.classList.toggle('active', b === btn));
      const volume = btn.dataset.tab === 'volume';
      document.getElementById('homeFlowPane').hidden = volume;
      document.getElementById('homeVolumePane').hidden = !volume;
      const legend = document.getElementById('mapLegend');
      if (legend) legend.hidden = volume;
      if (volume) drawVolumeMap();
      else setTimeout(() => map && map.invalidateSize(), 60);
    });
  }

  /* 1.1.1 Non-text Content — the maps' text alternative.
     A pan-and-zoom map cannot be made to read out loud usefully, and the
     honest answer is not a one-line summary ("a map of the Negev") but the
     same numbers the map was drawn from. Both tables are built from the very
     arrays that feed the markers, so they cannot drift out of step with it. */
  function buildDataTables(data) {
    const view = document.getElementById('view-home');
    if (!view) return;
    let host = document.getElementById('homeMapData');
    if (!host) {
      host = document.createElement('div');
      host.id = 'homeMapData';
      view.appendChild(host);
    }

    const rows = [...(data.flows || [])]
      .sort((a, b) => (b.count || 0) - (a.count || 0))
      .map((f) => [f.from, f.to, f.count || 0, f.items || 0]);
    A11y.dataTable({
      id: 'chartdata-map-flows', host,
      caption: 'מסלולי מסירה בין יישובים — מוצא, יעד, מספר התנועות ומספר החפצים בכל מסלול',
      columns: ['מוצא', 'יעד', 'תנועות', 'חפצים'],
      rows,
      label: 'הצג את נתוני מסלולי המסירה כטבלה',
    });

    const byCity = (kpiData && kpiData.byCity) || {};
    const volRows = Object.entries(byCity)
      .map(([name, v]) => ({ name, ...(v.out || {}) }))
      .filter((r) => r.deliveries > 0)
      .sort((a, b) => b.deliveries - a.deliveries)
      .map((r) => [r.name, r.deliveries || 0, r.items || 0, r.weightTon != null ? r.weightTon : '—']);
    A11y.dataTable({
      id: 'chartdata-map-volume', host,
      caption: 'כמויות שיצאו מכל יישוב — מסירות, חפצים ומשקל בטונות. '
        + 'הטבלה כוללת גם יישובים שאין להם מיקום על המפה.',
      columns: ['יישוב', 'מסירות', 'חפצים', 'משקל (טון)'],
      rows: volRows,
      label: 'הצג את נתוני הכמויות לפי יישוב כטבלה',
    });
  }

  function init(data) {
    kpiData = data.kpis || {};
    renderKpis(null);

    flows = (data.flows || []).map((f) => ({ ...f }));
    const allCities = [...new Set(flows.flatMap((f) => [f.from, f.to]))].sort();
    allCities.forEach((c) => (locColors[c] = councilColor(c)));

    map = L.map('map', { center: [31.22, 34.92], zoom: 10, zoomControl: false });
    watchSize(map, map.getContainer());
    L.control.zoom({ position: 'topleft' }).addTo(map);
    // CARTO's free basemap tiles now require an API key (they show an
    // "API KEY REQUIRED" watermark without one) — use Esri's light gray
    // canvas instead, a free no-key basemap with a similar light aesthetic.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; OpenStreetMap &copy; Esri', maxZoom: 19, maxNativeZoom: 16,
    }).addTo(map);

    const active = new Set(flows.flatMap((f) => [f.from, f.to]));
    Object.keys(locations).forEach((key) => {
      if (!active.has(key)) return;
      const loc = locations[key];
      L.circleMarker([loc.lat, loc.lng], {
        radius: 5, fillColor: councilColor(key), color: '#fff', weight: 2, fillOpacity: 0.9,
      }).addTo(map)
        .bindTooltip(key, { direction: 'top', className: 'custom-tooltip' })
        .on('click', () => {
          filters.location = filters.location === key ? null : key;
          updateMapVisibility();
        });
      L.marker([loc.lat, loc.lng], {
        keyboard: false,
        icon: L.divIcon({ className: 'location-label', html: key, iconSize: [90, 18], iconAnchor: [45, -8] }),
      }).addTo(map);
    });

    buildLegend();
    drawFlows();
    wireTabs();
    buildDataTables(data);
    setTimeout(() => map.invalidateSize(), 200);
  }

  return { init };
})();
