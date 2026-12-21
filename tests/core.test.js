import { describe, it, expect } from 'vitest';
import { distance, greenDistances, hazardRange, centroid } from '../src/geo.js';
import { pickHole } from '../src/nav.js';
import { parseCourse } from '../src/osm.js';
import { playerTotals, fmtVs } from '../src/scoring.js';

// Synthetic test fixture (NOT real course data): square "green" 20 m wide, centre 100 m north of origin.
const O = [-26.0, 28.0];
const mLat = 1 / 111195; // degrees per metre (approx)
const at = (north, east = 0) => [O[0] + north * mLat, O[1] + (east * mLat) / Math.cos((O[0] * Math.PI) / 180)];
const square = (n, e, h) => [at(n - h, e - h), at(n - h, e + h), at(n + h, e + h), at(n + h, e - h)];

describe('geo', () => {
  it('haversine ~ 100 m', () => expect(distance(O, at(100))).toBeCloseTo(100, 0));
  it('green front/centre/back along the line of play', () => {
    const d = greenDistances(O, square(100, 0, 10));
    expect(d.front).toBeCloseTo(90, 0); expect(d.centre).toBeCloseTo(100, 0); expect(d.back).toBeCloseTo(110, 0);
  });
  it('front/back follow the approach angle', () => {
    const d = greenDistances(at(0, -100), square(100, 0, 10));
    expect(d.centre).toBeCloseTo(141.4, 0);
    expect(d.front).toBeLessThan(d.centre); expect(d.back).toBeGreaterThan(d.centre);
  });
  it('centroid is the middle', () => expect(distance(centroid(square(100, 0, 10)), at(100))).toBeLessThan(0.1));
  it('hazard near/far edges, and 0 when inside', () => {
    const r = hazardRange(O, square(150, 0, 5));
    expect(r.near).toBeCloseTo(145, 0); expect(r.far).toBeGreaterThan(150);
    expect(hazardRange(at(150), square(150, 0, 5)).near).toBe(0);
  });
});

describe('hole detection', () => {
  const holes = [
    { n: 1, line: [at(0), at(300)] },
    { n: 2, line: [at(0, 100), at(300, 100)] },
  ];
  it('picks the nearest hole when none is current', () => expect(pickHole(holes, at(100, 5), null).n).toBe(1));
  it('needs 3 consistent fixes to switch', () => {
    let r = pickHole(holes, at(100, 95), 1);
    expect(r.n).toBe(1);
    r = pickHole(holes, at(100, 95), 1, r.state); expect(r.n).toBe(1);
    r = pickHole(holes, at(100, 95), 1, r.state); expect(r.n).toBe(2);
  });
  it('stays put near the boundary (hysteresis)', () => {
    let r = { state: undefined, n: 1 };
    for (let i = 0; i < 6; i++) r = pickHole(holes, at(100, 52), 1, r.state);
    expect(r.n).toBe(1);
  });
  it('reports off course when far away', () => expect(pickHole(holes, at(0, 20000), 1).offCourse).toBe(true));
});

describe('osm parsing', () => {
  const g = (pts) => pts.map(([lat, lon]) => ({ lat, lon }));
  const els = [
    { type: 'way', tags: { golf: 'hole', ref: '1', par: '4', handicap: '7' }, geometry: g([at(0), at(300)]) },
    { type: 'way', tags: { golf: 'hole', ref: '2' }, geometry: g([at(0, 200), at(300, 200)]) },
    { type: 'way', tags: { golf: 'green' }, geometry: g(square(300, 0, 10)) },
    { type: 'way', tags: { golf: 'bunker' }, geometry: g(square(280, 12, 4)) },
    { type: 'way', tags: { golf: 'bunker' }, geometry: g(square(280, 500, 4)) },
  ];
  const c = parseCourse(els, { osmType: 'way', osmId: 1, name: 'Fixture GC', center: O });
  it('maps greens/par/hazards without inventing data', () => {
    expect(c.holes).toHaveLength(2);
    expect(c.holes[0].par).toBe(4); expect(c.holes[0].green).toBeTruthy(); expect(c.holes[0].hazards).toHaveLength(1);
    expect(c.holes[1].par).toBeNull(); expect(c.holes[1].green).toBeNull();
    expect(c.quality.withPar).toBe(1);
  });
});

describe('scoring', () => {
  const round = { holes: [{ n: 1, par: 4 }, { n: 2, par: 3 }, { n: 3, par: null }], scores: { a: { 1: 5, 2: 3 } } };
  it('totals and vs par over played holes', () => {
    const t = playerTotals(round, 'a');
    expect(t).toMatchObject({ gross: 8, played: 2, par: 7, vsPar: 1 });
  });
  it('vs par is unknown if a played hole has no par', () => {
    round.scores.a[3] = 4;
    expect(playerTotals(round, 'a').vsPar).toBeNull();
  });
  it('formats', () => { expect(fmtVs(0)).toBe('E'); expect(fmtVs(2)).toBe('+2'); expect(fmtVs(-1)).toBe('-1'); });
});
