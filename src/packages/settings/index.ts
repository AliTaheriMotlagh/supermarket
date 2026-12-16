/**
 * Store settings (profile, VAT, POS rounding, scale barcodes…). Read on every sale, so they are cached
 * in memory and replaced atomically on update.
 */
import { type Settings, SettingsSchema } from '#contracts/settings.ts';
import type { Db } from '#db/client.ts';
import { settings as settingsTable } from '#db/schema.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';

export function createSettings({ db }: { db: Db }) {
  let cached: Promise<Settings> | null = null;
  const listeners = new Set<(s: Settings) => void>();

  async function load(exec: Db): Promise<Settings> {
    const all = await exec.select().from(settingsTable);
    return SettingsSchema.parse(Object.fromEntries(all.map((r) => [r.key, r.value])));
  }

  return {
    /** Cached. Pass `tx` when calling from inside a transaction (the first load then runs on it). */
    get(exec: Db = db): Promise<Settings> {
      cached ??= load(exec).catch((e) => {
        cached = null;
        throw e;
      });
      return cached;
    },

    /** Validates and stores the complete settings document. */
    async update(actor: Actor, input: unknown): Promise<Settings> {
      const next = SettingsSchema.parse(input);
      await db.transaction(async (tx) => {
        for (const [key, value] of Object.entries(next))
          await tx
            .insert(settingsTable)
            .values({ key, value })
            .onConflictDoUpdate({ target: settingsTable.key, set: { value, updatedAt: new Date() } });
        await audit(tx, actor, 'update', 'settings', null, next);
      });
      cached = Promise.resolve(next);
      for (const fn of listeners) fn(next);
      return next;
    },

    /** Called after every update (e.g. to drop caches derived from settings). */
    onChange(fn: (s: Settings) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type SettingsModule = ReturnType<typeof createSettings>;
