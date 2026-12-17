// Live updates from the store server (src/server/live.ts): when another screen records something,
// the queries on this one are fetched again, a burst of writes refreshing once. The register also
// hears which area changed (`LIVE_CHANGE` with the topic) to pull new prices at once.
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { CLIENT_ID } from './api.ts';
import { connection } from './connection.ts';

/** A window event per change elsewhere; `detail` is the area, e.g. `products`. */
export const LIVE_CHANGE = 'live-change';
const SETTLE_MS = 400;
const RECONNECT_MS = 5000;
/** The server pings every 25 seconds; a stream silent for longer than this is dead. */
export const SILENT_MS = 40_000;

/** Opens the event stream; returns the close. Exported for tests (pass a stand-in EventSource). */
export function connectLive(
  qc: Pick<QueryClient, 'invalidateQueries'>,
  Source: typeof EventSource | undefined = globalThis.EventSource,
): () => void {
  if (!Source) return () => {};
  let source: EventSource | null = null;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let heard = Date.now();
  const open = () => {
    heard = Date.now();
    source = new Source(`/api/events?client=${encodeURIComponent(CLIENT_ID)}`);
    source.addEventListener('ready', () => {
      heard = Date.now();
      connection.online(true);
    });
    source.addEventListener('ping', () => {
      heard = Date.now();
    });
    source.addEventListener('change', (e) => {
      heard = Date.now();
      const topic = (JSON.parse((e as MessageEvent<string>).data) as { topic: string }).topic;
      window.dispatchEvent(new CustomEvent(LIVE_CHANGE, { detail: topic }));
      clearTimeout(settle);
      settle = setTimeout(() => void qc.invalidateQueries({ refetchType: 'active' }), SETTLE_MS);
    });
    source.onerror = () => {
      connection.online(false);
      // The browser reconnects by itself unless the server refused (signed out, restarted
      // without the route): then try again later.
      if (source?.readyState === 2 && !closed) {
        source.close();
        again = setTimeout(open, RECONNECT_MS);
      }
    };
  };
  const reopen = () => {
    clearTimeout(again);
    source?.close();
    open();
  };
  // A pulled cable or a sleeping server leaves the stream open but silent: watch for that, and for
  // the browser's own word that the network is gone or back.
  const watch = setInterval(() => {
    if (Date.now() - heard < SILENT_MS) return;
    connection.online(false);
    reopen();
  }, SILENT_MS / 4);
  const offline = () => connection.online(false);
  window.addEventListener('offline', offline);
  window.addEventListener('online', reopen);
  open();
  return () => {
    closed = true;
    clearTimeout(settle);
    clearTimeout(again);
    clearInterval(watch);
    window.removeEventListener('offline', offline);
    window.removeEventListener('online', reopen);
    source?.close();
  };
}

/** Keeps this screen live while it is mounted. */
export function useLiveUpdates() {
  const qc = useQueryClient();
  useEffect(() => connectLive(qc), [qc]);
}
