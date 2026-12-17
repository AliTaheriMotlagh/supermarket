/**
 * Many clients on one store server: each successful write tells every other open screen that its
 * area changed (`GET /api/events`, server-sent events), so the stock list, a balance or the dashboard
 * on another computer refreshes without a reload. Events carry only the area (the first part of the
 * path, e.g. `sales`), never data, so no permission is needed to receive them.
 *
 * Writes are safe to retry: a client sends an `Idempotency-Key` with each one and resends it after
 * a lost answer; the first answer for a key is kept for an hour and returned again, so a sale or a
 * payment whose answer was lost on the network is never recorded twice.
 */
import { createMiddleware } from 'hono/factory';
import { streamSSE } from 'hono/streaming';
import type { Env } from './http.ts';

export type LiveEvent = { topic: string; by: string | null };

export function createLiveHub() {
  const listeners = new Set<(e: LiveEvent) => void>();
  return {
    publish(e: LiveEvent) {
      for (const l of listeners) l(e);
    },
    subscribe(l: (e: LiveEvent) => void): () => void {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get clients() {
      return listeners.size;
    },
  };
}
export type LiveHub = ReturnType<typeof createLiveHub>;

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Areas whose writes change nothing another screen shows. */
const QUIET = new Set(['auth', 'events']);

/** The client (browser tab) that sent a request, so it is not told about its own write. */
export const clientOf = (header: string | undefined) => (header && header.length <= 64 ? header : null);

/** Tells the other clients about each successful write. */
export const publishWrites = (hub: LiveHub) =>
  createMiddleware<Env>(async (c, next) => {
    await next();
    if (!WRITES.has(c.req.method) || c.res.status >= 400 || c.res.headers.has('idempotent-replay')) return;
    const topic = new URL(c.req.url).pathname.split('/')[2] ?? '';
    if (topic && !QUIET.has(topic)) hub.publish({ topic, by: clientOf(c.req.header('x-client-id')) });
  });

type Stored = { status: number; type: string | null; body: string };
const KEEP_MS = 60 * 60_000;
const MAX_KEYS = 10_000;

/** Answers a repeated write (same user, path and `Idempotency-Key`) with its first answer. */
export function idempotency() {
  const answers = new Map<string, { at: number; done: Promise<Stored | null> }>();
  const prune = (now: number) => {
    for (const [k, v] of answers) {
      if (answers.size <= MAX_KEYS && now - v.at < KEEP_MS) break;
      answers.delete(k);
    }
  };
  return createMiddleware<Env>(async (c, next) => {
    const key = c.req.header('idempotency-key');
    if (!WRITES.has(c.req.method) || !key || key.length > 100) return next();
    const id = `${c.get('actor').userId} ${c.req.method} ${new URL(c.req.url).pathname} ${key}`;
    const earlier = answers.get(id);
    if (earlier) {
      // The same request again, maybe while the first is still running: wait for its answer.
      const stored = await earlier.done;
      if (stored) {
        c.res = new Response(stored.body, {
          status: stored.status,
          headers: { ...(stored.type ? { 'content-type': stored.type } : {}), 'idempotent-replay': 'true' },
        });
        return;
      }
    }
    let settle: (s: Stored | null) => void = () => {};
    const now = Date.now();
    answers.set(id, { at: now, done: new Promise((r) => (settle = r)) });
    prune(now);
    try {
      await next();
    } finally {
      // A server failure is not an answer: the retry runs the write again.
      if (c.res.status >= 500) {
        answers.delete(id);
        settle(null);
      } else {
        const body = await c.res.clone().text();
        settle({ status: c.res.status, type: c.res.headers.get('content-type'), body });
      }
    }
  });
}

/** `GET /events`: a `change` event per write elsewhere, and a ping so proxies keep it open. */
export const eventsRoute = (hub: LiveHub, pingMs = 25_000) =>
  createMiddleware<Env>(async (c) =>
    streamSSE(c, async (stream) => {
      const me = clientOf(c.req.query('client'));
      const off = hub.subscribe((e) => {
        if (e.by === null || e.by !== me)
          void stream.writeSSE({ event: 'change', data: JSON.stringify({ topic: e.topic }) });
      });
      stream.onAbort(off);
      await stream.writeSSE({ event: 'ready', data: '{}' });
      while (!stream.aborted && !stream.closed) {
        await stream.sleep(pingMs);
        if (!stream.aborted) await stream.writeSSE({ event: 'ping', data: '' });
      }
      off();
    }),
  );
