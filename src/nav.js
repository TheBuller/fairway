// Automatic hole detection with hysteresis so GPS jitter near a neighbouring hole doesn't flip the screen.
import { distToPolyline, distance, centroid } from './geo.js';

export function holeDistance(hole, pos) {
  if (hole.line && hole.line.length > 1) return distToPolyline(pos, hole.line);
  if (hole.green) return distance(pos, centroid(hole.green));
  return Infinity;
}

export const OFF_COURSE_M = 1500;
const SWITCH_MARGIN_M = 25, SWITCH_FIXES = 3;

export function pickHole(holes, pos, currentN, state = { cand: null, count: 0 }) {
  let best = null, bestD = Infinity, curD = Infinity;
  for (const h of holes) {
    const d = holeDistance(h, pos);
    if (d < bestD) { best = h; bestD = d; }
    if (h.n === currentN) curD = d;
  }
  if (!best || bestD > OFF_COURSE_M) return { n: currentN, offCourse: true, state: { cand: null, count: 0 } };
  if (currentN == null || curD === Infinity) return { n: best.n, offCourse: false, state: { cand: null, count: 0 } };
  if (best.n === currentN || bestD > curD - SWITCH_MARGIN_M) return { n: currentN, offCourse: false, state: { cand: null, count: 0 } };
  const count = state.cand === best.n ? state.count + 1 : 1;
  if (count >= SWITCH_FIXES) return { n: best.n, offCourse: false, state: { cand: null, count: 0 } };
  return { n: currentN, offCourse: false, state: { cand: best.n, count } };
}
