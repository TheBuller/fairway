// Geometry helpers. Points are [lat, lon]. All distances in metres unless noted.
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
export const M_TO_YD = 1.0936133;

export function distance(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Local flat projection around an origin (accurate to well under 1 cm over a golf hole).
function frame(o) {
  const m = (R * Math.PI) / 180, k = Math.cos(rad(o[0]));
  return {
    to: (p) => [(p[1] - o[1]) * m * k, (p[0] - o[0]) * m],
    from: ([x, y]) => [o[0] + y / m, o[1] + x / (m * k)],
  };
}

function areaCentroidXY(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-6) {
    return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function centroid(poly) {
  const f = frame(poly[0]);
  return f.from(areaCentroidXY(poly.map(f.to)));
}

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

// Front / centre / back of a green as seen from the player: the ray from the player through the
// green's centre, entering (front) and leaving (back) the polygon. Falls back to nearest/farthest vertex.
export function greenDistances(player, poly) {
  const f = frame(player);
  const pts = poly.map(f.to);
  const c = areaCentroidXY(pts);
  const len = Math.hypot(c[0], c[1]);
  const vd = pts.map((p) => Math.hypot(p[0], p[1]));
  if (len < 0.5) return { front: 0, centre: len, back: Math.max(...vd) };
  const d = [c[0] / len, c[1] / len];
  const ts = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const e = [b[0] - a[0], b[1] - a[1]];
    const den = cross(d, e);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(a, e) / den, s = cross(a, d) / den;
    if (s >= 0 && s <= 1 && t >= 0) ts.push(t);
  }
  if (ts.length >= 2) return { front: Math.min(...ts), centre: len, back: Math.max(...ts) };
  if (ts.length === 1) return { front: 0, centre: len, back: ts[0] }; // player on/in the green
  return { front: Math.min(...vd), centre: len, back: Math.max(...vd) };
}

function segDist(p, a, b) {
  const e = [b[0] - a[0], b[1] - a[1]], l2 = e[0] ** 2 + e[1] ** 2;
  let t = l2 ? ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * e[0]), p[1] - (a[1] + t * e[1]));
}

export function distToPolyline(p, line) {
  if (!line || !line.length) return Infinity;
  const f = frame(p), pts = line.map(f.to);
  if (pts.length === 1) return Math.hypot(pts[0][0], pts[0][1]);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segDist([0, 0], pts[i], pts[i + 1]));
  return best;
}

function inside(pt, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// Distance to the near edge and far edge of a hazard polygon (near = 0 if the player is inside it).
export function hazardRange(player, poly) {
  const f = frame(player), pts = poly.map(f.to);
  const far = Math.max(...pts.map((p) => Math.hypot(p[0], p[1])));
  if (inside([0, 0], pts)) return { near: 0, far };
  let near = Infinity;
  for (let i = 0; i < pts.length; i++) near = Math.min(near, segDist([0, 0], pts[i], pts[(i + 1) % pts.length]));
  return { near, far };
}

// Is a point ahead of the player when looking toward `target`?
export function isAhead(player, target, point) {
  const f = frame(player), t = f.to(target), p = f.to(point);
  return t[0] * p[0] + t[1] * p[1] > 0;
}
