/**
 * Ready-state coordinator shared by the Preloader and mount-time entrances
 * (Hero, Navbar). The Preloader calls `markAppReady()` at wipe start (or
 * immediately under prefers-reduced-motion / client-side return visits).
 */
type ReadyCallback = () => void;

const listeners = new Set<ReadyCallback>();
let ready = false;

export function isAppReady(): boolean {
  return ready;
}

export function markAppReady(): void {
  if (ready) return;
  ready = true;
  listeners.forEach((cb) => cb());
  listeners.clear();
}

/** Returns an unsubscribe function. Fires immediately if already ready. */
export function onAppReady(cb: ReadyCallback): () => void {
  if (ready) {
    cb();
    return () => {};
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Test-only helper to reset the ready-state coordinator. */
export function __resetAppReadyForTests(): void {
  ready = false;
  listeners.clear();
}
