// What the register keeps on the device: the catalog (so it starts instantly and keeps selling when the
// server is unreachable), held carts, and an outbox of sales made while offline. Sales carry a
// clientUuid, so sending one twice records it once.
import type { PosCatalog } from '#contracts/catalog.ts';
import type { PosSaleInput, SaleDetail } from '#contracts/sales.ts';
import { api, RequestError } from '../lib/api.ts';
import { type Cart, type LocalCatalog, mergeCatalog } from './cart.ts';

const DB = 'supermarket-pos';
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('kv').objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function set(key: string, value: unknown): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Never let a storage problem (private mode, quota) stop a sale. */
const safe = async <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

export const loadCatalog = () => safe(get<LocalCatalog>('catalog'), undefined);

/** Brings the local catalog up to date; a changed default VAT rate forces a full reload. */
export async function syncCatalog(local: LocalCatalog | null): Promise<LocalCatalog> {
  let delta = await api.get<PosCatalog>('/pos/catalog', { since: local?.version ?? 0 });
  if (local && !delta.full && delta.vatRateBp !== local.vatRateBp)
    delta = await api.get<PosCatalog>('/pos/catalog', { since: 0 });
  const next = mergeCatalog(local, delta);
  if (next !== local) await safe(set('catalog', next), undefined);
  return next;
}

export type HeldCart = { id: string; at: string; cart: Cart; label: string };
export const loadHeld = async () => (await safe(get<HeldCart[]>('held'), undefined)) ?? [];
export const saveHeld = (list: HeldCart[]) => safe(set('held', list), undefined);

export type Queued = { body: PosSaleInput; at: string; total: number; error?: string };
export const loadOutbox = async () => (await safe(get<Queued[]>('outbox'), undefined)) ?? [];
const saveOutbox = (list: Queued[]) => safe(set('outbox', list), undefined);

export async function enqueue(q: Queued): Promise<Queued[]> {
  const list = [...(await loadOutbox()).filter((x) => x.body.clientUuid !== q.body.clientUuid), q];
  await saveOutbox(list);
  return list;
}

export async function dropQueued(clientUuid: string): Promise<Queued[]> {
  const list = (await loadOutbox()).filter((x) => x.body.clientUuid !== clientUuid);
  await saveOutbox(list);
  return list;
}

/** Sends queued sales in order; stops at the first network failure, records rule failures. */
export async function flushOutbox(): Promise<{ left: Queued[]; sent: SaleDetail[] }> {
  const list = await loadOutbox();
  const left: Queued[] = [];
  const sent: SaleDetail[] = [];
  let offline = false;
  for (const q of list) {
    if (offline) {
      left.push(q);
      continue;
    }
    try {
      // The sale keeps the time it was rung up, not the time the connection came back.
      sent.push(
        await api.post<SaleDetail>(
          '/pos/sales',
          { ...q.body, soldAt: q.body.soldAt ?? q.at },
          { retry: false },
        ),
      );
    } catch (e) {
      if (e instanceof RequestError && e.status === 0) offline = true;
      left.push(e instanceof RequestError && e.status !== 0 ? { ...q, error: e.message } : q);
    }
  }
  if (list.length) await saveOutbox(left);
  return { left, sent };
}
