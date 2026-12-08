// Polling must not overlap slow requests or repaint hidden windows.
export function pollWhileVisible(
  run,
  { interval = 3000, doc = document, timers = globalThis } = {},
) {
  let stopped = false,
    pending = false,
    timer;
  const clear = () => timers.clearTimeout(timer);
  const tick = async () => {
    clear();
    if (stopped || pending || doc.hidden) return;
    pending = true;
    try {
      await run();
    } catch {
    } finally {
      pending = false;
      if (!stopped && !doc.hidden) timer = timers.setTimeout(tick, interval);
    }
  };
  const visibility = () => {
    clear();
    if (!doc.hidden) void tick();
  };
  doc.addEventListener('visibilitychange', visibility);
  void tick();
  return () => {
    stopped = true;
    clear();
    doc.removeEventListener('visibilitychange', visibility);
  };
}
export function keepUnchanged(current, next) {
  return JSON.stringify(current) === JSON.stringify(next) ? current : next;
}
