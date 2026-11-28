// Ember Relief Hub: the dashboard. No build step, no framework; Leaflet for the map.
// Everything on screen comes from the backend (see docs/frontend_api.md).
{
// ---------- config ----------
// Served by the backend at /board/ -> same origin. Opened any other way -> the default local API.
// Override with ?api=http://host:port
const API = new URLSearchParams(location.search).get('api')
  || (location.pathname.startsWith('/board') ? '' : 'http://127.0.0.1:8000');
const EVENT = 'sk_2025_north';
const TICK_MS = 6000, POLL_MS = 20000;
const DEMO_POSTS = 60;   // posts loaded by "Reset demo" (the server also loads them at startup)
const REMOTE = 0.6;      // hard_to_reach at or above this is labelled "Remote" (backend HIGH_BARRIER)
const MIN_FIRE_KM2 = 10; // burned areas smaller than this are not drawn (105 circles cover 97% of the area)

const AID = {
  accommodation: 'Accommodation', transportation: 'Transportation', accessible_transport: 'Accessible transport',
  food_water: 'Food and water', supplies_goods: 'Supplies', financial_donation: 'Financial donation',
  in_kind_donation: 'Donated goods', volunteer_labour: 'Volunteer help', animal_care: 'Animal care',
  childcare: 'Childcare', employment: 'Employment', information_navigation: 'Information',
  emotional_social_support: 'Emotional support', medical_health: 'Medical', chronic_care_medication: 'Medication refill',
  mobility_disability_support: 'Mobility support', equipment_tools: 'Equipment', other: 'Other'
};
const HEALTH = new Set(['medical_health', 'chronic_care_medication', 'accessible_transport', 'mobility_disability_support']);
// Filter chips: the 18 aid types grouped into what a helper would pick.
const GROUPS = {
  meds: ['Medication', ['chronic_care_medication']],
  medical: ['Medical', ['medical_health']],
  mobility: ['Mobility & accessible rides', ['accessible_transport', 'mobility_disability_support']],
  shelter: ['Shelter', ['accommodation']],
  rides: ['Rides', ['transportation']],
  food: ['Food & water', ['food_water']],
  supplies: ['Supplies & donations', ['supplies_goods', 'in_kind_donation', 'equipment_tools']],
  care: ['Childcare & pets', ['childcare', 'animal_care']],
  support: ['Information & support', ['information_navigation', 'emotional_social_support']],
  other: ['Other', ['financial_donation', 'volunteer_labour', 'employment', 'other']]
};
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, [, types]]) => types.map(t => [t, g])));
const URG = { immediate: 'Immediate', short_term: 'Next few days', ongoing_recovery: 'Recovery' };
const FLAGS = { medication: 'needs medication', mobility: 'mobility needs', no_vehicle: 'no vehicle', oxygen: 'oxygen',
                dialysis: 'dialysis', stretcher: 'stretcher transport', other_clinical: 'other clinical' };
const FLAG_LABEL = { medication: 'Needs medication', mobility: 'Mobility needs', no_vehicle: 'No vehicle', oxygen: 'Oxygen',
                     dialysis: 'Dialysis', stretcher: 'Stretcher transport', other_clinical: 'Other clinical' };
const CHANNEL = { reddit: 'Reddit', youtube_comment: 'YouTube', sms: 'SMS', phone_transcript: 'Phone call', intake_form: 'Intake form' };
const BAND = { inside_or_adjacent: 'inside or next to the fire', '0-25km': 'within 25 km of the fire',
               '25-100km': '25–100 km from the fire', '100-200km': '100–200 km from the fire', unknown: 'distance to fire unknown' };
const OFFLINE_NOTE = 'People here cannot post or receive messages. Reach them through local emergency services or radio. Do not travel into the fire zone.';

// ---------- small helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('erh.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('erh.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isHealth = n => HEALTH.has(n.aid_type) || n.health_flags.some(f => f !== 'no_vehicle');
const clock = iso => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const postLink = id => id ? `<a class="srclink" href="post.html?id=${encodeURIComponent(id)}${API ? '&api=' + encodeURIComponent(API) : ''}" target="_blank" rel="noopener">Original post ↗</a>` : '';
const sep = '<span class="sep" aria-hidden="true"> · </span>';
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967295; }
function km(a, b) { const R = 6371, k = Math.PI / 180, dLa = (b.lat - a.lat) * k, dLn = (b.lng - a.lng) * k;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }

async function api(path, opts = {}) {
  const res = await fetch(API + path, { method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data && data.detail;
    const msg = Array.isArray(d) ? d.map(e => `${e.loc?.[e.loc.length - 1]}: ${e.msg}`).join('; ') : d || `HTTP ${res.status}`;
    const err = new Error(msg); err.status = res.status; throw err;
  }
  return data;
}

// ---------- state ----------
const S = {
  communities: {},          // name -> CommunityInfo (+lat/lon) for this event
  pop: {}, popYear: null,   // name -> rough resident estimate (sample data)
  cards: [], needs: [], offers: [], outages: [], log: [],
  feed: [], live: false, busy: false, offline: false,
  tab: 'q', view: 'all', sort: 'priority', selected: null, popupId: null,
  openCards: new Set(), armed: null,
  follow: local.get('follow', false),
  helper: local.get('helper', ''),
  f: Object.assign({ groups: Object.keys(GROUPS), near: 'anywhere', dist: 200, hideTaken: true }, local.get('filters', {})),
  myOffers: local.get(`offers.${EVENT}`, []), myNeeds: local.get(`needs.${EVENT}`, []),
  mine: { offers: {}, needs: {} }   // id -> latest /suggestions or /needs/{id} response
};
const helperName = () => S.helper.trim() || 'A helper';

// Positions: we only know the community, so markers sit at a fixed offset (from the id) around its point.
function pos(item) {
  const c = S.communities[item.community];
  if (!c) return null;
  const a = hash(item.id) * Math.PI * 2, r = 0.012 + hash(item.id + 'r') * 0.05;
  return { lat: c.lat + Math.sin(a) * r, lng: c.lon + Math.cos(a) * r / 0.55 };
}
const commPt = name => { const c = S.communities[name]; return c ? { lat: c.lat, lng: c.lon } : null; };
const inFire = name => S.communities[name]?.distance_band === 'inside_or_adjacent';

// ---------- map ----------
const map = L.map('map', { minZoom: 4, maxZoom: 16, zoomSnap: 0.5 });
map.setView([55.3, -105.5], 6);
['fire', 'zone'].forEach((n, k) => { map.createPane(n).style.zIndex = 350 + k * 20; });
map.createPane('labels').style.zIndex = 640;  // town names above the markers
map.getPane('labels').style.pointerEvents = 'none';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community';
// Terrain is the default. The light map has no place labels: the board draws its own community names.
const topo = L.tileLayer(`${ESRI}World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 18, attribution: ESRI_ATTR }).addTo(map);
const light = L.tileLayer(`${ESRI}Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: ESRI_ATTR });
const satellite = L.tileLayer(`${ESRI}World_Imagery/MapServer/tile/{z}/{y}/{x}`,
  { maxZoom: 18, attribution: 'Imagery &copy; <a href="https://www.esri.com">Esri</a>, Maxar, Earthstar Geographics, and the GIS user community' });
const fireL = L.layerGroup(), commL = L.layerGroup(), zonesL = L.layerGroup(), needL = L.layerGroup(),
      offerL = L.layerGroup(), nearL = L.layerGroup();
[fireL, commL, zonesL, offerL, needL, nearL].forEach(l => l.addTo(map));
L.control.layers({ 'Terrain': topo, 'Light map': light, 'Satellite': satellite },
  { 'Burned areas (2025)': fireL, 'Communities': commL, 'Requests': needL, 'Offers': offerL,
    'Offline communities': zonesL, 'Distance filter': nearL }, { collapsed: true }).addTo(map);
const legend = L.control({ position: 'bottomleft' });
legend.onAdd = () => { const d = L.DomUtil.create('div', 'legend');
  d.innerHTML = `<ul>
      <li><i class="lg-need"></i>Request for help</li>
      <li><i class="lg-med">✚</i>Medical: sent to health services</li>
      <li><i class="lg-offer"></i>Offer of help</li>
      <li><i class="lg-zone"></i>Offline: no phone or internet</li>
      <li><i class="lg-fire"></i>Burned area, 2025</li>
    </ul><p>Locations are approximate, by community.</p>`;
  L.DomEvent.disableClickPropagation(d); return d; };
legend.addTo(map);
let followTimer = null;
map.on('moveend', () => { if (!S.follow) return; clearTimeout(followTimer); followTimer = setTimeout(renderQueue, 150); });

// Each burned area becomes one red circle with the same area, centred on the area's centroid.
function fireCircles(geojson) {
  const out = [];
  for (const f of geojson.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      const ring = rings[0];
      let a = 0, cx = 0, cy = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x0, y0] = ring[j], [x1, y1] = ring[i], cr = x0 * y1 - x1 * y0;
        a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
      }
      if (!a) continue;
      cx /= 3 * a; cy /= 3 * a;
      const km2 = Math.abs(a / 2) * 111.32 * 111.32 * Math.cos(cy * Math.PI / 180);
      if (km2 >= MIN_FIRE_KM2) out.push({ lat: cy, lng: cx, km2 });
    }
  }
  return out;
}
function drawBase(data) {
  if (data.perimeter) {
    for (const c of fireCircles(data.perimeter)) {
      L.circle([c.lat, c.lng], { radius: Math.sqrt(c.km2 / Math.PI) * 1000, pane: 'fire', className: 'firec', interactive: false }).addTo(fireL);
    }
  }
  for (const c of data.communities) {
    L.circleMarker([c.lat, c.lon], { radius: 2.5, className: 'comm ' + c.role, interactive: false }).addTo(commL);
    L.marker([c.lat, c.lon], { pane: 'labels', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'divlbl', html: `<span class="town-lbl ${c.role}">${esc(c.name)}</span>`, iconSize: [0, 0], iconAnchor: [-6, 8] }) }).addTo(commL);
  }
  const pts = data.communities.map(c => [c.lat, c.lon]);
  if (pts.length) map.fitBounds(pts, { padding: [30, 30] });
}

const markers = {};
let redrawing = false;
map.on('popupclose', () => { if (!redrawing) S.popupId = null; });
function needPopup(card) {
  const n = card.need;
  return `<p class="ptitle">${esc(AID[n.aid_type])} <span>in ${esc(n.community)}</span></p><p>${esc(card.state)}</p>
    ${card.post_text ? `<p class="quote">“${esc(card.post_text)}”</p>` : ''}`;
}
function drawMap() {
  redrawing = true;
  [needL, offerL, zonesL, nearL].forEach(l => l.clearLayers());
  for (const k in markers) delete markers[k];
  for (const z of S.outages) {
    const p = commPt(z.community); if (!p) continue;
    const est = S.pop[z.community]?.estimate;
    // Ring size grows with the number of residents, so bigger communities stand out.
    L.circle([p.lat, p.lng], { radius: est ? 5000 + 180 * Math.sqrt(est) : 9000, pane: 'zone', className: 'deadzone' })
      .bindPopup(`<p class="ptitle">${esc(z.community)} <span>offline</span></p><p>${esc(z.service)} since ${clock(z.since)}.</p>`
        + `${est ? `<p>About ${est.toLocaleString()} residents (sample estimate).</p>` : ''}`)
      .addTo(zonesL);
  }
  for (const o of S.offers) {
    if (o.status === 'withdrawn' || inFire(o.community)) continue;  // offers inside the fire are never matched
    const p = pos(o); if (!p) continue;
    L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'divlbl', iconSize: [14, 14], iconAnchor: [7, 7],
        html: `<div class="offer-ic${o.status === 'exhausted' ? ' used' : ''}"></div>` }) })
      .bindPopup(`<p class="ptitle">Offer <span>in ${esc(o.community)}</span></p><p>${esc(o.aid_types.map(t => AID[t]).join(', '))}, room for ${o.capacity}`
        + `${o.status === 'exhausted' ? ' (all in use)' : ''}.</p>`)
      .addTo(offerL);
  }
  const medRows = S.cards.filter(isMed).map(c => ({ c }));
  for (const { c: card } of [...queueRows(), ...medRows]) {  // the map shows the queue plus medical requests
    const n = card.need, p = pos(n); if (!p) continue;
    const med = n.status === 'escalated';
    const cls = (med ? 'pin-med' : 'pin-need') + (n.status === 'claimed' ? ' taken' : '') + (S.selected === n.id ? ' sel' : '');
    const m = med
      ? L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'divlbl', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div class="${cls}">✚</div>` }) })
      : L.circleMarker([p.lat, p.lng], { radius: 4 + Math.min(9, card.priority.priority * 0.55), className: cls });
    markers[n.id] = m.bindPopup(needPopup(card), { maxWidth: 280 }).on('click', () => selectNeed(n.id, false)).addTo(needL);
  }
  const loc = nearLoc();
  if (loc) L.circle([loc.lat, loc.lng], { radius: S.f.dist * 1000, className: 'near-r', interactive: false }).addTo(nearL);
  if (S.popupId && markers[S.popupId]) markers[S.popupId].openPopup();  // keep an open popup across redraws
  redrawing = false;
}

// ---------- requests ----------
function nearLoc() { return S.f.near === 'anywhere' ? null : commPt(S.f.near); }
const VIEWS = {
  waiting: { label: 'Waiting for help', test: c => c.need.status === 'open' },
  helped: { label: 'Being helped', test: c => c.need.status === 'matched' || c.need.status === 'claimed' }
};
const isMed = c => c.need.status === 'escalated';
// Medical requests live in their own tab; everything volunteers can do is ranked here.
function queueRows() {
  const loc = nearLoc(), v = VIEWS[S.view];
  const cats = new Set(S.f.groups);
  const rows = S.cards.filter(c => !isMed(c))
    .map((c, i) => ({ c, rank: i + 1, d: loc && commPt(c.need.community) ? km(loc, commPt(c.need.community)) : null }))
    .filter(x => v ? v.test(x.c) : cats.has(GROUP_OF[x.c.need.aid_type]) && !(S.f.hideTaken && x.c.need.status === 'claimed'))
    .filter(x => v || !loc || (x.d != null && x.d <= S.f.dist));
  const cmp = { priority: (a, b) => a.rank - b.rank, new: (a, b) => new Date(b.c.need.created_at) - new Date(a.c.need.created_at),
                near: (a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || a.rank - b.rank }[S.sort];
  return rows.sort(cmp);
}
// One plain line of facts about a request, instead of a row of coloured tags.
function facts(card) {
  const n = card.need, out = [];
  out.push(n.urgency === 'immediate' ? '<b class="urgent">Immediate</b>' : URG[n.urgency]);
  if (n.household_size > 1) out.push(`household of ${n.household_size}`);
  for (const f of n.health_flags) out.push(FLAGS[f]);
  if (n.needs_accessible && !n.health_flags.includes('mobility')) out.push('wheelchair access');
  if (card.priority.hard_to_reach >= REMOTE) out.push('<b>remote community</b>');
  if (n.submitted_by_proxy) out.push('posted for someone');
  return out.join(sep);
}
function statusLine(card) {
  const n = card.need;
  // Medical: the state already says "medical services", so the icon goes with it, not a second label.
  const pre = n.status === 'escalated' ? '<span aria-hidden="true">✚ </span>'
    : card.unverified ? '<span class="flag unv"><span aria-hidden="true">!</span> Unverified</span> ' : '';
  return `<p class="state${n.status === 'escalated' ? ' med' : ''}">${pre}${esc(card.state)}</p>`;
}
function why(card) {
  const p = card.priority, parts = [`${URG[card.need.urgency]} ×${p.urgency}`];
  if (p.health > 1) parts.push(`health ×${p.health}`);
  parts.push(`hard to reach +${p.hard_to_reach.toFixed(2)}`);
  if (p.no_vehicle) parts.push(`no vehicle +${p.no_vehicle}`);
  if (p.medication) parts.push(`medication +${p.medication}`);
  return `Priority score ${p.priority.toFixed(1)}: ${parts.join(', ')}.`;
}
function matchLine(card) {
  const m = card.match; if (!m) return '';
  return `<p>${m.status === 'claimed' ? 'Helper accepted' : 'Suggested helper'} in ${esc(m.offer_community)}`
    + `${m.requester_confirmed ? ', confirmed by the person who asked' : ''}. <span class="muted">${esc(m.reason)}</span></p>`;
}
function armedButton(id, act, label, confirmLabel, cls = '') {
  const armed = S.armed === act + ':' + id;
  return `<button type="button" class="${armed ? 'danger' : cls}" data-act="${act}" data-id="${esc(id)}">${armed ? confirmLabel : label}</button>`;
}
function helpButtons(n) {
  const out = [];
  if (n.status === 'open' || n.status === 'matched') out.push(`<button type="button" class="primary" data-act="help" data-id="${esc(n.id)}">I'll help</button>`);
  if (['open', 'matched', 'claimed'].includes(n.status)) out.push(armedButton(n.id, 'resolve', 'Resolved', 'Confirm resolved', 'quiet'));
  return out.join('');
}
function moreButtons(n) {
  const out = [];
  if (n.status !== 'escalated') out.push(armedButton(n.id, 'medical', 'This is a medical need', 'Confirm: send to health services', 'textbtn'));
  out.push(`<button type="button" class="textbtn" data-act="report" data-id="${esc(n.id)}">Report as spam</button>`);
  return out.join('');
}
function rowHTML(x) {
  const c = x.c, n = c.need, med = n.status === 'escalated';
  return `<article class="req st-${n.status}${S.selected === n.id ? ' sel' : ''}${c.fresh ? ' fresh' : ''}" data-id="${esc(n.id)}" tabindex="0">
    <div class="rank${med ? ' med' : ''}" title="Place in line">${med ? '<span aria-hidden="true">✚</span>' : x.rank}</div>
    <div class="body">
      <h3>${esc(AID[n.aid_type])} <span class="where">in ${esc(n.community)}${x.d != null ? `, ${Math.round(x.d)} km from ${esc(S.f.near)}` : ''}</span></h3>
      <p class="facts">${facts(c)}</p>
      ${statusLine(c)}
      <div class="acts">${helpButtons(n)}${postLink(n.source_post_id)}</div>
      <details class="more"${S.openCards.has(n.id) ? ' open' : ''} data-card="${esc(n.id)}">
        <summary>Why it's here</summary>
        ${c.post_text ? `<blockquote>“${esc(c.post_text)}”</blockquote>` : ''}
        <p>${esc(why(c))}</p>
        ${c.notes.map(t => `<p>${esc(t)}</p>`).join('')}
        ${med ? '<p>Medical needs go to formal health services, not volunteers. Numbers are on <a href="info.html">Contacts</a>.</p>' : ''}
        ${matchLine(c)}
        <div class="acts">${moreButtons(n)}</div>
      </details>
    </div>
  </article>`;
}
function byMapView(rows) {
  if (!S.follow) { $('#followTxt').textContent = ''; return rows.map(rowHTML).join(''); }
  const b = map.getBounds(), inside = [], outside = [];
  for (const x of rows) { const p = pos(x.c.need); (p && b.contains([p.lat, p.lng]) ? inside : outside).push(x); }
  $('#followTxt').textContent = `(${inside.length} in view)`;
  return (inside.length ? inside.map(rowHTML).join('') : '<p class="empty">Nothing in this part of the map. Zoom out or pan to see more.</p>')
    + (outside.length ? `<div class="divider"><span>Outside the map view (${outside.length})</span><button type="button" class="textbtn" data-fit="1">Show all on the map</button></div>`
      + outside.map(rowHTML).join('') : '');
}
function renderMedical() {
  const rows = S.cards.filter(isMed).map((c, i) => ({ c, rank: i + 1, d: null }));
  $('#mCount').textContent = rows.length || '';
  $('#medical').innerHTML = rows.length ? rows.map(rowHTML).join('') : '<p class="empty">No requests need medical services right now.</p>';
}
function renderQueue() {
  const rows = queueRows(), v = VIEWS[S.view];
  $('#qCount').textContent = rows.length;
  $('#viewbar').innerHTML = v ? `<p class="viewbar">Showing only <b>${v.label.toLowerCase()}</b> (${rows.length}). <button type="button" class="textbtn" data-clear="1">Show all requests</button></p>` : '';
  $('#queue').innerHTML = rows.length ? byMapView(rows)
    : `<p class="empty">${S.cards.length ? (v ? 'Nothing here right now.' : 'No requests match your filters.') : 'No requests yet.'}</p>`;
}

// ---------- I can help ----------
function suggestionHTML(s) {
  const n = s.need, m = s.match, accepted = m.status === 'claimed';
  return `<article class="req sugg st-${n.status}" data-id="${esc(n.id)}">
    <div class="rank${n.status === 'escalated' ? ' med' : ''}">${n.status === 'escalated' ? '<span aria-hidden="true">✚</span>' : '<span class="small">for you</span>'}</div>
    <div class="body">
      <h3>${esc(AID[n.aid_type])} <span class="where">in ${esc(n.community)}</span></h3>
      <p class="facts">${facts(s)}</p>
      ${statusLine(s)}
      ${s.unverified && s.post_text ? `<blockquote>“${esc(s.post_text)}” Check the details before you go.</blockquote>` : ''}
      <p class="muted small">${esc(s.reason)}</p>
      <div class="acts">
        ${accepted ? armedButton(n.id, 'resolve', 'Resolved', 'Confirm resolved', 'quiet')
          : `<button type="button" class="primary" data-act="accept" data-match="${esc(m.id)}">Yes, I'll help</button>
             <button type="button" class="quiet" data-act="decline" data-match="${esc(m.id)}">Not me</button>`}
        ${postLink(n.source_post_id)}
      </div>
    </div>
  </article>`;
}
function renderMyOffers() {
  $('#myOffers').innerHTML = S.myOffers.map(id => {
    const r = S.mine.offers[id];
    if (!r) return `<p class="muted">Loading offer…</p>`;
    const o = r.offer;
    return `<section class="mine">
      <div class="minehead"><h3>Your offer: ${esc(o.aid_types.map(t => AID[t]).join(', '))}</h3>
        <button type="button" class="textbtn" data-forget-offer="${esc(id)}">Remove</button></div>
      <p class="facts">${esc(o.community)}${sep}${r.remaining_capacity} of ${o.capacity} left${o.accessible ? sep + 'wheelchair accessible' : ''}
        ${inFire(o.community) ? sep + '<b>inside the fire area, so it is not matched</b>' : ''}</p>
      ${r.suggestions.length ? `<div class="rows">${r.suggestions.map(suggestionHTML).join('')}</div>`
        : '<p class="empty">No one needs this right now. We\'ll suggest someone as soon as they do.</p>'}
    </section>`;
  }).join('');
}

// ---------- I need help ----------
function myNeedHTML(id) {
  const r = S.mine.needs[id];
  if (!r) return `<p class="muted">Loading request…</p>`;
  const n = r.need, m = r.match, med = n.status === 'escalated';
  const confirm = m && m.status === 'claimed' && !m.requester_confirmed
    ? `<button type="button" class="primary" data-act="confirm" data-match="${esc(m.id)}">Yes, I still need this</button>` : '';
  return `<section class="mine">
    <div class="minehead"><h3>Your request: ${esc(AID[n.aid_type])}</h3><button type="button" class="textbtn" data-forget-need="${esc(id)}">Remove</button></div>
    <p class="facts">${esc(n.community)}${sep}${URG[n.urgency]}${n.household_size > 1 ? sep + 'household of ' + n.household_size : ''}</p>
    <p class="big${med ? ' med' : ''}">${esc(r.state)}</p>
    ${m ? `<p>Your helper is in <b>${esc(m.offer_community)}</b>.</p>` : ''}
    ${r.notes.filter(t => !(med && t.startsWith('Needs medical services'))).map(t => `<p class="muted">${esc(t)}</p>`).join('')}
    ${med ? '<p class="note">Please contact local health services now. Numbers are on <a href="info.html">Contacts</a>. In immediate danger, call 911.</p>' : ''}
    <div class="acts">${confirm}${['open', 'matched', 'claimed'].includes(n.status) ? armedButton(n.id, 'resolve', 'My need is resolved', 'Confirm resolved', 'quiet') : ''}
      ${med || n.status === 'resolved' ? '' : armedButton(n.id, 'medical', 'This is a medical need', 'Confirm: send to health services', 'textbtn')}</div>
  </section>`;
}
function renderMyNeeds() { $('#myNeeds').innerHTML = S.myNeeds.map(myNeedHTML).join(''); }

// ---------- live feed ----------
function feedItemHTML(f) {
  const lines = f.items.map(it => {
    const isNeed = 'aid_type' in it;
    const what = isNeed ? AID[it.aid_type] : it.aid_types.map(t => AID[t]).join(', ');
    const bits = [isNeed ? 'Request' : 'Offer', what, it.community === 'unknown' ? 'place unknown' : it.community];
    if (isNeed) { bits.push(URG[it.urgency]); if (it.household_size > 1) bits.push('household of ' + it.household_size);
      it.health_flags.forEach(fl => bits.push(FLAGS[fl])); }
    else bits.push('room for ' + it.capacity);
    const m = isNeed && f.new_matches.find(x => x.need_id === it.id);
    const notes = f.notes.filter(n => n.need_id === it.id || n.offer_id === it.id).map(n => n.note);
    const outcome = it.status === 'escalated' ? 'Sent to medical services'
      : m ? m.reason : isNeed ? (notes.find(t => !t.startsWith('Unverified')) || 'Waiting for a helper') : 'Added to the offers';
    return `<li class="${isNeed ? 'is-need' : 'is-offer'}"><span class="read">${bits.map(esc).join(' · ')}</span>
      ${it.parse_confidence < 0.6 ? '<span class="flag unv"><span aria-hidden="true">!</span> Unverified</span>' : ''}<span class="muted">${esc(outcome)}</span></li>`;
  }).join('');
  const kind = f.items.length ? ('aid_type' in f.items[0] ? (f.items[0].status === 'escalated' ? 'is-med' : 'is-need') : 'is-offer') : 'is-none';
  return `<article class="post ${kind}${f.fresh && Date.now() - f.fresh < 6000 ? ' fresh' : ''}">
    <p class="postmeta"><span class="ch">${CHANNEL[f.post.channel] || esc(f.post.channel)}</span>${sep}${new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${sep}${postLink(f.post.id)}</p>
    <p class="said">“${esc(f.post.text)}”</p>
    <ul class="parsed">${lines || '<li class="muted">Nothing to act on in this post.</li>'}</ul>
  </article>`;
}
function renderFeed() {
  $('#fCount').textContent = S.feed.length || '';
  $('#feed').innerHTML = S.feed.length ? S.feed.map(feedItemHTML).join('')
    : '<p class="empty">No posts this session yet. Press <b>Simulate a post</b> or turn on the live feed.</p>';
}

// ---------- offline ----------
// Offline communities, most people at stake first. Unknown populations go last but are flagged.
function offlineByPeople() {
  return [...S.outages].sort((a, b) => (S.pop[b.community]?.estimate ?? -1) - (S.pop[a.community]?.estimate ?? -1)
    || b.access_barrier - a.access_barrier);
}
const residentsOffline = () => S.outages.reduce((sum, z) => sum + (S.pop[z.community]?.estimate || 0), 0);
function renderZones() {
  $('#zCount').textContent = S.outages.length || '';
  const unknown = S.outages.filter(z => S.pop[z.community] && S.pop[z.community].estimate == null).length;
  $('#zonesSum').innerHTML = S.outages.length ? `<b>${plural(S.outages.length, 'community', 'communities')}</b> offline, about <b>${residentsOffline().toLocaleString()} people</b>`
    + `${unknown ? ` (${plural(unknown, 'community', 'communities')} with no estimate)` : ''}. <span class="muted">Outages and population are sample data.</span>` : '';
  $('#zones').innerHTML = S.outages.length ? offlineByPeople().map(z => {
    const p = S.pop[z.community];
    const people = p && p.estimate != null ? `~${p.estimate.toLocaleString()}` : '?';
    const trend = p && p.counts ? Object.entries(p.counts).map(([y, v]) => `${y}: ${v.toLocaleString()}`).join(', ') : '';
    return `<article class="zone" data-zone="${esc(z.community)}">
      <div class="rank people"><span>${people}</span><small>people</small></div>
      <div class="body">
        <h3>${esc(z.community)}</h3>
        <p class="facts">Offline since ${clock(z.since)}${sep}${esc(BAND[z.distance_band] || z.distance_band)}${z.access_barrier >= REMOTE ? sep + '<b>remote community</b>' : ''}</p>
        <div class="acts"><button type="button" class="quiet" data-zmap="${esc(z.community)}">Show on map</button><a class="srclink" href="info.html">Emergency contacts</a></div>
        <details class="more"><summary>Details</summary>
          <p>${OFFLINE_NOTE}</p>
          ${p && p.estimate != null ? `<p>Earlier counts ${trend}, carried forward to about ${p.estimate.toLocaleString()} in ${S.popYear} (range ${p.low.toLocaleString()}–${p.high.toLocaleString()}). Sample estimate, not real census data.</p>` : ''}
          ${p && p.note ? `<p>${esc(p.note)}</p>` : ''}
          <p>${plural(z.needs_received, 'request', 'requests')} received from here.</p>
        </details>
      </div>
    </article>`; }).join('') : '<p class="empty">No outages reported right now.</p>';
}

// ---------- header, stats, help log ----------
function renderHeader() {
  const open = S.needs.filter(n => n.status === 'open');
  $('#headline').textContent = S.needs.length || S.offers.length
    ? `${plural(open.filter(isHealth).length, 'health request', 'health requests')} waiting · ${plural(S.outages.length, 'community', 'communities')} offline`
    : 'No posts on the board yet';
  const count = st => S.needs.filter(n => st.includes(n.status)).length;
  const people = open.reduce((s, n) => s + n.household_size, 0);
  const stats = [
    ['waiting', count(['open']), 'waiting for help', `${plural(people, 'person', 'people')}`, 'wait'],
    ['helped', count(['matched', 'claimed']), 'being helped', '', 'help'],
    ['medical', count(['escalated']), 'sent to medical services', '', 'med'],
    ['offline', S.outages.length, 'communities offline', `about ${residentsOffline().toLocaleString()} people`, 'off'],
    ['log', S.log.length, 'resolved', 'see the help log', 'done']
  ];
  $('#stats').innerHTML = stats.map(([go, v, l, sub, c]) => `<button type="button" class="stat ${c}" data-go="${go}">
      <span class="num">${v}</span><span class="lbl">${l}${sub ? `<small>${sub}</small>` : ''}</span></button>`).join('');
  $('#reset').textContent = S.armed === 'reset' ? `Confirm: clear the board and load ${DEMO_POSTS} demo posts` : 'Reset demo';
  $('#reset').classList.toggle('armed', S.armed === 'reset');
  $('#logCount').textContent = S.log.length || '';
}
function renderLog() {
  $('#logList').innerHTML = S.log.length ? S.log.map(e => `<li>
      <p><b>${esc(AID[e.aid_type])}</b> in ${esc(e.community)}${e.household_size > 1 ? `, household of ${e.household_size}` : ''}</p>
      <p class="muted">Helped by <b>${esc(e.helper)}</b>, ${esc(e.how)}${sep}${clock(e.resolved_at)}${e.resolved_by !== e.helper ? `${sep}marked resolved by ${esc(e.resolved_by)}` : ''}</p>
      ${postLink(e.source_post_id)}</li>`).join('')
    : '<li class="muted">Nothing resolved yet. Press <b>Resolved</b> on a request once the help has happened.</li>';
}
function renderBanner() {
  const b = $('#banner');
  if (S.offline) {
    b.hidden = false;
    b.innerHTML = `Can't reach the backend at <code>${esc(API || location.origin)}</code>. Start it from the repo root with <code>uvicorn backend.app:app --reload</code>, then open <code>http://127.0.0.1:8000/board/</code>.`;
  } else b.hidden = true;
}
function renderFilterSum() {
  const all = S.f.groups.length === Object.keys(GROUPS).length;
  const bits = [all ? 'all types of help' : plural(S.f.groups.length, 'type of help', 'types of help')];
  if (S.f.near !== 'anywhere') bits.push(`within ${S.f.dist} km of ${S.f.near}`);
  if (!S.f.hideTaken) bits.push('including ones being helped');
  $('#filterSum').textContent = '· ' + bits.join(', ');
}

function renderAll() { renderHeader(); renderBanner(); renderQueue(); renderMedical(); renderMyOffers(); renderMyNeeds(); renderFeed(); renderZones(); renderLog(); drawMap(); }

// ---------- data loading ----------
async function loadMine() {
  const offers = await Promise.all(S.myOffers.map(id => api('/suggestions?offer_id=' + encodeURIComponent(id)).catch(e => e)));
  const needs = await Promise.all(S.myNeeds.map(id => api('/needs/' + encodeURIComponent(id)).catch(e => e)));
  const lost = [];
  S.myOffers.forEach((id, k) => { if (offers[k] instanceof Error) { if (offers[k].status === 404) lost.push(id); } else S.mine.offers[id] = offers[k]; });
  S.myNeeds.forEach((id, k) => { if (needs[k] instanceof Error) { if (needs[k].status === 404) lost.push(id); } else S.mine.needs[id] = needs[k]; });
  if (lost.length) {
    S.myOffers = S.myOffers.filter(id => !lost.includes(id)); S.myNeeds = S.myNeeds.filter(id => !lost.includes(id));
    local.set(`offers.${EVENT}`, S.myOffers); local.set(`needs.${EVENT}`, S.myNeeds);
    toast('Some of your saved offers or requests are no longer on the board (the demo was reset).');
  }
}
async function refresh() {
  try {
    const q = `?event_id=${EVENT}`;
    const [cards, needs, offers, out, log] = await Promise.all([
      api('/priority' + q), api('/needs' + q), api('/offers' + q), api(`/events/${EVENT}/outages`), api('/log' + q)]);
    const fresh = new Set(S.cards.filter(c => c.fresh && Date.now() - c.fresh < 6000).map(c => c.need.id));
    Object.assign(S, { cards, needs, offers, outages: out.communities, log, offline: false });
    for (const c of cards) if (fresh.has(c.need.id)) c.fresh = Date.now();
    await loadMine();
    fillDemoPickers();
  } catch (e) {
    if (e instanceof TypeError) S.offline = true; else toast(e.message);
  }
  renderAll();
}
async function tick() {
  if (S.busy) return;
  S.busy = true;
  try {
    const r = await api('/tick?event_id=' + EVENT, { method: 'POST' });
    S.feed.unshift({ ...r, at: Date.now(), fresh: Date.now() });
    S.feed.length = Math.min(S.feed.length, 60);
    const it = r.items[0];
    $('#announce').textContent = it ? `New ${'aid_type' in it ? 'request' : 'offer'} from ${CHANNEL[r.post.channel]}: ${'aid_type' in it ? AID[it.aid_type] : it.aid_types.map(t => AID[t]).join(', ')} in ${it.community}` : 'New post';
    const newIds = new Set(r.items.map(i => i.id));
    await refresh();
    for (const c of S.cards) if (newIds.has(c.need.id)) c.fresh = Date.now();
    renderQueue();
  } catch (e) {
    if (e instanceof TypeError) { S.offline = true; renderBanner(); } else toast(e.message);
  } finally { S.busy = false; }
}
async function act(fn, done) {
  try { const r = await fn(); if (done) toast(typeof done === 'function' ? done(r) : done); }
  catch (e) { toast(e.status === 404 ? 'That has changed in the meantime. The board is refreshed.' : e.message); }
  S.armed = null;
  await refresh();
}

// ---------- tabs, filters, navigation ----------
function setTab(t) { S.tab = t; for (const k of ['Q', 'M', 'H', 'N', 'F', 'Z']) { $('#tab' + k).setAttribute('aria-selected', t === k.toLowerCase()); $('#pane' + k).hidden = t !== k.toLowerCase(); } }
for (const k of ['Q', 'M', 'H', 'N', 'F', 'Z']) $('#tab' + k).addEventListener('click', () => setTab(k.toLowerCase()));

function saveFilters() { local.set('filters', S.f); renderFilterSum(); }
function communityOptions(selected, { anywhere = false } = {}) {
  const list = Object.values(S.communities).sort((a, b) => a.name.localeCompare(b.name));
  const grp = (role, label) => `<optgroup label="${label}">${list.filter(c => c.role === role)
    .map(c => `<option value="${esc(c.name)}"${c.name === selected ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`;
  return (anywhere ? `<option value="anywhere"${selected === 'anywhere' ? ' selected' : ''}>Anywhere</option>` : '')
    + grp('evacuated', 'Evacuated communities') + grp('host', 'Host communities');
}
function renderFilters() {
  $('#chips').innerHTML = Object.entries(GROUPS).map(([k, [label]]) => `<button type="button" class="chip" data-group="${k}" aria-pressed="${S.f.groups.includes(k)}">${label}</button>`).join('');
  $('#catAll').textContent = S.f.groups.length === Object.keys(GROUPS).length ? 'Clear all' : 'Select all';
  if (S.f.near !== 'anywhere' && !S.communities[S.f.near]) S.f.near = 'anywhere';
  $('#near').innerHTML = communityOptions(S.f.near, { anywhere: true });
  $('#dist').value = S.f.dist; $('#dist').disabled = S.f.near === 'anywhere';
  $('#distOut').textContent = S.f.near === 'anywhere' ? 'any distance' : S.f.dist + ' km';
  $('#hideTaken').checked = S.f.hideTaken;
  $('#helperName').value = S.helper;
  renderFilterSum();
}
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-group]'); if (!b) return; const k = b.dataset.group;
  S.f.groups = S.f.groups.includes(k) ? S.f.groups.filter(g => g !== k) : [...S.f.groups, k]; saveFilters(); renderFilters(); renderQueue(); drawMap(); });
$('#catAll').addEventListener('click', () => { S.f.groups = S.f.groups.length === Object.keys(GROUPS).length ? [] : Object.keys(GROUPS); saveFilters(); renderFilters(); renderQueue(); drawMap(); });
$('#near').addEventListener('change', e => { S.f.near = e.target.value; saveFilters(); renderFilters(); renderQueue(); drawMap();
  const p = nearLoc(); if (p) map.flyTo([p.lat, p.lng], 7); });
$('#dist').addEventListener('input', e => { S.f.dist = Number(e.target.value); $('#distOut').textContent = S.f.dist + ' km'; saveFilters(); renderQueue(); drawMap(); });
$('#hideTaken').addEventListener('change', e => { S.f.hideTaken = e.target.checked; saveFilters(); renderQueue(); drawMap(); });
$('#helperName').addEventListener('input', e => { S.helper = e.target.value; local.set('helper', S.helper); });
$('#filters').addEventListener('submit', e => e.preventDefault());
$('#sort').addEventListener('change', e => { S.sort = e.target.value; renderQueue(); });
$('#follow').checked = S.follow;
$('#follow').addEventListener('change', e => { S.follow = e.target.checked; local.set('follow', S.follow); renderQueue(); });

function go(where) {
  if (where === 'reset') {
    if (S.armed !== 'reset') { S.armed = 'reset'; renderHeader(); return; }
    S.feed = [];
    act(() => api(`/reset?event_id=${EVENT}&seed=${DEMO_POSTS}`, { method: 'POST' }), r => `Board reset: ${r.needs} requests and ${r.offers} offers loaded`);
    return;
  }
  if (where === 'log') { openLog(); return; }
  if (where === 'offline') setTab('z');
  else if (where === 'medical') setTab('m');
  else { S.view = where; setTab('q'); renderQueue(); drawMap(); }
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  if (S.armed === 'reset' && !e.target.closest('#reset')) { S.armed = null; renderHeader(); }
});
$('#viewbar').addEventListener('click', e => { if (e.target.closest('[data-clear]')) { S.view = 'all'; renderQueue(); drawMap(); } });

// help log drawer: closed until opened from the header or the stats row
function openLog() { $('#logDrawer').hidden = false; renderLog(); $('#logClose').focus(); }
$('#logBtn').addEventListener('click', openLog);
$('#logClose').addEventListener('click', () => { $('#logDrawer').hidden = true; $('#logBtn').focus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#logDrawer').hidden) $('#logClose').click(); });

// ---------- actions ----------
let toastTimer = null;
function toast(msg) { $('#toastTxt').textContent = msg; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 6000); }

function selectNeed(id, fly = true) {
  S.selected = id; S.popupId = id;
  setTab(S.cards.some(c => c.need.id === id && isMed(c)) ? 'm' : 'q'); renderQueue(); renderMedical();
  document.querySelector(`.req[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  drawMap();  // re-styles the selected marker and reopens its popup
  const m = markers[id];
  if (fly && m) map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 9));
}
// One handler for every action, wherever the row is (requests, I can help, I need help).
document.querySelector('.panel').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (b) {
    const { act: a, id, match } = b.dataset;
    const enc = encodeURIComponent(id || match || '');
    if (a === 'medical' || a === 'resolve') {
      if (S.armed !== a + ':' + id) { S.armed = a + ':' + id; renderAll(); return; }
      if (a === 'medical') act(() => api(`/needs/${enc}/escalate`, { method: 'POST' }), 'Sent to medical services. Any helper it had is freed for someone else.');
      else act(() => api(`/needs/${enc}/resolve`, { method: 'POST', body: { helper: helperName() } }),
        r => `Resolved and added to the help log: ${r.helper} helped with ${AID[r.aid_type].toLowerCase()} in ${r.community}.`);
    }
    if (a === 'help') act(() => api(`/needs/${enc}/help`, { method: 'POST', body: { helper: helperName() } }),
      `Thanks, ${helperName()}. Everyone can now see you're helping. Press Resolved once it's done.`);
    if (a === 'report') act(() => api(`/needs/${enc}/report`, { method: 'POST' }),
      r => r.hidden ? 'Reported. This post is now hidden after several reports.' : `Reported (${plural(r.reports, 'report', 'reports')} so far).`);
    if (a === 'accept') act(() => api(`/matches/${enc}/accept`, { method: 'POST', body: { helper: helperName() } }), 'Thanks. Waiting for the person to confirm.');
    if (a === 'decline') act(() => api(`/matches/${enc}/decline`, { method: 'POST' }), "Okay. We won't suggest this one to you again.");
    if (a === 'confirm') act(() => api(`/matches/${enc}/confirm`, { method: 'POST' }), 'Confirmed. Your helper knows you still need this.');
    return;
  }
  const fo = e.target.closest('[data-forget-offer]'), fn = e.target.closest('[data-forget-need]');
  if (fo) { S.myOffers = S.myOffers.filter(x => x !== fo.dataset.forgetOffer); local.set(`offers.${EVENT}`, S.myOffers); renderMyOffers(); return; }
  if (fn) { S.myNeeds = S.myNeeds.filter(x => x !== fn.dataset.forgetNeed); local.set(`needs.${EVENT}`, S.myNeeds); renderMyNeeds(); return; }
  const zm = e.target.closest('[data-zmap]');
  if (zm) { const p = commPt(zm.dataset.zmap); if (p) map.flyTo([p.lat, p.lng], 9); return; }
  if (e.target.closest('[data-fit]')) {
    const pts = queueRows().map(x => pos(x.c.need)).filter(Boolean).map(p => [p.lat, p.lng]);
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 9 }); return;
  }
  const row = e.target.closest('#queue .req, #medical .req');
  if (row && !e.target.closest('a, summary, .more, .acts')) selectNeed(row.dataset.id);
});
$('#queue').addEventListener('toggle', e => { const id = e.target.dataset?.card; if (id) e.target.open ? S.openCards.add(id) : S.openCards.delete(id); }, true);
$('#queue').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('req')) selectNeed(e.target.dataset.id); });

// ---------- forms ----------
const typeOptions = selected => Object.entries(AID).map(([k, l]) => `<option value="${k}"${k === selected ? ' selected' : ''}>${l}</option>`).join('');
function renderForms() {
  $('#ocomm').innerHTML = communityOptions($('#ocomm').value || 'Prince Albert');
  $('#ncomm').innerHTML = communityOptions($('#ncomm').value || 'Creighton');
  if (!$('#otypes').children.length) {
    $('#otypes').innerHTML = Object.entries(AID).map(([k, l]) => `<button type="button" class="chip" data-otype="${k}" aria-pressed="false">${l}</button>`).join('');
    $('#ntype').innerHTML = typeOptions('chronic_care_medication');
    $('#nflags').innerHTML = Object.entries(FLAG_LABEL).map(([k, l]) => `<label class="check"><input type="checkbox" value="${k}"> ${l}</label>`).join('');
  }
}
$('#otypes').addEventListener('click', e => { const b = e.target.closest('[data-otype]'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
$('#oform').addEventListener('submit', async e => {
  e.preventDefault();
  const aid_types = [...document.querySelectorAll('#otypes [aria-pressed=true]')].map(b => b.dataset.otype);
  if (!aid_types.length) { $('#oformMsg').textContent = 'Pick at least one thing you can offer.'; return; }
  try {
    const r = await api('/offers', { method: 'POST', body: { event_id: EVENT, community: $('#ocomm').value, aid_types,
      capacity: Number($('#ocap').value), accessible: $('#oacc').checked } });
    S.myOffers.unshift(r.item.id); local.set(`offers.${EVENT}`, S.myOffers);
    $('#oformMsg').textContent = '';
    document.querySelectorAll('#otypes [aria-pressed=true]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    toast(r.new_matches.length ? `Posted. ${plural(r.new_matches.length, 'person', 'people')} suggested for you below.` : 'Posted. No one needs this right now; suggestions appear here when they do.');
  } catch (err) { $('#oformMsg').textContent = err.message; }
  await refresh();
});

$('#nread').addEventListener('click', async () => {
  const text = $('#ntext').value.trim();
  if (!text) { $('#nreadMsg').textContent = 'Write a short description first.'; return; }
  try {
    const items = await api('/ingest', { method: 'POST', body: { text, channel: 'intake_form', event_id: EVENT } });
    const needs = items.filter(i => 'aid_type' in i);
    if (!needs.length) { $('#nreadMsg').textContent = 'This reads like an offer. Use the "I can help" tab for offers.'; return; }
    const n = needs[0];
    if (S.communities[n.community]) $('#ncomm').value = n.community;
    $('#ntype').value = n.aid_type; $('#nurg').value = n.urgency; $('#nsize').value = n.household_size;
    $('#nacc').checked = n.needs_accessible; $('#nproxy').checked = n.submitted_by_proxy;
    document.querySelectorAll('#nflags input').forEach(cb => { cb.checked = n.health_flags.includes(cb.value); });
    const also = needs.slice(1).map(x => AID[x.aid_type]);
    $('#nreadMsg').textContent = (n.parse_confidence < 0.6 ? 'We weren\'t sure about this one: please check every field. ' : 'Filled in below. Please check it. ')
      + (!S.communities[n.community] ? 'Pick your community. ' : '') + (also.length ? `You also mentioned ${also.join(', ')}: post that separately.` : '');
  } catch (err) { $('#nreadMsg').textContent = err.message; }
});
$('#nform').addEventListener('submit', async e => {
  e.preventDefault();
  const body = { event_id: EVENT, community: $('#ncomm').value, aid_type: $('#ntype').value, urgency: $('#nurg').value,
    household_size: Number($('#nsize').value), needs_accessible: $('#nacc').checked, submitted_by_proxy: $('#nproxy').checked,
    health_flags: [...document.querySelectorAll('#nflags input:checked')].map(cb => cb.value) };
  try {
    const r = await api('/needs', { method: 'POST', body });
    S.myNeeds.unshift(r.item.id); local.set(`needs.${EVENT}`, S.myNeeds);
    $('#nformMsg').textContent = ''; $('#nreadMsg').textContent = ''; $('#ntext').value = '';
    const m = r.new_matches.find(x => x.need_id === r.item.id);
    toast(r.item.status === 'escalated' ? 'Posted. This needs medical services: see the contacts below your request.'
      : m ? 'Posted. A helper has been suggested.' : 'Posted. We will suggest a helper as soon as one is available.');
  } catch (err) { $('#nformMsg').textContent = err.message; }
  await refresh();
});

// Demo pickers: look at the board as any existing helper or person asking.
function fillDemoPickers() {
  const keep = (sel, html) => { const v = sel.value; sel.innerHTML = html; if ([...sel.options].some(o => o.value === v)) sel.value = v; };
  keep($('#asOffer'), S.offers.filter(o => o.status !== 'withdrawn')
    .map(o => `<option value="${esc(o.id)}">${esc(o.community)}: ${esc(o.aid_types.map(t => AID[t]).join(', '))} (${o.capacity})</option>`).join(''));
  keep($('#asNeed'), S.cards.map(c => `<option value="${esc(c.need.id)}">${esc(c.need.community)}: ${esc(AID[c.need.aid_type])} · ${esc(c.state)}</option>`).join(''));
}
$('#asOfferGo').addEventListener('click', () => { const id = $('#asOffer').value; if (!id) return;
  S.myOffers = [id, ...S.myOffers.filter(x => x !== id)]; local.set(`offers.${EVENT}`, S.myOffers); refresh(); });
$('#asNeedGo').addEventListener('click', () => { const id = $('#asNeed').value; if (!id) return;
  S.myNeeds = [id, ...S.myNeeds.filter(x => x !== id)]; local.set(`needs.${EVENT}`, S.myNeeds); refresh(); });

// ---------- closeable side panel ----------
const panelOpen = () => !$('.app').classList.contains('collapsed');
function setPanel(open) {
  $('.app').classList.toggle('collapsed', !open);
  $('#sidepanel').inert = !open;  // closed panel can't be tabbed into
  const t = $('#panelToggle');
  t.setAttribute('aria-expanded', open);
  t.setAttribute('aria-label', open ? 'Hide the side panel' : 'Show the side panel');
  t.firstElementChild.textContent = open ? '›' : '‹';
  local.set('panelOpen', open);
  // Keep the map redrawn while the panel slides, so it grows smoothly instead of jumping at the end.
  const until = performance.now() + 400;
  (function follow() { map.invalidateSize({ pan: false }); if (performance.now() < until) requestAnimationFrame(follow); })();
}
$('#panelToggle').addEventListener('click', () => setPanel(!panelOpen()));
setPanel(local.get('panelOpen', true));

// ---------- live feed controls ----------
$('#tick').addEventListener('click', () => { tick(); });
$('#live').addEventListener('click', () => {
  S.live = !S.live; $('#live').setAttribute('aria-pressed', S.live);
  $('#liveTxt').textContent = S.live ? 'Live feed on' : 'Live feed off';
  if (S.live) tick();
});
setInterval(() => { if (S.live) tick(); }, TICK_MS);
setInterval(() => { if (!S.live && !S.busy) refresh(); }, POLL_MS);

// ---------- boot ----------
(async function boot() {
  try {
    const [base, pop] = await Promise.all([api(`/events/${EVENT}/map`), api(`/events/${EVENT}/population`)]);
    for (const c of base.communities) S.communities[c.name] = c;
    S.popYear = pop.year;
    for (const p of pop.communities) S.pop[p.community] = p;
    drawBase(base);
  } catch (e) {
    S.offline = e instanceof TypeError; if (!S.offline) toast(e.message);
  }
  renderFilters(); renderForms();
  await refresh();
})();
}
