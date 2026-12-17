/**
 * Keeps a connected store and its marketplace in step, in the background: orders are awaited with a
 * long-poll (an order reaches the shop within a second of being placed), and prices, stock and the
 * profile are pushed every half minute. A failure is logged once and retried with growing pauses;
 * the store keeps selling meanwhile. Stores call the marketplace, never the reverse (docs/adr/0012).
 */
import type { OnlineModule } from '#online/index.ts';

export type OnlineSync = { stop(): void };

const WAIT_SECONDS = 20;
const PUSH_EVERY_MS = 30_000;
const IDLE_MS = 15_000;
const MAX_PAUSE_MS = 60_000;

export function startOnlineSync(
  online: OnlineModule,
  log: (message: string, error?: unknown) => void,
): OnlineSync {
  let stopped = false;
  let failing = false;
  let wake: (() => void) | null = null;
  const pause = (ms: number) =>
    new Promise<void>((done) => {
      const t = setTimeout(done, ms);
      t.unref?.();
      wake = () => {
        clearTimeout(t);
        done();
      };
    });
  const failed = (what: string, e: unknown) => {
    if (!failing) log(`marketplace ${what} failed; retrying in the background`, e);
    failing = true;
  };

  void (async () => {
    let failures = 0;
    while (!stopped) {
      try {
        if (!(await online.connected())) {
          await pause(IDLE_MS);
          continue;
        }
        await online.pull(WAIT_SECONDS);
        if (failing) log('marketplace reachable again');
        failing = false;
        failures = 0;
      } catch (e) {
        failed('order feed', e);
        failures++;
        await pause(Math.min(MAX_PAUSE_MS, 1000 * 2 ** Math.min(failures, 6)));
      }
    }
  })();

  const pushTimer = setInterval(() => {
    online
      .connected()
      .then((yes) => (yes ? online.push() : undefined))
      .catch((e) => failed('update', e));
  }, PUSH_EVERY_MS);
  pushTimer.unref?.();

  return {
    stop() {
      stopped = true;
      clearInterval(pushTimer);
      wake?.();
    },
  };
}
