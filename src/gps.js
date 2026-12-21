// GPS watcher. High-accuracy fixes are only requested while the Play screen is visible AND the page is
// in the foreground, to save battery. Browsers cannot track location with the screen locked.
export function createGps(onFix, onStatus) {
  let id = null, wantOn = false;
  const start = () => {
    if (id != null) return;
    if (!('geolocation' in navigator)) return onStatus({ state: 'unsupported' });
    onStatus({ state: 'searching' });
    id = navigator.geolocation.watchPosition(
      (p) => onFix({ pos: [p.coords.latitude, p.coords.longitude], acc: p.coords.accuracy, t: p.timestamp, heading: p.coords.heading }),
      (e) => onStatus({ state: e.code === 1 ? 'denied' : e.code === 2 ? 'unavailable' : 'timeout' }),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  };
  const stop = () => { if (id != null) navigator.geolocation.clearWatch(id); id = null; };
  document.addEventListener('visibilitychange', () => { if (wantOn) (document.hidden ? stop() : start()); });
  return { enable() { wantOn = true; if (!document.hidden) start(); }, disable() { wantOn = false; stop(); } };
}
