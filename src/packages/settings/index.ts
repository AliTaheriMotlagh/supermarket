/**
 * Store settings (profile, VAT, POS rounding, scale barcodes…). Read on every sale, so they are cached
 * in memory and replaced atomically on update.
 */
import { eq } from 'drizzle-orm';
import {
  MAX_STORE_IMAGE_BYTES,
  type Settings,
  SettingsSchema,
  STORE_IMAGE_TYPES,
  STORE_IMAGES,
  type StoreImageKind,
  type StoreImages,
} from '#contracts/settings.ts';
import type { Db } from '#db/client.ts';
import { settings as settingsTable, storeImages } from '#db/schema.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';

const IMAGE_NAMES: Record<StoreImageKind, string> = { logo: 'لوگو', stamp: 'مهر' };

function imageKind(kind: string): StoreImageKind {
  if (!(STORE_IMAGES as readonly string[]).includes(kind)) throw notFound('تصویر');
  return kind as StoreImageKind;
}

/** What a picture's first bytes say it is, so a renamed file is not stored as an image. */
function sniff(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const riff = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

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

    /** When each picture last changed, for the URLs that show them (a new version skips caches). */
    async images(): Promise<StoreImages> {
      const rows = await db.select({ kind: storeImages.kind, at: storeImages.updatedAt }).from(storeImages);
      const out = Object.fromEntries(STORE_IMAGES.map((k) => [k, null])) as StoreImages;
      for (const r of rows) if (r.kind in out) out[r.kind as StoreImageKind] = r.at.toISOString();
      return out;
    },

    async image(kind: string): Promise<{ mime: string; bytes: Uint8Array; at: Date }> {
      const [row] = await db
        .select()
        .from(storeImages)
        .where(eq(storeImages.kind, imageKind(kind)));
      if (!row) throw notFound('تصویر');
      return { mime: row.mime, bytes: Buffer.from(row.data, 'base64'), at: row.updatedAt };
    },

    /** Stores a PNG, JPEG or WebP picture of at most 300 KB in place of the last one. */
    async setImage(actor: Actor, kind: string, bytes: Uint8Array): Promise<StoreImages> {
      const k = imageKind(kind);
      const mime = sniff(bytes);
      ensure(
        !!mime && (STORE_IMAGE_TYPES as readonly string[]).includes(mime),
        'تصویر باید PNG یا JPEG یا WebP باشد',
      );
      ensure(
        bytes.length <= MAX_STORE_IMAGE_BYTES,
        `${IMAGE_NAMES[k]} حداکثر ۳۰۰ کیلوبایت است؛ تصویر کوچک‌تری بفرستید`,
      );
      const data = Buffer.from(bytes).toString('base64');
      await db.transaction(async (tx) => {
        await tx
          .insert(storeImages)
          .values({ kind: k, mime: mime!, data })
          .onConflictDoUpdate({
            target: storeImages.kind,
            set: { mime: mime!, data, updatedAt: new Date() },
          });
        await audit(tx, actor, 'update', 'store_image', k, { mime, bytes: bytes.length });
      });
      return this.images();
    },

    async removeImage(actor: Actor, kind: string): Promise<StoreImages> {
      const k = imageKind(kind);
      await db.transaction(async (tx) => {
        await tx.delete(storeImages).where(eq(storeImages.kind, k));
        await audit(tx, actor, 'delete', 'store_image', k, null);
      });
      return this.images();
    },

    /** Called after every update (e.g. to drop caches derived from settings). */
    onChange(fn: (s: Settings) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type SettingsModule = ReturnType<typeof createSettings>;
