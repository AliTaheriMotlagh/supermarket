// Screens fetched ahead, while the computer has nothing else to do.

type Idle = (run: () => void) => unknown;

/**
 * Loads each screen's code in turn, one per idle moment, so it is never in the way of what the user
 * is doing; a screen that fails to load is simply loaded when opened. Returns the stop (on leaving).
 */
export function prefetchScreens(
  loaders: (() => Promise<unknown>)[],
  idle: Idle = globalThis.requestIdleCallback ?? ((run) => setTimeout(run, 1500)),
): () => void {
  let i = 0;
  let stopped = false;
  const next = () => {
    if (stopped) return;
    const load = loaders[i++];
    if (!load) return;
    load().catch(() => {});
    idle(next);
  };
  idle(next);
  return () => {
    stopped = true;
  };
}
