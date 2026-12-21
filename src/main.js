import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { distance, greenDistances, hazardRange, isAhead, centroid, M_TO_YD } from './geo.js';
import { pickHole } from './nav.js';
import { nearbyCourses, searchCourses, fetchCourse } from './osm.js';
import { playerTotals, splits, fmtVs, scoreClass } from './scoring.js';
import { store } from './store.js';
import { createGps } from './gps.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

const S = { tab: 'play', round: null, course: null, holeN: null, pos: null, acc: null, fixT: 0, gps: 'searching', auto: true, nav: undefined, offCourse: false, units: store.units() };
let map, layers, playerMarker, accCircle;

const dist = (m) => (S.units === 'yd' ? Math.round(m * M_TO_YD) : Math.round(m));
const unitLabel = () => S.units;
const hole = () => S.course?.holes.find((h) => h.n === S.holeN);
const roundHole = (n) => S.round.holes.find((h) => h.n === n);

function loadActive() {
  const id = store.activeRoundId();
  S.round = store.rounds().find((r) => r.id === id) || null;
  S.course = S.round ? store.courses()[S.round.courseId] || null : null;
  if (S.round && !S.course) S.round = null;
  S.holeN = S.round ? (S.round.holes.find((h) => !S.round.players.every((p) => S.round.scores[p.id]?.[h.n])) || S.round.holes[0]).n : null;
}

// ---------- tabs ----------
function showTab(t) {
  S.tab = t;
  for (const s of ['play', 'card', 'rounds', 'courses']) $('#' + s).hidden = s !== t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  if (t === 'play') { gps.enable(); setTimeout(() => map?.invalidateSize(), 50); } else gps.disable();
  if (t === 'card') renderCard();
  if (t === 'rounds') renderRounds();
  if (t === 'courses') renderCourses();
}
document.querySelector('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });

// ---------- GPS ----------
const gps = createGps(
  (f) => {
    S.pos = f.pos; S.acc = f.acc; S.fixT = f.t; S.gps = 'ok';
    if (S.course && S.auto) {
      const holes = S.course.holes.filter((h) => roundHole(h.n));
      const r = pickHole(holes, S.pos, S.holeN, S.nav);
      S.nav = r.state; S.offCourse = r.offCourse;
      if (r.n !== S.holeN && r.n != null) { S.holeN = r.n; updatePlay(true); return; }
    }
    updatePlay(false);
  },
  (s) => { S.gps = s.state; updateGpsBar(); },
);
setInterval(() => { if (S.tab === 'play') updateGpsBar(); }, 5000);

// ---------- Play ----------
function buildPlay() {
  map?.remove(); map = null;
  const el = $('#play');
  if (!S.round) {
    el.innerHTML = `<div style="padding:20px"><h2>No round in progress</h2><p class="mut">Pick a course and start a round to use GPS distances and the scorecard.</p><button class="btn" data-go="courses">Choose a course</button></div>`;
    el.onclick = (e) => { if (e.target.dataset.go) showTab(e.target.dataset.go); };
    return;
  }
  el.innerHTML = `
    <div class="hbar"><button class="nav" data-a="prev">‹</button><div class="t" id="ht"></div><button class="nav" data-a="next">›</button></div>
    <div class="dist"><div><div class="n" id="dF">–</div><div class="l">FRONT</div></div>
      <div class="c"><div class="n" id="dC">–</div><div class="l" id="dCl">CENTRE</div></div>
      <div><div class="n" id="dB">–</div><div class="l">BACK</div></div></div>
    <div class="gpsbar" id="gb"></div>
    <div style="position:relative;flex:1;display:flex"><div id="map"></div>
      <button class="btn sm" data-a="recenter" style="position:absolute;right:8px;top:8px;z-index:500">⌖ Fit</button></div>
    <div class="hz" id="hz"></div>
    <div class="scorebar" id="sb"></div>`;
  el.onclick = onPlayClick;
  map = L.map('map', { zoomControl: false, attributionControl: true, maxZoom: 20 });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri · Course data © OpenStreetMap contributors' }).addTo(map);
  layers = L.layerGroup().addTo(map);
  playerMarker = null; accCircle = null;
  map.setView(S.course.center || [0, 0], 16);
  updatePlay(true);
}

function onPlayClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const ns = S.round.holes.map((h) => h.n), i = ns.indexOf(S.holeN);
  if (b.dataset.a === 'prev') { S.auto = false; S.holeN = ns[(i - 1 + ns.length) % ns.length]; updatePlay(true); }
  if (b.dataset.a === 'next') { S.auto = false; S.holeN = ns[(i + 1) % ns.length]; updatePlay(true); }
  if (b.dataset.a === 'auto') { S.auto = true; S.nav = undefined; updateHeader(); }
  if (b.dataset.a === 'par') openParSheet();
  if (b.dataset.a === 'score') openScoreSheet();
  if (b.dataset.a === 'recenter') fitMap();
  if (b.dataset.a === 'units') { S.units = S.units === 'yd' ? 'm' : 'yd'; store.setUnits(S.units); updatePlay(false); }
}

function updatePlay(holeChanged) {
  if (!map) return;
  if (holeChanged) { drawHole(); updateHeader(); updateScorebar(); }
  updateDistances(); updateGpsBar(); updatePlayer();
}

function updateHeader() {
  const h = hole(), rh = roundHole(S.holeN);
  const par = rh?.par;
  $('#ht').innerHTML = `<b>Hole ${S.holeN}</b><small><span data-a="par" style="text-decoration:underline">Par ${par ?? '?'}</span>${h?.si ? ` · SI ${h.si}` : ''}${h?.yards ? ` · ${h.yards}m` : ''} · ${S.auto ? 'AUTO' : '<span data-a="auto" style="text-decoration:underline">Manual – tap for auto</span>'}</small>`;
}

function updateDistances() {
  const h = hole(); let f = '–', c = '–', b = '–', note = 'CENTRE';
  if (!h?.green) note = 'NO GREEN MAPPED';
  else if (S.pos && S.gps === 'ok') { const d = greenDistances(S.pos, h.green); f = dist(d.front); c = dist(d.centre); b = dist(d.back); }
  $('#dF').textContent = f; $('#dC').textContent = c; $('#dB').textContent = b; $('#dCl').textContent = note;
  // hazards ahead
  const hz = $('#hz');
  if (!h || !S.pos || !h.green) { hz.innerHTML = h && !h.hazards.length ? '<span style="background:#eee">No hazards mapped</span>' : ''; return; }
  const gc = centroid(h.green), dg = distance(S.pos, gc);
  const items = h.hazards.map((z) => ({ z, r: hazardRange(S.pos, z.poly), c: centroid(z.poly) }))
    .filter((x) => x.r.far > 5 && x.r.near < dg + 10 && isAhead(S.pos, gc, x.c))
    .sort((a, b) => a.r.near - b.r.near).slice(0, 8);
  hz.innerHTML = items.length ? items.map((x) => `<span class="${x.z.type}">${x.z.type === 'water' ? 'Water' : 'Bunker'} ${dist(x.r.near)}–${dist(x.r.far)}</span>`).join('') : '<span style="background:#eee">No hazards ahead (mapped)</span>';
}

function updateGpsBar() {
  const g = $('#gb'); if (!g) return;
  const u = `<span data-a="units" style="text-decoration:underline">${unitLabel()}</span>`;
  const msgs = { searching: 'Finding GPS…', denied: 'Location permission denied – enable it in browser/site settings', unavailable: 'GPS unavailable on this device', timeout: 'GPS timed out – move to open sky', unsupported: 'Geolocation not supported' };
  let txt, bad = false;
  if (S.gps !== 'ok') { txt = msgs[S.gps] || S.gps; bad = S.gps !== 'searching'; }
  else {
    const age = (Date.now() - S.fixT) / 1000;
    if (age > 20) { txt = `No fix for ${Math.round(age)}s`; bad = true; }
    else if (S.offCourse) { txt = 'You are not at this course'; bad = true; }
    else txt = `GPS ±${dist(S.acc)} ${unitLabel()} · ${S.acc <= 10 ? 'good' : S.acc <= 25 ? 'fair' : 'POOR – distances approximate'}`;
    if (S.acc > 25) bad = true;
  }
  g.className = 'gpsbar' + (bad ? ' bad' : '');
  g.innerHTML = `<span>${txt}</span>${u}`;
}

function drawHole() {
  layers.clearLayers();
  const h = hole(); if (!h) return;
  if (h.tee) L.polygon(h.tee, { color: '#fff', weight: 1, fillColor: '#7bc67b', fillOpacity: .5 }).addTo(layers);
  if (h.green) L.polygon(h.green, { color: '#fff', weight: 2, fillColor: '#2ecc71', fillOpacity: .45 }).addTo(layers);
  for (const z of h.hazards) L.polygon(z.poly, z.type === 'water' ? { color: '#4aa3ff', weight: 2, fillColor: '#2f7cff', fillOpacity: .5 } : { color: '#f5deb3', weight: 2, fillColor: '#f5deb3', fillOpacity: .55 }).addTo(layers);
  if (h.line?.length > 1) L.polyline(h.line, { color: '#fff', weight: 2, dashArray: '6 6', opacity: .8 }).addTo(layers);
  fitMap();
}
function fitMap() {
  const h = hole(); if (!map || !h) return;
  const pts = [...(h.line || []), ...(h.green || [])];
  if (S.pos && S.gps === 'ok' && !S.offCourse) pts.push(S.pos);
  if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 19 });
}

function updatePlayer() {
  if (!S.pos || S.gps !== 'ok') return;
  if (!playerMarker) {
    playerMarker = L.marker(S.pos, { icon: L.divIcon({ className: '', html: '<div class="pdot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
    accCircle = L.circle(S.pos, { radius: S.acc, color: '#1a73e8', weight: 1, fillOpacity: .12, interactive: false }).addTo(map);
  } else { playerMarker.setLatLng(S.pos); accCircle.setLatLng(S.pos).setRadius(S.acc); }
}

// ---------- scoring UI ----------
function updateScorebar() {
  $('#sb').innerHTML = S.round.players.map((p) => {
    const s = S.round.scores[p.id]?.[S.holeN];
    return `<button data-a="score"><small>${esc(p.name)}</small><b>${s ?? '–'}</b></button>`;
  }).join('');
}
function openSheet(html, onClick) {
  const sh = $('#sheet'); sh.hidden = false; sh.innerHTML = `<div class="in">${html}</div>`;
  sh.onclick = (e) => {
    if (e.target === sh) return closeSheet();
    const b = e.target.closest('[data-s]'); if (b) onClick(b.dataset.s, b);
  };
}
function closeSheet() { $('#sheet').hidden = true; if (S.tab === 'play' && map) updateScorebar(); if (S.tab === 'card') renderCard(); }

function openScoreSheet() {
  const draw = () => {
    const par = roundHole(S.holeN)?.par;
    openSheet(`<h2>Hole ${S.holeN} · Par ${par ?? '?'}</h2>` + S.round.players.map((p) => {
      const s = S.round.scores[p.id]?.[S.holeN];
      return `<div class="stp"><div class="nm">${esc(p.name)}</div><div class="row"><button data-s="-" data-p="${p.id}">−</button><div class="v">${s ?? '–'}</div><button data-s="+" data-p="${p.id}">+</button></div></div>`;
    }).join('') + `<div class="row" style="margin-top:12px"><button class="btn" style="flex:1" data-s="done">Done</button><button class="btn alt" data-s="next">Next hole ›</button></div>`,
    (a, b) => {
      if (a === 'done') return closeSheet();
      if (a === 'next') { const ns = S.round.holes.map((h) => h.n); S.holeN = ns[(ns.indexOf(S.holeN) + 1) % ns.length]; closeSheet(); if (map) updatePlay(true); return; }
      const pid = b.dataset.p, sc = (S.round.scores[pid] ||= {}), cur = sc[S.holeN];
      const base = roundHole(S.holeN)?.par || 4;
      sc[S.holeN] = a === '+' ? (cur ? cur + 1 : base) : cur ? Math.max(1, cur - 1) : base;
      store.saveRound(S.round); draw();
    });
  };
  draw();
}

function openParSheet() {
  openSheet(`<h2>Hole ${S.holeN}: set par</h2><p class="mut">Par is missing or wrong in the map data. Your change is saved to this course on this device.</p><div class="row">${[3, 4, 5, 6].map((p) => `<button class="btn" style="flex:1" data-s="${p}">${p}</button>`).join('')}</div>`, (a) => {
    const par = +a;
    roundHole(S.holeN).par = par;
    const ch = S.course.holes.find((h) => h.n === S.holeN); if (ch) ch.par = par;
    store.saveCourse(S.course); store.saveRound(S.round); closeSheet(); updateHeader();
  });
}

// ---------- Card ----------
function cardTable(r) {
  const head = `<tr><th>Hole</th><th>Par</th>${r.players.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr>`;
  const row = (h) => `<tr data-s="h${h.n}"><td>${h.n}</td><td>${h.par ?? '?'}</td>${r.players.map((p) => { const s = r.scores[p.id]?.[h.n]; return `<td class="${scoreClass(s, h.par)}">${s ?? ''}</td>`; }).join('')}</tr>`;
  const sub = (label, hs) => {
    const par = hs.every((h) => h.par) ? hs.reduce((s, h) => s + h.par, 0) : '?';
    return `<tr><td class="nm tot">${label}</td><td class="tot">${par}</td>${r.players.map((p) => `<td class="tot">${playerTotals({ ...r, holes: hs }, p.id).gross || ''}</td>`).join('')}</tr>`;
  };
  const front = r.holes.slice(0, 9), back = r.holes.slice(9);
  let body = front.map(row).join('') + (back.length ? sub('OUT', front) + back.map(row).join('') + sub('IN', back) : '');
  body += `<tr><td class="nm tot">TOTAL</td><td class="tot">${r.holes.every((h) => h.par) ? r.holes.reduce((s, h) => s + h.par, 0) : '?'}</td>${r.players.map((p) => `<td class="tot">${playerTotals(r, p.id).gross || ''}</td>`).join('')}</tr>`;
  body += `<tr><td class="nm tot">vs PAR</td><td class="tot"></td>${r.players.map((p) => `<td class="tot">${fmtVs(playerTotals(r, p.id).vsPar)}</td>`).join('')}</tr>`;
  return `<table>${head}${body}</table><p class="mut" style="font-size:13px">Gross strokes. "vs PAR" covers holes played so far and shows – if any played hole has no par.</p>`;
}

function renderCard() {
  const el = $('#card');
  if (!S.round) { el.innerHTML = '<h2>Scorecard</h2><p class="mut">No active round. Start one from Courses, or open one from Rounds.</p>'; return; }
  el.innerHTML = `<h2>${esc(S.round.courseName)}</h2><p class="mut">${new Date(S.round.date).toLocaleDateString()} · tap a row to edit</p>${cardTable(S.round)}
    <div class="row" style="margin-top:12px"><button class="btn bad" data-s="end">Finish round</button></div>`;
  el.onclick = (e) => {
    const tr = e.target.closest('tr[data-s]');
    if (tr) { S.holeN = +tr.dataset.s.slice(1); S.auto = false; openScoreSheet(); }
    if (e.target.dataset.s === 'end' && confirm('Finish this round? It stays in Rounds.')) { store.setActiveRoundId(null); loadActive(); buildPlay(); renderCard(); }
  };
}

// ---------- Rounds ----------
function renderRounds() {
  const rs = store.rounds(), el = $('#rounds');
  el.innerHTML = `<h2>Rounds</h2>` + (rs.length ? rs.map((r) => `<div class="card"><b>${esc(r.courseName)}</b>${r.id === S.round?.id ? ' <span class="chip">ACTIVE</span>' : ''}<div class="mut">${new Date(r.date).toLocaleDateString()} · ${r.holes.length} holes</div>
    ${r.players.map((p) => { const t = playerTotals(r, p.id); return `<div>${esc(p.name)}: <b>${t.gross || '–'}</b> <span class="mut">(${fmtVs(t.vsPar)} · ${t.played}/${r.holes.length} holes)</span></div>`; }).join('')}
    <div class="row" style="margin-top:8px"><button class="btn sm" data-r="${r.id}" data-s="open">Open</button><button class="btn sm bad" data-r="${r.id}" data-s="del">Delete</button></div></div>`).join('') : '<p class="mut">No rounds yet.</p>');
  el.onclick = (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    if (b.dataset.s === 'open') { store.setActiveRoundId(b.dataset.r); loadActive(); buildPlay(); showTab('card'); }
    if (b.dataset.s === 'del' && confirm('Delete this round permanently?')) { store.deleteRound(b.dataset.r); if (S.round?.id === b.dataset.r) { store.setActiveRoundId(null); loadActive(); buildPlay(); } renderRounds(); }
  };
}

// ---------- Courses ----------
let found = [], findMsg = '';
function qualityChip(c) {
  const q = c.quality;
  return `<span class="chip">${q.holes} holes</span><span class="chip">${q.withGreen} greens</span><span class="chip">${q.withPar} par</span><span class="chip">${q.hazards} hazards</span>`;
}
function renderCourses() {
  const saved = Object.values(store.courses()), el = $('#courses');
  el.innerHTML = `<h2>Courses</h2>
  ${saved.map((c) => `<div class="card"><b>${esc(c.name)}</b><div style="margin:4px 0">${qualityChip(c)}</div>
    ${c.quality.holes < 9 ? '<div class="warn">Few holes mapped in OpenStreetMap – GPS distances will be incomplete here.</div>' : ''}
    <div class="row"><button class="btn sm" data-s="start" data-c="${esc(c.id)}">Start round</button><button class="btn sm bad" data-s="rm" data-c="${esc(c.id)}">Remove</button></div></div>`).join('') || '<p class="mut">No courses saved yet. Find one below.</p>'}
  <h2 style="margin-top:18px">Add a course</h2>
  <div class="row"><button class="btn" data-s="near" style="flex:1">Find courses near me</button></div>
  <div class="row" style="margin-top:8px"><input type="search" id="q" placeholder="Search by name"><button class="btn alt" data-s="search">Go</button></div>
  <div id="found">${findMsg ? `<p class="mut">${esc(findMsg)}</p>` : ''}${found.map((c, i) => `<div class="card"><b>${esc(c.name)}</b><div class="mut">${c.km != null ? c.km.toFixed(1) + ' km away' : ''}</div><button class="btn sm" data-s="dl" data-i="${i}">Download course data</button></div>`).join('')}</div>
  <h2 style="margin-top:18px">Import</h2><p class="mut">Add a course from a Fairway JSON file (same format as downloaded courses).</p>
  <input type="file" id="imp" accept="application/json,.json">
  <p class="mut" style="font-size:12px;margin-top:20px">Course geometry © OpenStreetMap contributors (ODbL), fetched live via Overpass. Coverage and accuracy vary by course – holes, greens, bunkers and par may be missing. Satellite imagery © Esri.</p>`;
  el.onclick = onCoursesClick;
  $('#imp').onchange = importCourse;
}

async function onCoursesClick(e) {
  const b = e.target.closest('[data-s]'); if (!b) return;
  const a = b.dataset.s;
  if (a === 'start') return openStartSheet(b.dataset.c);
  if (a === 'rm' && confirm('Remove this course from the device? Past rounds are kept.')) { store.deleteCourse(b.dataset.c); return renderCourses(); }
  if (a === 'near') {
    findMsg = 'Getting your location…'; found = []; renderCourses();
    navigator.geolocation.getCurrentPosition(async (p) => {
      try {
        findMsg = 'Searching OpenStreetMap…'; renderCourses();
        const me = [p.coords.latitude, p.coords.longitude];
        found = (await nearbyCourses(...me)).map((c) => ({ ...c, km: distance(me, c.center) / 1000 })).slice(0, 15);
        findMsg = found.length ? '' : 'No golf courses found within 25 km in OpenStreetMap.';
      } catch (err) { findMsg = 'Search failed: ' + err.message; }
      renderCourses();
    }, () => { findMsg = 'Could not get your location – allow location access, or search by name.'; renderCourses(); }, { timeout: 15000 });
  }
  if (a === 'search') {
    const q = $('#q').value; findMsg = 'Searching…'; found = []; renderCourses(); $('#q').value = q;
    try { found = await searchCourses(q); findMsg = found.length ? '' : 'No matches (enter at least 3 letters).'; } catch (err) { findMsg = 'Search failed: ' + err.message; }
    renderCourses(); $('#q').value = q;
  }
  if (a === 'dl') {
    b.disabled = true; b.textContent = 'Downloading…';
    try {
      const c = await fetchCourse(found[+b.dataset.i]);
      if (!c.holes.length) { findMsg = `${c.name}: no numbered holes are mapped in OpenStreetMap, so GPS hole data isn't available for it.`; found = []; return renderCourses(); }
      store.saveCourse(c); found = []; findMsg = ''; renderCourses();
    } catch (err) { b.disabled = false; b.textContent = 'Failed – ' + err.message + ' (tap to retry)'; }
  }
}

function importCourse(e) {
  const f = e.target.files[0]; if (!f) return;
  f.text().then((t) => {
    const c = JSON.parse(t);
    if (!c.id || !c.name || !Array.isArray(c.holes) || !c.holes.every((h) => Number.isFinite(h.n))) throw new Error('Not a Fairway course file');
    c.hazards ??= []; c.holes.forEach((h) => (h.hazards ??= []));
    c.quality ??= { holes: c.holes.length, withGreen: c.holes.filter((h) => h.green).length, withPar: c.holes.filter((h) => h.par).length, hazards: c.holes.reduce((s, h) => s + h.hazards.length, 0) };
    store.saveCourse(c); renderCourses();
  }).catch((err) => alert('Import failed: ' + err.message));
}

function openStartSheet(courseId) {
  const c = store.courses()[courseId];
  const saved = JSON.parse(localStorage.getItem('fw:players') || '["Me"]');
  openSheet(`<h2>${esc(c.name)}</h2><p class="mut">Players (comma separated, up to 4)</p><input type="text" id="pl" value="${esc(saved.join(', '))}">
    <p class="mut">Holes</p><div class="row"><button class="btn" data-s="all" style="flex:1">All ${c.holes.length}</button>${c.holes.some((h) => h.n <= 9) && c.holes.some((h) => h.n > 9) ? '<button class="btn alt" data-s="f9">Front 9</button><button class="btn alt" data-s="b9">Back 9</button>' : ''}</div>`, (a) => {
    const names = $('#pl').value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 4);
    if (!names.length) names.push('Me');
    localStorage.setItem('fw:players', JSON.stringify(names));
    const hs = c.holes.filter((h) => a === 'all' || (a === 'f9' ? h.n <= 9 : h.n > 9));
    const r = { id: uid(), courseId, courseName: c.name, date: new Date().toISOString(), players: names.map((name) => ({ id: uid(), name })), holes: hs.map((h) => ({ n: h.n, par: h.par })), scores: {} };
    store.saveRound(r); store.setActiveRoundId(r.id); loadActive(); S.auto = true; S.nav = undefined; S.offCourse = false;
    $('#sheet').hidden = true; buildPlay(); showTab('play');
  });
}

// ---------- boot ----------
loadActive(); buildPlay(); showTab('play');
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js');
