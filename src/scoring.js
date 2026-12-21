export function playerTotals(round, pid) {
  let gross = 0, par = 0, played = 0, parKnown = true;
  for (const h of round.holes) {
    const s = round.scores[pid]?.[h.n];
    if (s > 0) { gross += s; played++; if (h.par) par += h.par; else parKnown = false; }
  }
  return { gross, played, par: parKnown ? par : null, vsPar: parKnown && played ? gross - par : null };
}

// Out/In style split: first 9 holes of the round and the rest.
export function splits(round, pid) {
  const mk = (hs) => playerTotals({ ...round, holes: hs }, pid);
  const a = round.holes.slice(0, 9), b = round.holes.slice(9);
  return { out: mk(a), in: b.length ? mk(b) : null };
}

export const fmtVs = (n) => (n == null ? '–' : n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);

// Class name for a score relative to par (birdie, bogey ...) used for card styling.
export function scoreClass(strokes, par) {
  if (!strokes || !par) return '';
  const d = strokes - par;
  return d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'dbl';
}
