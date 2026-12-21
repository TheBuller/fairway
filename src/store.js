// All user data is local to the device (localStorage). Swap this module for a backend later.
const get = (k, d) => { try { return JSON.parse(localStorage.getItem('fw:' + k)) ?? d; } catch { return d; } };
const set = (k, v) => localStorage.setItem('fw:' + k, JSON.stringify(v));

export const store = {
  courses: () => get('courses', {}),
  saveCourse(c) { const all = get('courses', {}); all[c.id] = c; set('courses', all); },
  deleteCourse(id) { const all = get('courses', {}); delete all[id]; set('courses', all); },
  rounds: () => get('rounds', []),
  saveRound(r) {
    const all = get('rounds', []);
    const i = all.findIndex((x) => x.id === r.id);
    if (i >= 0) all[i] = r; else all.unshift(r);
    set('rounds', all);
  },
  deleteRound(id) { set('rounds', get('rounds', []).filter((r) => r.id !== id)); },
  activeRoundId: () => get('active', null),
  setActiveRoundId: (id) => set('active', id),
  units: () => get('units', 'yd'),
  setUnits: (u) => set('units', u),
};
