// Ember Relief Hub: front-end logic (no build step, no framework; Leaflet for the map).
// Data in:  window.MOCK (data/mock-feed.js + data/map-layers.js). Swap for your API, see README.
// Parsing:  window.ReliefParser (parser.js), a stand-in for the backend parser.
{
const M = window.MOCK, P = window.ReliefParser, CATS = P.CATS;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('erh.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('erh.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
const UTYPES = { road: ['Road', 'R'], smoke: ['Smoke', 'S'], fire: ['Fire seen', 'F'], signal: ['No signal', 'N'], shelter: ['Shelter', 'H'], power: ['Power out', 'P'], other: ['Other', 'i'] };
const FLAG = { children: 'Child', elderly: 'Senior', chronic: 'Chronic condition', access: 'Wheelchair / mobility', petFriendly: 'Pets OK' };

const S = {
  items: [], myOpens: {}, updates: [], zoneState: {}, selected: null, popupId: null, tab: 'q', live: true, sort: 'smart',
  pick: null, uLoc: null, view: 'all', uView: 'all', openCards: new Set(), follow: store.get('follow', true), zOpenSet: new Set(), queue: [...M.live], uQueue: [...M.liveUpdates], formN: 0, updN: 0, tick: 0,
  f: Object.assign({ cats: Object.keys(CATS), near: 'anywhere', loc: null, dist: 100, hideClaimed: true }, store.get('filters', {}))
};

// ---------- helpers ----------
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967295; }
function km(a, b) { const R = 6371, k = Math.PI / 180, dLa = (b.lat - a.lat) * k, dLn = (b.lng - a.lng) * k;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function ago(ts) { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min ago'; }
const short = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
const words = t => new Set(t.toLowerCase().match(/[a-zà-ÿ0-9#]{3,}/g) || []);
function jaccard(a, b) { let i = 0; for (const w of a) if (b.has(w)) i++; return i / ((a.size + b.size - i) || 1); }
function nearestTown(p) { let best = null, d = 1e9; for (const c of M.communities) { const x = km(p, c); if (x < d) { d = x; best = c.name; } } return { name: best, d }; }
const urlOf = i => i.url || 'https://example.com/mock-post/' + encodeURIComponent(i.id); // real data: the original post URL

// ---------- ingest: parse + de-duplicate ----------
function ingest(post) {
  const parsed = P.parsePost(post.text);
  const item = { ...parsed, ...post, ts: post.ts || Date.now() - (post.minutesAgo || 0) * 60000, status: 'open', dupes: [] };
  if (!M.towns[item.town]) item.town = parsed.town && M.towns[parsed.town] ? parsed.town : 'Hinton';
  if (item.lat == null) { // no geotag: place near the town (real data: use the post's location)
    const t = M.towns[item.town], a = hash(item.id) * Math.PI * 2, r = 0.008 + hash(item.id + 'r') * 0.03;
    item.lat = t.lat + Math.sin(a) * r; item.lng = t.lng + Math.cos(a) * r / 0.6;
  }
  item.w = words(item.text);
  const twin = S.items.find(o => o.status === 'open' && o.kind === item.kind && o.category === item.category && o.town === item.town && jaccard(o.w, item.w) >= 0.4);
  if (twin) { twin.dupes.push(item); return twin; }
  S.items.push(item);
  return item;
}
function addUpdate(u) { const x = { confirms: 0, resolved: false, ...u, ts: u.ts || Date.now() - (u.minutesAgo || 0) * 60000 }; S.updates.push(x); return x; }

// ---------- priority + attention ranking ----------
function priority(n) {
  let p = { critical: 50, high: 30, normal: 10 }[n.urgency];
  if (CATS[n.category].health) p += 15;
  for (const f of ['children', 'elderly', 'chronic', 'access']) if (n.flags[f]) p += 6;
  if (n.lang === 'fr') p += 4;
  return Math.min(99, p + Math.min(15, Math.round((Date.now() - n.ts) / 240000)));
}
const opens = i => (M.views[i.id] || 0) + (S.myOpens[i.id] || 0);
function rankInfo(i) {
  // Expected attention grows with priority. Opened far more than expected -> sink. Never opened -> lift.
  const p = priority(i), o = opens(i), sat = o / Math.max(5, p / 3);
  return { p, o, r: Math.round(p / (1 + sat) + (o === 0 ? 10 : 0)), state: o === 0 ? 'up' : sat >= 1 ? 'down' : '' };
}

// ---------- helper filters ----------
function helperLoc() {
  if (S.f.near === 'anywhere') return null;
  if (S.f.near === 'mine') return S.f.loc;
  return M.towns[S.f.near] || null;
}
const VIEWS = {
  critical: { label: 'Critical health requests', test: i => i.status === 'open' && i.urgency === 'critical' && CATS[i.category].health },
  unopened: { label: 'Requests no helper has opened', test: i => i.status === 'open' && opens(i) === 0 },
  offers: { label: 'Offers available' }
};
function requests() {
  const loc = helperLoc(), v = VIEWS[S.view]?.test ? VIEWS[S.view] : null;
  const rows = S.items.filter(i => i.kind === 'need' && i.status !== 'resolved' && (v ? v.test(i)
      : !(S.f.hideClaimed && i.status === 'claimed') && S.f.cats.includes(i.category)))
    .map(i => ({ i, ...rankInfo(i), d: loc ? km(loc, i) : null }))
    .filter(x => v || x.d == null || x.d <= S.f.dist);
  const cmp = { smart: (a, b) => b.r - a.r, prio: (a, b) => b.p - a.p, new: (a, b) => b.i.ts - a.i.ts,
                near: (a, b) => (a.d ?? 0) - (b.d ?? 0) || b.r - a.r }[S.sort];
  return rows.sort((a, b) => (a.i.status === 'claimed') - (b.i.status === 'claimed') || cmp(a, b));
}

// ---------- "possibly offline" detection ----------
const firePts = [...M.fires.flatMap(f => f.ring), ...M.hotspots].map(([lat, lng]) => ({ lat, lng }));
const towerUp = t => t.status !== 'down' && !S.updates.some(u => u.type === 'signal' && !u.resolved && km(u, t) < 10);
function zones() {
  const out = [];
  for (const c of M.communities) {
    if (c.evacuated) continue;
    const covered = M.towers.some(t => towerUp(t) && km(t, c) <= t.r);
    const down = M.towers.some(t => !towerUp(t) && km(t, c) <= t.r) || S.updates.some(u => u.type === 'signal' && !u.resolved && km(u, c) < 15);
    const fireKm = Math.min(...firePts.map(p => km(p, c))), exposure = Math.max(0, 1 - fireKm / 40);
    const recent = S.items.filter(i => Date.now() - i.ts < 6 * 3600e3 && km(i, c) < 12).length;
    const score = (covered ? 0 : 2) + (down ? 1 : 0) + exposure * 4;
    if (recent > 0 || score < 2 || S.zoneState[c.name] === 'reached') continue;
    const why = ['~' + c.pop.toLocaleString() + ' people', '0 requests in 6 h'];
    if (!covered) why.push('No cell coverage'); if (down) why.push('Tower reported down'); if (fireKm < 40) why.push('Fire ' + Math.round(fireKm) + ' km away');
    out.push({ c, score, why, sev: score >= 4 ? 'high' : score >= 2.5 ? 'medium' : 'low', state: S.zoneState[c.name] || null });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- map ----------
const map = L.map('map', { minZoom: 5, maxZoom: 17, zoomSnap: 0.5 });
map.fitBounds([[52.75, -119.4], [54.0, -116.1]]);
['base', 'dens', 'cov', 'fire', 'zone'].forEach((n, k) => { map.createPane(n).style.zIndex = 250 + k * 30; });
// Street tiles: Esri basemaps (no API key, and they load when index.html is opened straight from disk).
// OpenStreetMap's own tile servers block pages with no web address (file://), so that option needs a local server.
const dark = false; // the board uses a light theme
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community';
const gray = dark ? 'Dark_Gray' : 'Light_Gray';
const grayBase = L.tileLayer(`${ESRI}Canvas/World_${gray}_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: ESRI_ATTR });
const tiles = L.layerGroup([grayBase, L.tileLayer(`${ESRI}Canvas/World_${gray}_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 })]);
const topo = L.tileLayer(`${ESRI}World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 18, attribution: ESRI_ATTR });
const osmTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM_ATTR });
const offline = L.layerGroup();
const dens = L.layerGroup(), fires = L.layerGroup(), cov = L.layerGroup(), zonesL = L.layerGroup(),
      reqL = L.layerGroup(), offL = L.layerGroup(), updL = L.layerGroup(), helpL = L.layerGroup();
const T = n => [M.towns[n].lat, M.towns[n].lng];
// offline basemap: drawn from our own data, so the board works with no internet (tiles fail -> we switch)
L.polygon([[54.3, -120.5], [54.3, -118.7], [53.3, -117.75], [52.4, -116.95], [52.4, -120.5]], { pane: 'base', className: 'mtn', interactive: false }).addTo(offline);
for (const r of [[[52.62, -118.0], [52.88, -118.06], [53.1, -117.95], [53.3, -117.75], [53.42, -117.56], [53.65, -117.0], [53.9, -116.3], [54.2, -115.7]],
                 [[53.22, -115.1], [53.45, -114.1], [53.54, -113.5], [53.75, -113.0]]])
  L.polyline(r, { pane: 'base', className: 'river', interactive: false }).addTo(offline);
for (const r of [[T('Jasper'), [53.12, -117.9], T('Hinton'), T('Edson'), [53.6, -115.0], [53.55, -114.1], T('Edmonton')],
                 [T('Hinton'), [53.6, -118.2], [53.76, -118.72], T('Grande Cache')], [T('Hinton'), [53.2, -117.45], [52.99, -117.33]],
                 [T('Jasper'), [52.6, -117.9], [52.3, -117.6]], [T('Edson'), [53.22, -116.97]]])
  L.polyline(r, { pane: 'base', className: 'road', interactive: false }).addTo(offline);
L.polyline([T('Jasper'), [52.9, -118.65], T('Valemount')], { pane: 'base', className: 'closed' }).bindTooltip('Hwy 16 W closed').addTo(offline);
for (const c of M.communities) L.marker([c.lat, c.lng], { interactive: false, icon: L.divIcon({ className: 'divlbl', html: `<span class="town-lbl">${esc(c.name)}</span>`, iconSize: [0, 0], iconAnchor: [-6, 8] }) }).addTo(offline);
let tileErrs = 0;
grayBase.on('tileerror', () => { if (++tileErrs === 3 && map.hasLayer(tiles)) { map.removeLayer(tiles); offline.addTo(map); $('#legNote').textContent = 'Offline map: street tiles unreachable.'; } });
(navigator.onLine === false ? offline : tiles).addTo(map);

// population density: rings around each community (sample estimate; real: StatsCan dissemination-area polygons)
const densClass = v => v > 3000 ? 'd4' : v > 400 ? 'd3' : v > 40 ? 'd2' : v > 4 ? 'd1' : null;
for (const c of M.communities) for (const k of [3, 2.2, 1.5, 0.9, 0.4]) {
  const cls = densClass(c.pop * Math.exp(-(k * k) / 2) / Math.max(1, c.spread / 3)); if (!cls) continue;
  L.circle([c.lat, c.lng], { radius: c.spread * k * 1000, pane: 'dens', className: 'dens ' + cls, interactive: false }).addTo(dens);
}
// wildfires
for (const f of M.fires) L.polygon(f.ring, { pane: 'fire', className: 'fire' }).bindTooltip(`<b>${esc(f.name)}</b><br>${esc(f.status)} · sample perimeter`).addTo(fires);
for (const [lat, lng] of M.hotspots) L.circleMarker([lat, lng], { pane: 'fire', className: 'hot', radius: 4 }).bindTooltip('Satellite hotspot (sample)').addTo(fires);

[dens, fires, zonesL, reqL, offL, updL, helpL].forEach(l => l.addTo(map));
L.control.layers({ 'Street map': tiles, 'Terrain': topo, 'OpenStreetMap (needs a local server)': osmTiles, 'Offline map': offline },
  { 'Population density': dens, 'Wildfires': fires, 'Help requests': reqL, 'Community offers': offL, 'Possibly offline areas': zonesL,
    'Cell coverage': cov, 'Situation updates': updL, 'My help radius': helpL }, { collapsed: true }).addTo(map);
const legend = L.control({ position: 'bottomleft' });
legend.onAdd = () => { const d = L.DomUtil.create('div', 'legend');
  d.innerHTML = `<b>Population (approx.)</b><div class="ramp"><i style="background:var(--d1)"></i><i style="background:var(--d2)"></i><i style="background:var(--d3)"></i><i style="background:var(--d4)"></i></div>
    <i style="background:var(--ember);border-radius:50%"></i>Help request<br><i style="background:var(--offer);transform:rotate(45deg) scale(.8)"></i>Offer<br>
    <i style="background:color-mix(in srgb,var(--ember) 35%,transparent);border:1px solid var(--ember)"></i>Wildfire<br>
    <i style="border:2px dashed var(--dead);border-radius:50%"></i>Possibly offline<br><i style="background:#3c444b;border-radius:3px"></i>Situation update
    <div class="note" id="legNote">Sample data for a simulated evacuation.</div>`;
  L.DomEvent.disableClickPropagation(d); return d; };
legend.addTo(map);

const markers = {};
let redrawing = false;
map.on('popupclose', () => { if (!redrawing) S.popupId = null; });
let followTimer = null;
map.on('moveend', () => { if (!S.follow) return; clearTimeout(followTimer); followTimer = setTimeout(renderPanel, 150); });
function popupHTML(x) {
  const i = x.i;
  return `<p><b>${esc(CATS[i.category].label)}</b> · ${esc(i.town)} · ${esc(i.handle)}</p><p>${esc(i.text)}</p>
    <p>Priority ${x.p} · opened by ${x.o} helper${x.o === 1 ? '' : 's'}</p>
    <a class="btnlink" href="${esc(urlOf(i))}" target="_blank" rel="noopener" data-open="${esc(i.id)}">Open original post ↗</a>`;
}
function drawMap() {
  redrawing = true;
  [reqL, offL, updL, zonesL, cov, helpL].forEach(l => l.clearLayers());
  for (const k in markers) delete markers[k];
  for (const t of M.towers) {
    const up = towerUp(t);
    L.circle([t.lat, t.lng], { radius: t.r * 1000, pane: 'cov', className: 'cov' + (up ? '' : ' down'), interactive: false }).addTo(cov);
    if (!up) L.marker([t.lat, t.lng], { icon: L.divIcon({ className: 'divlbl', html: '<span class="tower-x">×</span>', iconSize: [14, 14], iconAnchor: [7, 8] }) })
      .bindTooltip(`${esc(t.name)} cell tower: reported down`).addTo(cov);
  }
  for (const z of zones()) {
    L.circle([z.c.lat, z.c.lng], { radius: 7000, pane: 'zone', className: 'deadzone ' + z.sev })
      .bindTooltip(`Possibly offline · ${esc(z.c.name)}`, { permanent: z.sev === 'high', direction: 'top', className: 'zone-lbl', offset: [0, -6] })
      .on('click', () => { if (S.pick) return; S.zOpenSet.add(z.c.name); setTab('z'); renderPanel(); document.querySelector(`.zone[data-zone="${CSS.escape(z.c.name)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); })
      .addTo(zonesL);
  }
  for (const o of S.items.filter(i => i.kind === 'offer' && i.status === 'open'))
    L.marker([o.lat, o.lng], { icon: L.divIcon({ className: 'divlbl', html: '<div class="offer-ic"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }) })
      .bindTooltip(`<b>Offer · ${esc(CATS[o.category].label)}</b><br>${esc(o.handle)}: ${esc(short(o.text, 80))}`).addTo(offL);
  for (const x of requests()) {
    const i = x.i, cls = 'pin-need' + (i.urgency === 'critical' ? ' crit' : '') + (i.status === 'claimed' ? ' claimed' : '') + (S.selected === i.id ? ' sel' : '');
    const m = L.circleMarker([i.lat, i.lng], { radius: 5 + x.p / 15, className: cls })
      .bindPopup(popupHTML(x), { maxWidth: 280 })
      .on('click', () => { if (S.pick) return; S.selected = i.id; S.popupId = i.id; renderPanel(); setTab('q');
        document.querySelector(`.req[data-id="${CSS.escape(i.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); })
      .addTo(reqL);
    markers[i.id] = m;
  }
  for (const u of S.updates.filter(u => !u.resolved)) {
    const [label, ch] = UTYPES[u.type] || UTYPES.other;
    L.marker([u.lat, u.lng], { icon: L.divIcon({ className: 'divlbl', html: `<div class="upd-ic ${u.type}">${ch}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) })
      .bindTooltip(`<b>${label}</b> · ${ago(u.ts)}<br>${esc(short(u.text, 90))}`)
      .on('click', () => { if (S.pick) return; setTab('u'); document.querySelector(`.upd[data-id="${CSS.escape(u.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); })
      .addTo(updL);
  }
  const loc = helperLoc();
  if (loc) {
    L.circle([loc.lat, loc.lng], { radius: S.f.dist * 1000, className: 'helper-r', interactive: false }).addTo(helpL);
    L.circleMarker([loc.lat, loc.lng], { radius: 7, className: 'helper-dot' }).bindTooltip('Your help location').addTo(helpL);
  }
  if (S.popupId && markers[S.popupId]) markers[S.popupId].openPopup();
  redrawing = false;
}

// ---------- panel ----------
function renderHeader() {
  const open = S.items.filter(i => i.kind === 'need' && i.status === 'open');
  const crit = open.filter(i => i.urgency === 'critical' && CATS[i.category].health), z = zones();
  $('#headline').textContent = `${crit.length} critical health request${crit.length === 1 ? '' : 's'} waiting · ${z.length} area${z.length === 1 ? '' : 's'} may be cut off`;
  const st = [['all', open.length, 'Open requests', ''], ['critical', crit.length, 'Critical health requests', 'hot'],
              ['unopened', open.filter(i => opens(i) === 0).length, 'Never opened by a helper', ''], ['offline', z.length, 'Possibly offline areas', 'dead'],
              ['offers', S.items.filter(i => i.kind === 'offer' && i.status === 'open').length, 'Offers available', ''],
              ['recent', S.updates.filter(u => !u.resolved && Date.now() - u.ts < 3600e3).length, 'Updates in the last hour', '']];
  $('#stats').innerHTML = st.map(([go, v, l, c]) => `<button type="button" role="menuitem" class="sitem ${c}" data-go="${go}"><span class="num">${v}</span><span>${l}</span><span class="go" aria-hidden="true">›</span></button>`).join('');
}
function zonesHTML() {
  const z = zones();
  if (!z.length) return '<p class="empty">No areas flagged right now.</p>';
  const act = { checkin: 'Remote check-in started', flagged: 'Flagged to coordinator' };
  return z.map(x => {
    const brief = [x.why[0], x.why.find(w => w.startsWith('Fire')), x.why.includes('Tower reported down') ? 'tower down' : x.why.includes('No cell coverage') ? 'no signal' : null].filter(Boolean).join(' · ');
    return `<details class="zone sev-${x.sev}" data-zone="${esc(x.c.name)}"${S.zOpenSet.has(x.c.name) ? ' open' : ''}>
      <summary><span class="zname"><b>${esc(x.c.name)}</b><small>${esc(brief)}${x.state ? ' · ' + act[x.state] : ''}</small></span>
        <span class="sev ${x.sev}">${x.sev === 'high' ? 'High' : x.sev === 'medium' ? 'Medium' : 'Low'}</span></summary>
      <div class="zbody">
        <p>Why it's flagged:</p><div class="why">${x.why.map(w => `<span>${esc(w)}</span>`).join('')}</div>
        ${x.state ? `<p><b>${act[x.state]}</b> · ${ago(S.zoneState[x.c.name + ':ts'])}</p>` : ''}
        <p class="safety">No reports does not mean no need. Check in remotely or flag it to a coordinator. Don't send untrained volunteers into active fire areas.</p>
        <div class="acts">${x.state !== 'checkin' ? `<button data-zact="checkin">Check in remotely (call / SMS)</button>` : ''}
          ${x.state !== 'flagged' ? `<button data-zact="flagged">Flag to coordinator</button>` : ''}
          <button data-zact="reached">Mark reached</button><button data-zact="map">Show on map</button></div>
      </div>
    </details>`; }).join('');
}
function offerHTML(o) {
  const flags = Object.entries(FLAG).filter(([k]) => o.flags[k]).map(([, l]) => `<span class="tag">${l}</span>`).join('');
  return `<article class="req offer-card" data-offer="${esc(o.id)}" tabindex="0">
    <div class="prio off"><b>${o.capacity || '·'}</b><small>${o.capacity ? 'spots' : 'offer'}</small></div>
    <div class="rmain"><h3 class="rtitle">${CATS[o.category].label}</h3><p class="rloc">${esc(o.town)}</p>
      <div class="tags"><span class="tag off">Offer</span>${flags}</div></div>
    <details class="more"${S.openCards.has(o.id) ? ' open' : ''} data-card="${esc(o.id)}"><summary>Details</summary>
      <p class="txt">${esc(o.text)}</p><p class="meta">Posted ${ago(o.ts)} via ${esc(o.source)} · ${esc(o.handle)}</p>
      <div class="acts"><a href="${esc(urlOf(o))}" target="_blank" rel="noopener" data-open="${esc(o.id)}">Open post ↗</a></div></details>
  </article>`;
}
function reqHTML(x) {
  const i = x.i;
  const flags = Object.entries(FLAG).filter(([k]) => i.flags[k]).map(([, l]) => `<span class="tag">${l}</span>`).join('');
  const att = x.state === 'up' ? 'Moved up: no helper has opened this yet'
    : x.state === 'down' ? `Moved down: ${x.o} helpers already opened it` : `Opened by ${x.o} helper${x.o === 1 ? '' : 's'}`;
  const fresh = i.fresh && Date.now() - i.fresh < 6000 ? ' fresh' : '';
  return `<article class="req${S.selected === i.id ? ' sel' : ''}${i.status === 'claimed' ? ' claimed' : ''}${fresh}" data-id="${esc(i.id)}" tabindex="0">
    <div class="prio${i.urgency === 'critical' ? ' crit' : ''}"><b>${x.p}</b><small>priority</small></div>
    <div class="rmain">
      <h3 class="rtitle">${CATS[i.category].label}</h3>
      <p class="rloc">${esc(i.town)}${x.d != null ? ' · ' + Math.round(x.d) + ' km from you' : ''}</p>
      <div class="tags">${i.urgency !== 'normal' ? `<span class="tag ${i.urgency}">${i.urgency === 'critical' ? 'Critical' : 'High'}</span>` : ''}
        ${flags}${i.lang === 'fr' ? '<span class="tag">Français</span>' : ''}${i.capacity ? `<span class="tag">For ${i.capacity}</span>` : ''}
        ${i.status === 'claimed' ? '<span class="tag claimed-tag">Claimed by you</span>' : ''}</div>
    </div>
    <details class="more"${S.openCards.has(i.id) ? ' open' : ''} data-card="${esc(i.id)}">
      <summary>Details</summary>
      <p class="txt">${esc(i.text)}</p>
      <p class="att ${x.state}">Why it's here: ${att}</p>
      <p class="meta">Posted ${ago(i.ts)} via ${esc(i.source)} · ${esc(i.handle)}${i.dupes.length ? ` · ${i.dupes.length} duplicate post${i.dupes.length > 1 ? 's' : ''} merged` : ''}</p>
      <div class="acts"><a href="${esc(urlOf(i))}" target="_blank" rel="noopener" data-open="${esc(i.id)}">Open post ↗</a>
        ${i.status === 'claimed' ? `<button data-act="release">Release</button>` : `<button data-act="claim">I'll help</button>`}
        <button data-act="resolve">Resolved</button></div>
    </details>
  </article>`;
}
function updHTML(u) {
  const [label] = UTYPES[u.type] || UTYPES.other, nt = nearestTown(u);
  const fresh = u.fresh && Date.now() - u.fresh < 6000 ? ' fresh' : '';
  return `<article class="upd${Date.now() - u.ts > 3 * 3600e3 ? ' old' : ''}${fresh}" data-id="${esc(u.id)}" tabindex="0">
    <header><span class="ut ${u.type}">${label}</span><span>${nt.d < 3 ? 'in ' + esc(nt.name) : Math.round(nt.d) + ' km from ' + esc(nt.name)}</span><span>· ${esc(u.by)}</span><span>· ${ago(u.ts)}</span></header>
    <p>${esc(u.text)}</p>
    <div class="acts"><button data-uact="confirm">Still true (${u.confirms})</button><button data-uact="resolve">No longer true</button></div>
  </article>`;
}
// Follow the map: items inside the current map view first, the rest below a divider (order kept within each group)
function byMapView(list, pt, render) {
  if (!S.follow) { $('#followTxt').textContent = ''; return list.map(render).join(''); }
  const b = map.getBounds(), inside = [], outside = [];
  for (const x of list) (b.contains([pt(x).lat, pt(x).lng]) ? inside : outside).push(x);
  $('#followTxt').textContent = `${inside.length} on the map · ${outside.length} elsewhere`;
  return (inside.length ? inside.map(render).join('') : '<p class="empty">Nothing in this part of the map. Zoom out or pan to see more.</p>')
    + (outside.length ? `<div class="divider"><span>Outside the map view (${outside.length})</span><button type="button" data-fit="1">Zoom map to show all</button></div>`
      + `<div class="outside list">${outside.map(render).join('')}</div>` : '');
}
function renderPanel() {
  renderHeader();
  const v = VIEWS[S.view];
  let html, n;
  if (S.view === 'offers') {
    const offs = S.items.filter(i => i.kind === 'offer' && i.status === 'open').sort((a, b) => b.ts - a.ts);
    n = offs.length; html = offs.length ? byMapView(offs, o => o, offerHTML) : '<p class="empty">No open offers right now.</p>';
  } else {
    const rows = requests(); n = rows.length;
    html = rows.length ? byMapView(rows, x => x.i, reqHTML) : `<p class="empty">${v ? 'Nothing here right now.' : 'No requests match your filters. Try a wider distance or more help types.'}</p>`;
  }
  $('#qCount').textContent = n;
  $('#viewbar').innerHTML = v ? `<div class="viewbar"><span>Showing <b>${v.label}</b> (${n})<small>Your helper filters are paused for this view.</small></span><button type="button" data-clear="q">Back to full queue</button></div>` : '';
  $('#queue').innerHTML = html;
  const z = zones(); $('#zCount').textContent = z.length; $('#zones').innerHTML = zonesHTML();
  const ups = S.updates.filter(u => !u.resolved && (S.uView !== 'hour' || Date.now() - u.ts < 3600e3)).sort((a, b) => b.ts - a.ts);
  $('#uCount').textContent = S.updates.filter(u => !u.resolved).length;
  $('#uviewbar').innerHTML = S.uView === 'hour' ? `<div class="viewbar"><span>Showing <b>updates from the last hour</b> (${ups.length})</span><button type="button" data-clear="u">Show all updates</button></div>` : '';
  $('#updates').innerHTML = ups.length ? ups.map(updHTML).join('') : '<p class="empty">No live updates yet.</p>';
}
function renderAll() { renderPanel(); drawMap(); }

// ---------- filters UI ----------
function saveFilters() { store.set('filters', S.f); }
function renderFilters() {
  $('#chips').innerHTML = Object.entries(CATS).map(([k, c]) => `<button type="button" class="chip" data-cat="${k}" aria-pressed="${S.f.cats.includes(k)}">${c.label}</button>`).join('');
  $('#catAll').textContent = S.f.cats.length === Object.keys(CATS).length ? 'Clear all' : 'Select all';
  const towns = Object.keys(M.towns).filter(t => t !== 'Jasper');
  $('#near').innerHTML = `<option value="anywhere">Anywhere</option>${S.f.loc ? '<option value="mine">My spot</option>' : ''}
    ${towns.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}<option value="gps">Use my location</option><option value="pick">Pick on the map…</option>`;
  $('#near').value = S.f.near; $('#dist').value = S.f.dist; $('#dist').disabled = S.f.near === 'anywhere';
  $('#distOut').textContent = S.f.near === 'anywhere' ? 'any distance' : S.f.dist + ' km';
  $('#hideClaimed').checked = S.f.hideClaimed;
}
function setMine(lat, lng) { S.f.loc = { lat, lng }; S.f.near = 'mine'; saveFilters(); renderFilters(); renderAll(); map.flyTo([lat, lng], 9); }
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; const k = b.dataset.cat;
  S.f.cats = S.f.cats.includes(k) ? S.f.cats.filter(c => c !== k) : [...S.f.cats, k]; saveFilters(); renderFilters(); renderAll(); });
$('#catAll').addEventListener('click', () => { S.f.cats = S.f.cats.length === Object.keys(CATS).length ? [] : Object.keys(CATS); saveFilters(); renderFilters(); renderAll(); });
$('#near').addEventListener('change', e => {
  const v = e.target.value;
  if (v === 'gps') {
    renderFilters();
    if (!navigator.geolocation) { toast('Location is not available here. Pick a spot on the map instead.'); return; }
    navigator.geolocation.getCurrentPosition(p => setMine(p.coords.latitude, p.coords.longitude), () => toast('Could not get your location. Pick a spot on the map instead.'), { timeout: 8000 });
    return;
  }
  if (v === 'pick') { renderFilters(); startPick('helper', 'Click the map where you can help from'); return; }
  S.f.near = v; saveFilters(); renderFilters(); renderAll();
  const loc = helperLoc(); if (loc) map.flyTo([loc.lat, loc.lng], 8);
});
$('#dist').addEventListener('input', e => { S.f.dist = Number(e.target.value); $('#distOut').textContent = S.f.dist + ' km'; saveFilters(); renderAll(); });
$('#hideClaimed').addEventListener('change', e => { S.f.hideClaimed = e.target.checked; saveFilters(); renderAll(); });
$('#helper').addEventListener('submit', e => e.preventDefault());
$('#sort').addEventListener('change', e => { S.sort = e.target.value; renderPanel(); });
$('#follow').checked = S.follow;
$('#follow').addEventListener('change', e => { S.follow = e.target.checked; store.set('follow', S.follow); renderPanel(); });
$('#queue').addEventListener('click', e => {
  if (!e.target.closest('[data-fit]')) return;
  const pts = (S.view === 'offers' ? S.items.filter(i => i.kind === 'offer' && i.status === 'open') : requests().map(x => x.i)).map(i => [i.lat, i.lng]);
  if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 11 });
}, true);

// ---------- map picking ----------
function startPick(kind, msg) { S.pick = kind; $('#pickTxt').textContent = msg; $('#pickhint').hidden = false; map.getContainer().style.cursor = 'crosshair'; }
function endPick() { S.pick = null; $('#pickhint').hidden = true; map.getContainer().style.cursor = ''; }
$('#pickCancel').addEventListener('click', () => { if (S.pick === 'update') $('#uloc').value = 'centre'; endPick(); });
map.on('click', e => {
  if (!S.pick) return;
  const kind = S.pick; endPick();
  if (kind === 'helper') setMine(e.latlng.lat, e.latlng.lng);
  else { S.uLoc = { lat: e.latlng.lat, lng: e.latlng.lng }; const nt = nearestTown(S.uLoc); $('#ulocTxt').textContent = `Location set ${nt.d < 3 ? 'in ' + nt.name : Math.round(nt.d) + ' km from ' + nt.name}`; }
});

// ---------- tabs ----------
function setTab(t) { S.tab = t; for (const k of ['Q', 'U', 'Z']) { $('#tab' + k).setAttribute('aria-selected', t === k.toLowerCase()); $('#pane' + k).hidden = t !== k.toLowerCase(); } }
$('#tabQ').addEventListener('click', () => setTab('q'));
$('#tabU').addEventListener('click', () => setTab('u'));
$('#tabZ').addEventListener('click', () => setTab('z'));

// ---------- status menu: each status opens its related view ----------
function go(where) {
  $('#smenu').open = false;
  if (where === 'offline') { setTab('z'); }
  else if (where === 'recent') { S.uView = 'hour'; setTab('u'); }
  else { S.view = where === 'all' ? 'all' : where; setTab('q'); if (where === 'offers') map.addLayer(offL); }
  renderAll();
  $('.tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('#stats').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
document.addEventListener('click', e => { if ($('#smenu').open && !e.target.closest('#smenu')) $('#smenu').open = false; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#smenu').open = false; });
$('.panel').addEventListener('click', e => { const b = e.target.closest('[data-clear]'); if (!b) return;
  if (b.dataset.clear === 'q') S.view = 'all'; else S.uView = 'all'; renderAll(); });

// ---------- actions ----------
let undoFn = null, toastTimer = null;
function toast(msg, undo) { $('#toastTxt').textContent = msg; $('#toast').hidden = false; undoFn = undo || null; $('#toastBtn').hidden = !undo;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 6000); }
$('#toastBtn').addEventListener('click', () => { if (undoFn) undoFn(); $('#toast').hidden = true; renderAll(); });
const byId = id => S.items.find(i => i.id === id);

// Count every click on an "Open post" link (real app: POST /api/requests/:id/open so all helpers share the count)
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-open]'); if (!a) return;
  const id = a.dataset.open; S.myOpens[id] = (S.myOpens[id] || 0) + 1;
  setTimeout(renderAll, 60);
});
$('#queue').addEventListener('toggle', e => { const id = e.target.dataset?.card; if (id) e.target.open ? S.openCards.add(id) : S.openCards.delete(id); }, true);
$('#queue').addEventListener('click', e => {
  if (e.target.closest('a') || e.target.closest('summary')) return;
  const oc = e.target.closest('.offer-card'); if (oc) { if (!e.target.closest('.more')) { const o = byId(oc.dataset.offer); map.flyTo([o.lat, o.lng], 12); } return; }
  const card = e.target.closest('.req'); if (!card) return;
  const i = byId(card.dataset.id), b = e.target.closest('button');
  if (b) {
    const prev = i.status;
    if (b.dataset.act === 'claim') { i.status = 'claimed'; toast(`You're helping ${i.handle}. Open the post to reach them.`, () => { i.status = prev; }); }
    if (b.dataset.act === 'release') i.status = 'open';
    if (b.dataset.act === 'resolve') { i.status = 'resolved'; toast(`Marked resolved: ${i.handle}`, () => { i.status = prev; }); }
    renderAll(); return;
  }
  if (e.target.closest('.more')) return;
  S.selected = i.id; S.popupId = i.id; renderAll();
  map.flyTo([i.lat, i.lng], Math.max(map.getZoom(), 11));
  map.once('moveend', () => markers[i.id]?.openPopup());
});
$('#queue').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('req')) e.target.click(); });
$('#zones').addEventListener('toggle', e => { const n = e.target.dataset.zone; if (n) e.target.open ? S.zOpenSet.add(n) : S.zOpenSet.delete(n); }, true);
$('#zones').addEventListener('click', e => {
  const z = e.target.closest('.zone'); if (!z) return;
  const name = z.dataset.zone, b = e.target.closest('button'), c = M.communities.find(x => x.name === name);
  if (b?.dataset.zact === 'map') { map.flyTo([c.lat, c.lng], 11); return; }
  if (b) {
    const prev = S.zoneState[name];
    S.zoneState[name] = b.dataset.zact; S.zoneState[name + ':ts'] = Date.now();
    const msg = { checkin: `Remote check-in started for ${name}`, flagged: `${name} flagged to the coordinator`, reached: `${name} marked as reached` }[b.dataset.zact];
    toast(msg, () => { S.zoneState[name] = prev; }); renderAll();
  }
});
$('#updates').addEventListener('click', e => {
  const card = e.target.closest('.upd'); if (!card) return;
  const u = S.updates.find(x => x.id === card.dataset.id), b = e.target.closest('button');
  if (b?.dataset.uact === 'confirm') { u.confirms++; renderPanel(); return; }
  if (b?.dataset.uact === 'resolve') { u.resolved = true; toast('Update marked no longer true', () => { u.resolved = false; }); renderAll(); return; }
  map.flyTo([u.lat, u.lng], 12);
});

// evacuee request form
$('#rtown').innerHTML = Object.keys(M.towns).filter(t => t !== 'Jasper').map(t => `<option>${esc(t)}</option>`).join('');
$('#rform').addEventListener('submit', e => {
  e.preventDefault(); const text = $('#rtext').value.trim(); if (!text) return;
  const it = ingest({ id: 'form-' + (++S.formN), source: 'Hub form', handle: 'Hub form #' + S.formN, town: $('#rtown').value, text, minutesAgo: 0 });
  it.fresh = Date.now(); $('#rtext').value = ''; S.selected = it.id;
  toast(it.kind === 'need' ? `Posted. Read as: ${CATS[it.category].label}, ${it.urgency} urgency` : `Posted as an offer: ${CATS[it.category].label}`);
  renderAll();
});
// situation update form
$('#utype').innerHTML = Object.entries(UTYPES).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('');
$('#uloc').innerHTML = '<option value="centre">Centre of the map view</option><option value="pick">Pick on the map…</option>' +
  Object.keys(M.towns).map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
$('#uloc').addEventListener('change', e => { $('#ulocTxt').textContent = ''; S.uLoc = null; if (e.target.value === 'pick') startPick('update', 'Click the map where this is happening'); });
$('#uform').addEventListener('submit', e => {
  e.preventDefault(); const text = $('#utext').value.trim(); if (!text) return;
  const v = $('#uloc').value; let loc;
  if (v === 'pick') { if (!S.uLoc) { startPick('update', 'Click the map where this is happening'); return; } loc = S.uLoc; }
  else if (v === 'centre') { const c = map.getCenter(); loc = { lat: c.lat, lng: c.lng }; }
  else loc = { lat: M.towns[v].lat + (Math.random() - 0.5) * 0.01, lng: M.towns[v].lng + (Math.random() - 0.5) * 0.016 };
  const u = addUpdate({ id: 'you-' + (++S.updN), type: $('#utype').value, ...loc, by: 'You', text }); u.fresh = Date.now();
  $('#utext').value = ''; $('#ulocTxt').textContent = ''; S.uLoc = null; $('#uloc').value = 'centre';
  const before = zones().length; renderAll(); map.flyTo([u.lat, u.lng], Math.max(map.getZoom(), 10));
  toast(u.type === 'signal' && zones().length >= before ? 'Update posted. Nearby areas are re-checked for lost signal.' : 'Update posted to the map');
});
$('#live').addEventListener('click', () => { S.live = !S.live; $('#live').setAttribute('aria-pressed', S.live); $('#liveTxt').textContent = S.live ? 'Live feed on' : 'Live feed paused'; });

// ---------- boot + simulated live stream ----------
[...M.initial].sort((a, b) => b.minutesAgo - a.minutesAgo).forEach(ingest);
M.updates.forEach(addUpdate);
renderFilters(); renderAll();
setInterval(() => {
  if (!S.live) return;
  S.tick++;
  if (S.tick % 3 === 0 && S.uQueue.length) { const u = addUpdate({ ...S.uQueue.shift(), minutesAgo: 0 }); u.fresh = Date.now();
    $('#announce').textContent = `New update: ${UTYPES[u.type][0]} near ${nearestTown(u).name}`; }
  else if (S.queue.length) { const it = ingest({ ...S.queue.shift(), minutesAgo: 0 }); it.fresh = Date.now();
    $('#announce').textContent = `New ${it.kind} from ${it.source}: ${CATS[it.category].label} in ${it.town}`; }
  else return;
  renderAll();
}, 7000);
setInterval(renderPanel, 30000);
}
