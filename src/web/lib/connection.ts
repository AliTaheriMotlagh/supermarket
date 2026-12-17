// The state of the link to the store server, for the indicator in the top bar: whether the server
// answers, and how many writes wait to be resent after a lost connection («در صف ارسال»).
import { useSyncExternalStore } from 'react';

export type Connection = { online: boolean; pending: number };

let state: Connection = { online: true, pending: 0 };
const listeners = new Set<() => void>();

function set(next: Partial<Connection>) {
  const merged = { ...state, ...next };
  if (merged.online === state.online && merged.pending === state.pending) return;
  state = merged;
  for (const l of listeners) l();
}

export const connection = {
  get: () => state,
  online: (online: boolean) => set({ online }),
  /** A write starts (+1) or stops (−1) waiting to be resent. */
  waiting: (by: 1 | -1) => set({ pending: Math.max(0, state.pending + by) }),
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useConnection = () => useSyncExternalStore(connection.subscribe, connection.get, connection.get);
