// Course data from OpenStreetMap (ODbL) via the Overpass API. Nothing here is invented: if OSM lacks a
// hole, green or par, the course object says so and the UI shows it as missing.
import { centroid, distance, distToPolyline } from './geo.js';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export async function overpass(query) {
  let lastErr;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query) });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      return (await res.json()).elements || [];
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Overpass unreachable');
}

const summarise = (e) => ({
  osmType: e.type, osmId: e.id, name: e.tags?.name || 'Unnamed golf course',
  center: e.center ? [e.center.lat, e.center.lon] : null,
});

export async function nearbyCourses(lat, lon, radiusM = 25000) {
  const q = `[out:json][timeout:25];(way["leisure"="golf_course"](around:${radiusM},${lat},${lon});relation["leisure"="golf_course"](around:${radiusM},${lat},${lon}););out center tags;`;
  const list = (await overpass(q)).map(summarise).filter((c) => c.center);
  return list.sort((a, b) => distance([lat, lon], a.center) - distance([lat, lon], b.center));
}

export async function searchCourses(name) {
  const safe = name.replace(/[^\p{L}\p{N} '&.-]/gu, '').trim();
  if (safe.length < 3) return [];
  const q = `[out:json][timeout:30];(way["leisure"="golf_course"]["name"~"${safe}",i];relation["leisure"="golf_course"]["name"~"${safe}",i];);out center tags 25;`;
  return (await overpass(q)).map(summarise).filter((c) => c.center);
}

export async function fetchCourse(summary) {
  const areaId = summary.osmType === 'relation' ? 3600000000 + summary.osmId : 2400000000 + summary.osmId;
  const q = `[out:json][timeout:60];area(${areaId})->.a;(way["golf"](area.a););out geom tags;`;
  let els = await overpass(q);
  if (!els.length && summary.center) {
    const [la, lo] = summary.center;
    els = await overpass(`[out:json][timeout:60];(way["golf"](around:1200,${la},${lo}););out geom tags;`);
  }
  return parseCourse(els, summary);
}

const ring = (el) => (el.geometry || []).map((g) => [g.lat, g.lon]);

// Pure function: Overpass elements -> course object. Exported for tests.
export function parseCourse(elements, summary) {
  const byTag = (v) => elements.filter((e) => e.tags?.golf === v && e.geometry?.length > 1);
  const greens = byTag('green').map(ring).filter((r) => r.length >= 3);
  const tees = byTag('tee').map(ring).filter((r) => r.length >= 3);
  const hazards = [
    ...byTag('bunker').map((e) => ({ type: 'bunker', poly: ring(e) })),
    ...byTag('water_hazard').map((e) => ({ type: 'water', poly: ring(e) })),
    ...byTag('lateral_water_hazard').map((e) => ({ type: 'water', poly: ring(e) })),
  ].filter((h) => h.poly.length >= 3);

  const warnings = [];
  const seen = new Set();
  const holes = [];
  for (const e of byTag('hole')) {
    const n = parseInt(e.tags.ref, 10);
    if (!Number.isFinite(n)) continue;
    if (seen.has(n)) { warnings.push(`Duplicate hole ${n} in map data (multiple courses at this venue?)`); continue; }
    seen.add(n);
    const line = ring(e);
    const par = parseInt(e.tags.par, 10);
    const si = parseInt(e.tags.handicap, 10);
    const end = line[line.length - 1], start = line[0];

    let green = null, gd = 80;
    for (const g of greens) { const d = distance(end, centroid(g)); if (d < gd) { gd = d; green = g; } }
    let tee = null, td = 50;
    for (const t of tees) { const d = distance(start, centroid(t)); if (d < td) { td = d; tee = t; } }

    const hz = hazards.filter((h) => distToPolyline(centroid(h.poly), line) < 45);
    holes.push({
      n, par: par > 0 ? par : null, si: si > 0 ? si : null,
      yards: e.tags.dist ? Math.round(+e.tags.dist) : null,
      line, green, tee, hazards: hz,
    });
  }
  holes.sort((a, b) => a.n - b.n);

  const quality = {
    holes: holes.length,
    withGreen: holes.filter((h) => h.green).length,
    withPar: holes.filter((h) => h.par).length,
    hazards: holes.reduce((s, h) => s + h.hazards.length, 0),
  };
  return {
    id: `osm-${summary.osmType}-${summary.osmId}`,
    name: summary.name,
    center: summary.center,
    source: 'OpenStreetMap contributors (ODbL)',
    fetched: new Date().toISOString().slice(0, 10),
    holes, quality, warnings,
  };
}
