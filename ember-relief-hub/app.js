// Ember Relief Hub: the dashboard. No build step, no framework; Leaflet for the map.
// Everything on screen comes from the backend (see docs/frontend_api.md). Nothing is mocked here.
{
// ---------- config ----------
// Served by the backend at /board/ -> same origin. Opened any other way -> the default local API.
// Override with ?api=http://host:port
const API = new URLSearchParams(location.search).get('api')
  || (location.pathname.startsWith('/board') ? '' : 'http://127.0.0.1:8000');
const EVENT = 'sk_2025_north';
const TICK_MS = 6000, POLL_MS = 20000, COMPARE_MS = 15000;
// Posts loaded by "Reset demo". The feed has 80; loading 60 leaves 20 to arrive live, and by then
// help is scarce enough that coordinated matching visibly beats first come, first served.
const DEMO_POSTS = 60;
const REMOTE = 0.6;  // hard_to_reach at or above this is labelled "Remote" (backend HIGH_BARRIER)

const AID = {
  accommodation: 'Accommodation', transportation: 'Transportation', accessible_transport: 'Accessible transport',
  food_water: 'Food and water', supplies_goods: 'Supplies', financial_donation: 'Financial donation',
  in_kind_donation: 'Donated goods', volunteer_labour: 'Volunteer help', animal_care: 'Animal care',
  childcare: 'Childcare', employment: 'Employment', information_navigation: 'Information',
  emotional_social_support: 'Emotional support', medical_health: 'Medical', chronic_care_medication: 'Medication refill',
  mobility_disability_support: 'Mobility support', equipment_tools: 'Equipment', other: 'Other'
};
const HEALTH = new Set(['medical_health', 'chronic_care_medication', 'accessible_transport', 'mobility_disability_support']);
// Queue filter chips: the 18 aid types grouped into what a helper would pick.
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
const FLAGS = { medication: 'Needs medication', mobility: 'Mobility needs', no_vehicle: 'No vehicle', oxygen: 'Oxygen',
                dialysis: 'Dialysis', stretcher: 'Stretcher transport', other_clinical: 'Other clinical' };
const CHANNEL = { reddit: 'Reddit', youtube_comment: 'YouTube', sms: 'SMS', phone_transcript: 'Phone call', intake_form: 'Intake form' };
const BAND = { inside_or_adjacent: 'Inside or next to the fire', '0-25km': 'Within 25 km of the fire',
               '25-100km': '25–100 km from the fire', '100-200km': '100–200 km from the fire', unknown: 'Distance to fire unknown' };
const QUIET_NOTE = 'No reports, may need checking. Contact local emergency services. Do not travel into the fire zone.';

// ---------- small helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('erh.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('erh.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isHealth = n => HEALTH.has(n.aid_type) || n.health_flags.some(f => f !== 'no_vehicle');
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
  cards: [], needs: [], offers: [], matches: [], quiet: [], compare: null,
  feed: [], live: false, busy: false, offline: false,
  tab: 'q', view: 'all', sort: 'priority', selected: null,
  openCards: new Set(), armed: null,
  follow: local.get('follow', false),
  f: Object.assign({ groups: Object.keys(GROUPS), near: 'anywhere', dist: 200, hideTaken: true }, local.get('filters', {})),
  myOffers: local.get(`offers.${EVENT}`, []), myNeeds: local.get(`needs.${EVENT}`, []),
  mine: { offers: {}, needs: {} }   // id -> latest /suggestions or /needs/{id} response
};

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
['fire', 'zone', 'lines'].forEach((n, k) => { map.createPane(n).style.zIndex = 350 + k * 20; });
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community';
const street = L.layerGroup([
  L.tileLayer(`${ESRI}Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: ESRI_ATTR }),
  L.tileLayer(`${ESRI}Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 })
]).addTo(map);
const topo = L.tileLayer(`${ESRI}World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 18, attribution: ESRI_ATTR });
const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
const fireL = L.layerGroup(), commL = L.layerGroup(), zonesL = L.layerGroup(), needL = L.layerGroup(),
      offerL = L.layerGroup(), matchL = L.layerGroup(), nearL = L.layerGroup();
[fireL, commL, zonesL, matchL, offerL, needL, nearL].forEach(l => l.addTo(map));
L.control.layers({ 'Street map': street, 'Terrain': topo, 'OpenStreetMap': osm },
  { 'Fire perimeter': fireL, 'Communities': commL, 'Needs': needL, 'Offers': offerL, 'Matches': matchL,
    'Possibly offline': zonesL, 'Distance filter': nearL }, { collapsed: true }).addTo(map);
const legend = L.control({ position: 'bottomleft' });
legend.onAdd = () => { const d = L.DomUtil.create('div', 'legend');
  d.innerHTML = `<i class="lg-need"></i>Need<br><i class="lg-med"></i>Medical services<br><i class="lg-offer"></i>Offer<br>
    <i class="lg-x">×</i>Offer inside the fire (not matched)<br><i class="lg-line"></i>Suggested match<br><i class="lg-line solid"></i>Accepted match<br>
    <i class="lg-fire"></i>Fire perimeter (2025)<br><i class="lg-zone"></i>Possibly offline
    <div class="note">Locations are community level, not exact.</div>`;
  L.DomEvent.disableClickPropagation(d); return d; };
legend.addTo(map);
map.on('zoomend', () => map.getContainer().classList.toggle('far', map.getZoom() < 7));
let followTimer = null;
map.on('moveend', () => { if (!S.follow) return; clearTimeout(followTimer); followTimer = setTimeout(renderQueue, 150); });

function drawBase(data) {
  if (data.perimeter) {
    // Canvas renderer: the season perimeter has thousands of parts.
    L.geoJSON(data.perimeter, { renderer: L.canvas({ pane: 'fire' }), interactive: false,
      style: { color: '#d9654f', weight: 1, fillColor: '#d9654f', fillOpacity: 0.22 } }).addTo(fireL);
  }
  for (const c of data.communities) {
    L.circleMarker([c.lat, c.lon], { radius: 3, className: 'comm ' + c.role, interactive: false }).addTo(commL);
    L.marker([c.lat, c.lon], { interactive: false, keyboard: false,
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
  return `<p><b>${esc(AID[n.aid_type])}</b> · ${esc(n.community)}</p><p>${esc(card.state)}</p>
    ${card.post_text ? `<p class="quote">“${esc(card.post_text)}”</p>` : ''}
    <p class="muted">Priority ${card.priority.priority.toFixed(1)}</p>`;
}
function drawMap() {
  redrawing = true;
  [needL, offerL, matchL, zonesL, nearL].forEach(l => l.clearLayers());
  for (const k in markers) delete markers[k];
  for (const z of S.quiet) {
    const p = commPt(z.community); if (!p) continue;
    L.circle([p.lat, p.lng], { radius: 9000, pane: 'zone', className: 'deadzone' })
      .bindTooltip(`Possibly offline · ${esc(z.community)}`, { direction: 'top', className: 'zone-lbl' })
      .on('click', () => { setTab('z'); document.querySelector(`.zone[data-zone="${CSS.escape(z.community)}"]`)?.setAttribute('open', ''); })
      .addTo(zonesL);
  }
  const offerPos = {};
  for (const o of S.offers) {
    if (o.status === 'withdrawn') continue;
    const p = pos(o); if (!p) continue;
    offerPos[o.id] = p;
    const x = inFire(o.community);
    L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'divlbl', iconSize: [16, 16], iconAnchor: [8, 8],
        html: `<div class="offer-ic${o.status === 'exhausted' ? ' used' : ''}${x ? ' excluded' : ''}">${x ? '×' : ''}</div>` }) })
      .bindTooltip(`<b>Offer · ${esc(o.aid_types.map(t => AID[t]).join(', '))}</b><br>${esc(o.community)} · capacity ${o.capacity}`
        + (x ? '<br>Inside the fire area: not matched' : o.status === 'exhausted' ? '<br>Fully used' : ''))
      .addTo(offerL);
  }
  const needPos = {};
  for (const { c: card } of queueRows()) {  // the map shows what the queue shows
    const n = card.need, p = pos(n); if (!p) continue;
    needPos[n.id] = p;
    const cls = 'pin-need' + (n.status === 'escalated' ? ' med' : '') + (n.status === 'claimed' ? ' taken' : '') + (S.selected === n.id ? ' sel' : '');
    markers[n.id] = L.circleMarker([p.lat, p.lng], { radius: 4 + Math.min(10, card.priority.priority * 0.6), className: cls })
      .bindPopup(needPopup(card), { maxWidth: 280 })
      .on('click', () => selectNeed(n.id, false))
      .addTo(needL);
  }
  for (const m of S.matches) {
    const a = needPos[m.need_id], b = offerPos[m.offer_id]; if (!a || !b) continue;
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { pane: 'lines', className: 'mline' + (m.status === 'claimed' ? ' solid' : ''), interactive: false }).addTo(matchL);
  }
  const loc = nearLoc();
  if (loc) L.circle([loc.lat, loc.lng], { radius: S.f.dist * 1000, className: 'near-r', interactive: false }).addTo(nearL);
  if (S.popupId && markers[S.popupId]) markers[S.popupId].openPopup();  // keep an open popup across redraws
  redrawing = false;
}

// ---------- priority queue ----------
function nearLoc() { return S.f.near === 'anywhere' ? null : commPt(S.f.near); }
const VIEWS = {
  waiting: { label: 'Needs waiting for a helper', test: c => c.need.status === 'open' },
  helped: { label: 'Needs with a helper', test: c => c.need.status === 'matched' || c.need.status === 'claimed' },
  medical: { label: 'Needs sent to medical services', test: c => c.need.status === 'escalated' },
  unverified: { label: 'Unverified posts', test: c => c.unverified },
  remote: { label: 'Needs in remote communities', test: c => c.priority.hard_to_reach >= REMOTE }
};
function queueRows() {
  const loc = nearLoc(), v = VIEWS[S.view];
  const cats = new Set(S.f.groups);
  const rows = S.cards
    .filter(c => v ? v.test(c) : cats.has(GROUP_OF[c.need.aid_type]) && !(S.f.hideTaken && c.need.status === 'claimed'))
    .map((c, i) => ({ c, i, d: loc && commPt(c.need.community) ? km(loc, commPt(c.need.community)) : null }))
    .filter(x => v || !loc || (x.d != null && x.d <= S.f.dist));
  const cmp = { priority: (a, b) => a.i - b.i, new: (a, b) => new Date(b.c.need.created_at) - new Date(a.c.need.created_at),
                near: (a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || a.i - b.i }[S.sort];
  return rows.sort(cmp);
}
function chips(card) {
  const n = card.need, t = [];
  if (n.status === 'escalated') t.push('<span class="tag med">Medical services</span>');
  t.push(`<span class="tag${n.urgency === 'immediate' ? ' critical' : ''}">${URG[n.urgency]}</span>`);
  if (n.household_size > 1) t.push(`<span class="tag">Household of ${n.household_size}</span>`);
  for (const f of n.health_flags) t.push(`<span class="tag">${FLAGS[f]}</span>`);
  if (n.needs_accessible && !n.health_flags.includes('mobility')) t.push('<span class="tag">Wheelchair access</span>');
  if (card.priority.hard_to_reach >= REMOTE) t.push('<span class="tag remote">Remote</span>');
  if (card.unverified) t.push('<span class="tag unv">Unverified</span>');
  if (n.submitted_by_proxy) t.push('<span class="tag">Posted for someone</span>');
  return t.join('');
}
function why(card) {
  const p = card.priority, parts = [`${URG[card.need.urgency]} ×${p.urgency}`];
  if (p.health > 1) parts.push(`Health ×${p.health}`);
  parts.push(`Hard to reach +${p.hard_to_reach.toFixed(2)}`);
  if (p.no_vehicle) parts.push(`No vehicle +${p.no_vehicle}`);
  if (p.medication) parts.push(`Medication +${p.medication}`);
  return parts.join(' · ');
}
function matchLine(card) {
  const m = card.match; if (!m) return '';
  return `<p class="mline-txt"><b>${m.status === 'claimed' ? 'Helper accepted' : 'Suggested helper'}</b> in ${esc(m.offer_community)}`
    + `${m.requester_confirmed ? ' · confirmed by the person who asked' : ''}<br><span class="muted">${esc(m.reason)}</span></p>`;
}
function actionButtons(n) {
  const out = [];
  if (n.status !== 'escalated') out.push(armedButton(n.id, 'medical', 'This is medical', 'Confirm: send to medical services'));
  out.push(`<button type="button" data-act="report" data-id="${esc(n.id)}">Report spam</button>`);
  return out.join('');
}
function armedButton(id, act, label, confirmLabel) {
  const armed = S.armed === act + ':' + id;
  return `<button type="button" class="${armed ? 'danger' : ''}" data-act="${act}" data-id="${esc(id)}">${armed ? confirmLabel : label}</button>`;
}
function cardHTML(x) {
  const c = x.c, n = c.need, med = n.status === 'escalated';
  return `<article class="req${S.selected === n.id ? ' sel' : ''}${n.status === 'claimed' ? ' taken' : ''}${c.fresh ? ' fresh' : ''}" data-id="${esc(n.id)}" tabindex="0">
    <div class="prio${med ? ' crit' : ''}"><b>${c.priority.priority.toFixed(1)}</b><small>priority</small></div>
    <div class="rmain">
      <h3 class="rtitle">${esc(AID[n.aid_type])}</h3>
      <p class="rloc">${esc(n.community)}${x.d != null ? ` · ${Math.round(x.d)} km from ${esc(S.f.near)}` : ''}</p>
      <div class="tags">${chips(c)}</div>
      <p class="state${med ? ' med' : ''}">${esc(c.state)}</p>
    </div>
    <details class="more"${S.openCards.has(n.id) ? ' open' : ''} data-card="${esc(n.id)}">
      <summary>Details</summary>
      ${c.post_text ? `<p class="txt">“${esc(c.post_text)}”<small> Original post (synthetic)</small></p>` : ''}
      <p class="att">Why it's ranked here: ${esc(why(c))}</p>
      ${c.notes.map(t => `<p class="note-line">${esc(t)}</p>`).join('')}
      ${med ? '<p class="safety">Medical needs go to formal health services, not volunteers. See <a href="info.html#contacts">Contacts &amp; resources</a>.</p>' : ''}
      ${matchLine(c)}
      <div class="acts">${actionButtons(n)}</div>
    </details>
  </article>`;
}
function byMapView(rows) {
  if (!S.follow) { $('#followTxt').textContent = ''; return rows.map(cardHTML).join(''); }
  const b = map.getBounds(), inside = [], outside = [];
  for (const x of rows) { const p = pos(x.c.need); (p && b.contains([p.lat, p.lng]) ? inside : outside).push(x); }
  $('#followTxt').textContent = `${inside.length} on the map · ${outside.length} elsewhere`;
  return (inside.length ? inside.map(cardHTML).join('') : '<p class="empty">Nothing in this part of the map. Zoom out or pan to see more.</p>')
    + (outside.length ? `<div class="divider"><span>Outside the map view (${outside.length})</span><button type="button" data-fit="1">Zoom map to show all</button></div>`
      + `<div class="outside list">${outside.map(cardHTML).join('')}</div>` : '');
}
function renderQueue() {
  const rows = queueRows(), v = VIEWS[S.view];
  $('#qCount').textContent = rows.length;
  $('#viewbar').innerHTML = v ? `<div class="viewbar"><span>Showing <b>${v.label}</b> (${rows.length})<small>Your filters are paused for this view.</small></span><button type="button" data-clear="1">Back to full queue</button></div>` : '';
  $('#queue').innerHTML = rows.length ? byMapView(rows)
    : `<p class="empty">${S.cards.length ? (v ? 'Nothing here right now.' : 'No needs match your filters. Try more help types or a wider distance.') : 'No needs on the board yet.'}</p>`;
}

// ---------- coordinated vs first come ----------
function renderCompare() {
  const c = S.compare, el = $('#compare');
  if (!c) { el.innerHTML = ''; return; }
  const o = c.optimal, g = c.greedy;
  const row = (label, a, b, total) => `<tr><th scope="row">${label}</th><td class="win">${a}<small> of ${total}</small></td><td>${b}<small> of ${total}</small></td></tr>`;
  el.innerHTML = `<div class="chead"><h2>Coordinated vs first come</h2><small>Same needs and offers, matched two ways</small></div>`
    + (o.needs_open === 0 ? '<p class="empty small">Nothing left to compare: every need has an accepted helper or is with medical services.</p>'
    : `<table><thead><tr><th></th><th scope="col">Coordinated</th><th scope="col">First come, first served</th></tr></thead><tbody>
        ${row('Needs served', o.needs_served, g.needs_served, o.needs_open)}
        ${row('Health needs served', o.health_served, g.health_served, o.health_open)}
        ${row('Remote needs served', o.high_barrier_served, g.high_barrier_served, o.high_barrier_open)}
      </tbody></table>`);
}

// ---------- I can help ----------
function suggestionHTML(s) {
  const n = s.need, m = s.match, accepted = m.status === 'claimed';
  return `<article class="req sugg" data-id="${esc(n.id)}">
    <div class="prio${n.status === 'escalated' ? ' crit' : ''}"><b>${s.priority.priority.toFixed(1)}</b><small>priority</small></div>
    <div class="rmain">
      <h3 class="rtitle">${esc(AID[n.aid_type])}</h3><p class="rloc">${esc(n.community)}</p>
      <div class="tags">${chips(s)}</div>
      <p class="state">${esc(s.state)}</p>
      ${s.unverified && s.post_text ? `<p class="txt">“${esc(s.post_text)}”<small> Check the details before you go.</small></p>` : ''}
      <p class="muted small">${esc(s.reason)}</p>
      <div class="acts">
        ${accepted ? '' : `<button type="button" class="primary" data-act="accept" data-match="${esc(m.id)}">Accept</button>
          <button type="button" data-act="decline" data-match="${esc(m.id)}">Not me</button>`}
        ${actionButtons(n)}
      </div>
    </div>
  </article>`;
}
function renderMyOffers() {
  const html = S.myOffers.map(id => {
    const r = S.mine.offers[id];
    if (!r) return `<div class="mycard"><p class="muted">Loading offer ${esc(id)}…</p></div>`;
    const o = r.offer;
    return `<section class="mycard">
      <header><div><h3>Your offer: ${esc(o.aid_types.map(t => AID[t]).join(', '))}</h3>
        <p class="muted small">${esc(o.community)} · ${r.remaining_capacity} of ${o.capacity} left${o.accessible ? ' · wheelchair accessible' : ''}
        ${inFire(o.community) ? ' · <b>inside the fire area, so it is not matched</b>' : ''}</p></div>
        <button type="button" class="link" data-forget-offer="${esc(id)}">Remove from this view</button></header>
      ${r.suggestions.length ? `<div class="list">${r.suggestions.map(suggestionHTML).join('')}</div>`
        : '<p class="empty small">No one needs this right now. We\'ll suggest someone as soon as they do.</p>'}
    </section>`;
  }).join('');
  $('#myOffers').innerHTML = html;
}

// ---------- I need help ----------
function myNeedHTML(id) {
  const r = S.mine.needs[id];
  if (!r) return `<div class="mycard"><p class="muted">Loading request ${esc(id)}…</p></div>`;
  const n = r.need, m = r.match, med = n.status === 'escalated';
  const confirm = m && m.status === 'claimed' && !m.requester_confirmed
    ? `<button type="button" class="primary" data-act="confirm" data-match="${esc(m.id)}">Yes, I still need this</button>` : '';
  return `<section class="mycard">
    <header><div><h3>Your request: ${esc(AID[n.aid_type])}</h3><p class="muted small">${esc(n.community)} · ${URG[n.urgency]}${n.household_size > 1 ? ` · household of ${n.household_size}` : ''}</p></div>
      <button type="button" class="link" data-forget-need="${esc(id)}">Remove from this view</button></header>
    <p class="state big${med ? ' med' : ''}">${esc(r.state)}</p>
    ${m ? `<p>Helper in <b>${esc(m.offer_community)}</b>.</p>` : ''}
    ${r.notes.map(t => `<p class="note-line">${esc(t)}</p>`).join('')}
    ${med ? '<p class="safety">Please contact local health services now. Numbers are on <a href="info.html#contacts">Contacts &amp; resources</a>. In immediate danger, call 911.</p>' : ''}
    <div class="acts">${confirm}${med ? '' : armedButton(n.id, 'medical', 'This is medical', 'Confirm: send to medical services')}</div>
  </section>`;
}
function renderMyNeeds() { $('#myNeeds').innerHTML = S.myNeeds.map(myNeedHTML).join(''); }

// ---------- live feed ----------
function feedItemHTML(f) {
  const lines = f.items.map(it => {
    const isNeed = 'aid_type' in it;
    const what = isNeed ? AID[it.aid_type] : it.aid_types.map(t => AID[t]).join(', ');
    const bits = [isNeed ? 'Need' : 'Offer', what, it.community === 'unknown' ? 'place unknown' : it.community];
    if (isNeed) { bits.push(URG[it.urgency]); if (it.household_size > 1) bits.push('household of ' + it.household_size);
      it.health_flags.forEach(fl => bits.push(FLAGS[fl])); }
    else bits.push('room for ' + it.capacity);
    const m = isNeed && f.new_matches.find(x => x.need_id === it.id);
    const notes = f.notes.filter(n => n.need_id === it.id || n.offer_id === it.id).map(n => n.note);
    const outcome = it.status === 'escalated' ? 'Sent to medical services'
      : m ? m.reason : isNeed ? (notes.find(t => !t.startsWith('Unverified')) || 'Waiting for a helper') : 'Added to the offers';
    return `<li class="${isNeed ? 'is-need' : 'is-offer'}"><span>${bits.map(esc).join(' · ')}</span>
      ${it.parse_confidence < 0.6 ? '<span class="tag unv">Unverified</span>' : ''}<small>${esc(outcome)}</small></li>`;
  }).join('');
  return `<article class="post${f.fresh && Date.now() - f.fresh < 6000 ? ' fresh' : ''}">
    <header><span class="ch">${CHANNEL[f.post.channel] || esc(f.post.channel)}</span><span>${new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span></header>
    <p>“${esc(f.post.text)}”</p>
    <ul class="parsed">${lines || '<li><small>Nothing to act on in this post.</small></li>'}</ul>
  </article>`;
}
function renderFeed() {
  $('#fCount').textContent = S.feed.length || '';
  $('#feed').innerHTML = S.feed.length ? S.feed.map(feedItemHTML).join('')
    : '<p class="empty">No posts this session yet. Press <b>Simulate new post</b> or turn on the live feed.</p>';
}

// ---------- possibly offline ----------
function renderZones() {
  $('#zCount').textContent = S.quiet.length;
  $('#zones').innerHTML = S.quiet.length ? S.quiet.map(z => `
    <details class="zone${z.access_barrier >= REMOTE ? ' remote' : ''}" data-zone="${esc(z.community)}">
      <summary><span class="zname"><b>${esc(z.community)}</b><small>${esc(BAND[z.distance_band] || z.distance_band)} · ${plural(z.needs_received, 'request', 'requests')}</small></span>
        ${z.access_barrier >= REMOTE ? '<span class="sev">Remote</span>' : ''}</summary>
      <div class="zbody">
        <div class="why"><span>${esc(BAND[z.distance_band] || z.distance_band)}</span><span>${plural(z.needs_received, 'request', 'requests')} received</span><span>Hard to reach ${z.access_barrier.toFixed(2)}</span></div>
        <p class="safety">${QUIET_NOTE}</p>
        <div class="acts"><button type="button" data-zmap="${esc(z.community)}">Show on map</button><a class="btn" href="info.html#contacts">Emergency contacts</a></div>
      </div>
    </details>`).join('') : '<p class="empty">No communities flagged right now.</p>';
}

// ---------- header + status ----------
function renderHeader() {
  const open = S.needs.filter(n => n.status === 'open');
  const healthWaiting = open.filter(isHealth).length;
  $('#headline').textContent = S.needs.length || S.offers.length
    ? `${plural(healthWaiting, 'health need', 'health needs')} waiting · ${plural(S.quiet.length, 'community', 'communities')} may be cut off`
    : 'No posts on the board yet';
  const count = st => S.needs.filter(n => st.includes(n.status)).length;
  const people = open.reduce((s, n) => s + n.household_size, 0);
  const st = [
    ['waiting', count(['open']), 'Needs waiting for a helper', 'hot'],
    ['waiting', people, 'People still waiting', ''],
    ['helped', count(['matched', 'claimed']), 'Needs with a helper', ''],
    ['medical', count(['escalated']), 'Sent to medical services', 'hot'],
    ['remote', S.cards.filter(c => c.priority.hard_to_reach >= REMOTE && c.need.status !== 'claimed').length, 'Needs in remote communities', ''],
    ['unverified', S.cards.filter(c => c.unverified).length, 'Unverified posts', ''],
    ['offline', S.quiet.length, 'Communities possibly offline', 'dead'],
    ['offers', S.offers.filter(o => o.status === 'open').length, 'Offers with room left', '']
  ];
  $('#stats').innerHTML = st.map(([go, v, l, c]) => `<button type="button" role="menuitem" class="sitem ${c}" data-go="${go}"><span class="num">${v}</span><span>${l}</span><span class="go" aria-hidden="true">›</span></button>`).join('')
    + `<div class="sfoot">${S.armed === 'reset' ? `<button type="button" class="danger" data-go="reset">Confirm: clear the board and load ${DEMO_POSTS} demo posts</button>`
      : '<button type="button" data-go="reset">Reset demo</button>'}</div>`;
}
function renderBanner() {
  const b = $('#banner');
  if (S.offline) {
    b.hidden = false;
    b.innerHTML = `Can't reach the backend at <code>${esc(API || location.origin)}</code>. Start it from the repo root: <code>uvicorn backend.app:app --reload</code>, then open <code>http://127.0.0.1:8000/board/</code>.`;
  } else if (!S.needs.length && !S.offers.length) {
    b.hidden = false;
    b.innerHTML = `The board is empty. <button type="button" class="primary" data-go="seed">Load ${DEMO_POSTS} demo posts</button>`;
  } else b.hidden = true;
}

function renderAll() { renderHeader(); renderBanner(); renderCompare(); renderQueue(); renderMyOffers(); renderMyNeeds(); renderFeed(); renderZones(); drawMap(); }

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
async function refresh({ compare = false } = {}) {
  try {
    const q = `?event_id=${EVENT}`;
    const [cards, needs, offers, matches, quiet] = await Promise.all([
      api('/priority' + q), api('/needs' + q), api('/offers' + q), api('/matches' + q), api(`/events/${EVENT}/quiet-communities`)]);
    const fresh = new Set(S.cards.filter(c => c.fresh && Date.now() - c.fresh < 6000).map(c => c.need.id));
    Object.assign(S, { cards, needs, offers, matches, quiet, offline: false });
    for (const c of cards) if (fresh.has(c.need.id)) c.fresh = Date.now();
    await loadMine();
    if (compare || !S.compare || Date.now() - (S.compareAt || 0) > COMPARE_MS) { S.compare = await api('/match/compare' + q); S.compareAt = Date.now(); }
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
    $('#announce').textContent = it ? `New ${'aid_type' in it ? 'need' : 'offer'} from ${CHANNEL[r.post.channel]}: ${'aid_type' in it ? AID[it.aid_type] : it.aid_types.map(t => AID[t]).join(', ')} in ${it.community}` : 'New post';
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
  await refresh({ compare: true });
}

// ---------- tabs, filters, menus ----------
function setTab(t) { S.tab = t; for (const k of ['Q', 'H', 'N', 'F', 'Z']) { $('#tab' + k).setAttribute('aria-selected', t === k.toLowerCase()); $('#pane' + k).hidden = t !== k.toLowerCase(); } }
for (const k of ['Q', 'H', 'N', 'F', 'Z']) $('#tab' + k).addEventListener('click', () => setTab(k.toLowerCase()));

function saveFilters() { local.set('filters', S.f); }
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
}
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-group]'); if (!b) return; const k = b.dataset.group;
  S.f.groups = S.f.groups.includes(k) ? S.f.groups.filter(g => g !== k) : [...S.f.groups, k]; saveFilters(); renderFilters(); renderQueue(); drawMap(); });
$('#catAll').addEventListener('click', () => { S.f.groups = S.f.groups.length === Object.keys(GROUPS).length ? [] : Object.keys(GROUPS); saveFilters(); renderFilters(); renderQueue(); drawMap(); });
$('#near').addEventListener('change', e => { S.f.near = e.target.value; saveFilters(); renderFilters(); renderQueue(); drawMap();
  const p = nearLoc(); if (p) map.flyTo([p.lat, p.lng], 7); });
$('#dist').addEventListener('input', e => { S.f.dist = Number(e.target.value); $('#distOut').textContent = S.f.dist + ' km'; saveFilters(); renderQueue(); drawMap(); });
$('#hideTaken').addEventListener('change', e => { S.f.hideTaken = e.target.checked; saveFilters(); renderQueue(); drawMap(); });
$('#filters').addEventListener('submit', e => e.preventDefault());
$('#sort').addEventListener('change', e => { S.sort = e.target.value; renderQueue(); });
$('#follow').checked = S.follow;
$('#follow').addEventListener('change', e => { S.follow = e.target.checked; local.set('follow', S.follow); renderQueue(); });

function go(where) {
  if (where === 'reset' || where === 'seed') {
    if (where === 'reset' && S.armed !== 'reset') { S.armed = 'reset'; renderHeader(); return; }
    $('#smenu').open = false; S.feed = [];
    act(() => api(`/reset?event_id=${EVENT}&seed=${DEMO_POSTS}`, { method: 'POST' }), r => `Board reset: ${r.needs} needs and ${r.offers} offers loaded`);
    return;
  }
  $('#smenu').open = false;
  if (where === 'offline') setTab('z');
  else if (where === 'offers') { setTab('h'); $('#asOffer').closest('details').open = true; }
  else { S.view = where; setTab('q'); renderQueue(); drawMap(); }
  $('.tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  if ($('#smenu').open && !e.target.closest('#smenu')) { $('#smenu').open = false; if (S.armed === 'reset') S.armed = null; }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#smenu').open = false; });
$('#viewbar').addEventListener('click', e => { if (e.target.closest('[data-clear]')) { S.view = 'all'; renderQueue(); drawMap(); } });

// ---------- actions on cards ----------
let toastTimer = null;
function toast(msg) { $('#toastTxt').textContent = msg; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 6000); }

function selectNeed(id, fly = true) {
  S.selected = id; S.popupId = id; setTab('q'); S.openCards.add(id); renderQueue();
  document.querySelector(`.req[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  drawMap();  // re-styles the selected marker and reopens its popup
  const m = markers[id];
  if (fly && m) map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 9));
}
// One handler for every card action, wherever the card is (queue, I can help, I need help).
document.querySelector('.panel').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (b) {
    const { act: a, id, match } = b.dataset;
    if (a === 'medical') {
      if (S.armed !== 'medical:' + id) { S.armed = 'medical:' + id; renderAll(); return; }
      act(() => api(`/needs/${encodeURIComponent(id)}/escalate`, { method: 'POST' }), 'Sent to medical services. Any helper it had is freed for someone else.');
    }
    if (a === 'report') act(() => api(`/needs/${encodeURIComponent(id)}/report`, { method: 'POST' }),
      r => r.hidden ? 'Reported. This post is now hidden after several reports.' : `Reported (${plural(r.reports, 'report', 'reports')} so far).`);
    if (a === 'accept') act(() => api(`/matches/${encodeURIComponent(match)}/accept`, { method: 'POST' }), 'Accepted. Waiting for the person to confirm.');
    if (a === 'decline') act(() => api(`/matches/${encodeURIComponent(match)}/decline`, { method: 'POST' }), "Declined. We won't suggest this one to you again.");
    if (a === 'confirm') act(() => api(`/matches/${encodeURIComponent(match)}/confirm`, { method: 'POST' }), 'Confirmed. Your helper knows you still need this.');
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
  const card = e.target.closest('#queue .req');
  if (card && !e.target.closest('a, summary, .more')) selectNeed(card.dataset.id);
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
    $('#nflags').innerHTML = Object.entries(FLAGS).map(([k, l]) => `<label class="check"><input type="checkbox" value="${k}"> ${l}</label>`).join('');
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
  await refresh({ compare: true });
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
    $('#nreadMsg').textContent = (n.parse_confidence < 0.6 ? 'Read with low confidence: please check every field. ' : 'Filled in: please check the fields. ')
      + (!S.communities[n.community] ? 'Pick your community. ' : '') + (also.length ? `Also mentions ${also.join(', ')}: post that separately.` : '');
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
  await refresh({ compare: true });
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

// ---------- live feed controls ----------
$('#tick').addEventListener('click', () => { tick(); });
$('#live').addEventListener('click', () => {
  S.live = !S.live; $('#live').setAttribute('aria-pressed', S.live);
  $('#liveTxt').textContent = S.live ? 'Live feed on' : 'Live feed paused';
  if (S.live) tick();
});
setInterval(() => { if (S.live) tick(); }, TICK_MS);
setInterval(() => { if (!S.live && !S.busy) refresh(); }, POLL_MS);

// ---------- boot ----------
(async function boot() {
  try {
    const base = await api(`/events/${EVENT}/map`);
    for (const c of base.communities) S.communities[c.name] = c;
    drawBase(base);
  } catch (e) {
    S.offline = e instanceof TypeError; if (!S.offline) toast(e.message);
  }
  renderFilters(); renderForms();
  await refresh({ compare: true });
})();
}
