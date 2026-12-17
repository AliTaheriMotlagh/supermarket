/**
 * فروشگاه اینترنتی: this store on a marketplace (docs/adr/0012). The store connects with the
 * operator's one-time code, publishes the products it chooses (price and stock kept current by
 * `push`), waits for orders (`pull`, a long-poll), and answers them; a delivered order becomes a
 * retail invoice and its payment, in one transaction. Receipts can also be handed to buyers as a
 * link on the marketplace (`shareReceipt`).
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule } from '#accounting/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  type MarketConnection,
  type MarketCoupon,
  type MarketListing,
  type MarketOrder,
  type MarketOrderFeed,
  type MarketProfile,
  MarketReceipt,
} from '#contracts/market.ts';
import {
  isActiveOrder,
  OnlineConfig,
  OnlineConnectInput,
  OnlineDecisionInput,
  type OnlineOrder,
  OnlineOrderQuery,
  type OnlineProduct,
  OnlineProductInput,
  OnlineProductQuery,
  OnlinePublishInput,
  type OnlineStatus,
  type SharedReceipt,
  ShareReceiptInput,
} from '#contracts/online.ts';
import { PAYMENT_METHODS } from '#contracts/sales.ts';
import { type Db, rows } from '#db/client.ts';
import {
  onlineOrders,
  onlineProducts,
  onlineShop,
  sales as saleTable,
  sharedReceipts,
  taxInvoices,
} from '#db/schema.ts';
import { todayIso } from '#iran/jalali.ts';
import { normalizeMobile } from '#iran/validators.ts';
import type { PartiesModule } from '#parties/index.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';
import type { SalesModule } from '#sales/index.ts';
import type { SettingsModule } from '#settings/index.ts';
import type { TreasuryModule } from '#treasury/index.ts';
import { type MarketFetch, marketClient } from './lib/client.ts';

export type { MarketFetch } from './lib/client.ts';

type Deps = {
  db: Db;
  settings: SettingsModule;
  accounting: AccountingModule;
  parties: PartiesModule;
  sales: SalesModule;
  treasury: TreasuryModule;
  /** How the store reaches the marketplace (tests pass the marketplace app itself). */
  fetch?: MarketFetch;
};

const hash = (value: unknown) =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex')
    .slice(0, 32);
const BATCH = 200;

/**
 * Told when orders arrive or change, so open screens refresh and the shop hears a new order, or a
 * customer cancelling one (a paid one must be refunded).
 */
export type OnlineEvent = { kind: 'new-order' | 'cancelled' | 'changed'; count: number };

type Shop = typeof onlineShop.$inferSelect;

export function createOnline({ db, settings, accounting, parties, sales, treasury, fetch: send }: Deps) {
  const fetcher: MarketFetch = send ?? ((url, init) => fetch(url, init));

  async function shop(exec: Db = db): Promise<Shop> {
    const [s] = await exec.select().from(onlineShop).where(eq(onlineShop.id, 1));
    if (s) return { ...s, config: OnlineConfig.parse(s.config) };
    const [created] = await exec
      .insert(onlineShop)
      .values({ id: 1, config: OnlineConfig.parse({}) })
      .onConflictDoNothing()
      .returning();
    return created ?? shop(exec);
  }

  const clientOf = (s: Shop) => {
    ensure(s.marketUrl && s.storeKey, 'فروشگاه به بازار وصل نیست');
    return marketClient({ url: s.marketUrl, key: s.storeKey, fetch: fetcher });
  };

  /** What still keeps the shop from taking orders. */
  async function missing(s: Shop): Promise<string[]> {
    const c = s.config;
    const out: string[] = [];
    const store = (await settings.get()).store;
    if (!c.city) out.push('شهر فروشگاه را بنویسید');
    if (!c.areas.length) out.push('حداقل یک محله ارسال با هزینه‌اش تعیین کنید');
    if (!c.payOnline && !c.payOnDelivery) out.push('حداقل یک روش پرداخت را روشن کنید');
    if (store.name === 'فروشگاه من') out.push('نام فروشگاه را در تنظیمات بنویسید');
    const [{ n }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(onlineProducts)
      .where(eq(onlineProducts.published, true))) as [{ n: number }];
    if (!n) out.push('کالاهایی را که آنلاین می‌فروشید انتخاب کنید');
    return out;
  }

  // ─── What the marketplace is told ────────────────────────────────────────────────────────────
  async function warehouseOf(s: Shop, exec: Db = db): Promise<number> {
    if (s.config.warehouseId) return s.config.warehouseId;
    const [w] = await rows<{ id: number }>(exec, sql`select id from warehouses order by id limit 1`);
    ensure(w, 'انباری برای فروش اینترنتی تعریف نشده است');
    return w.id;
  }

  async function profileOf(s: Shop): Promise<MarketProfile> {
    const all = await settings.get();
    const c = s.config;
    const gw = all.gateway;
    const gateway =
      gw.provider === 'zarinpal' && gw.merchantId
        ? { provider: 'zarinpal' as const, merchantId: gw.merchantId, sandbox: gw.sandbox }
        : gw.provider === 'simulator'
          ? { provider: 'simulator' as const, merchantId: '', sandbox: true }
          : null;
    return {
      name: all.store.name,
      tagline: c.tagline,
      about: c.about,
      phone: c.phone || all.store.phone,
      city: c.city || '—',
      address: c.address || all.store.address,
      open: c.open,
      hours: c.hours,
      areas: c.areas,
      minOrder: c.minOrder,
      freeDeliveryFrom: c.freeDeliveryFrom,
      payOnline: c.payOnline && gateway !== null,
      payOnDelivery: c.payOnDelivery || !(c.payOnline && gateway),
      gateway,
      logo: null,
      cover: null,
    };
  }

  async function listingsOf(s: Shop): Promise<Map<string, { listing: MarketListing; productId: number }>> {
    const warehouseId = await warehouseOf(s);
    const reserve = s.config.reserve * 1000;
    const found = await rows<{
      id: number;
      name: string;
      category: string | null;
      brand: string | null;
      description: string | null;
      unit: string;
      weighable: boolean;
      price: number;
      consumer: number;
      stock: number | null;
      barcode: string | null;
      photoHash: string | null;
    }>(
      db,
      sql`select p.id, p.name, c.name as category, b.name as brand, o.description, u.name as unit,
            p.is_weighable as weighable, p.sale_price as price, p.consumer_price as consumer,
            l.qty as stock, o.photo_hash as "photoHash",
            (select bc.code from barcodes bc where bc.product_id = p.id order by bc.code limit 1) as barcode
          from online_products o
          join products p on p.id = o.product_id
          join units u on u.id = p.unit_id
          left join categories c on c.id = p.category_id
          left join brands b on b.id = p.brand_id
          left join stock_levels l on l.product_id = p.id and l.warehouse_id = ${warehouseId}
          where o.published and p.is_active and p.sale_price > 0`,
    );
    // What open orders will take is not for sale again.
    const held = new Map<string, number>();
    const open = await db
      .select({ order: onlineOrders.order })
      .from(onlineOrders)
      .where(inArray(onlineOrders.status, ['new', 'accepted', 'sending']));
    for (const { order } of open)
      for (const i of order.items) held.set(i.ref, (held.get(i.ref) ?? 0) + i.qty);
    const out = new Map<string, { listing: MarketListing; productId: number }>();
    for (const p of found)
      out.set(String(p.id), {
        productId: p.id,
        listing: {
          ref: String(p.id),
          name: p.name,
          category: p.category,
          brand: p.brand,
          description: p.description,
          unit: p.unit,
          step: p.weighable ? 500 : 1000,
          price: p.price,
          listPrice: p.consumer > p.price ? p.consumer : null,
          stock: Math.max(0, (p.stock ?? 0) - reserve - (held.get(String(p.id)) ?? 0)),
          barcode: p.barcode,
          photo: p.photoHash,
        },
      });
    return out;
  }

  /** Sends a picture once: the marketplace keeps pictures by their content. */
  async function sendPhoto(client: ReturnType<typeof clientOf>, bytes: Uint8Array): Promise<string> {
    const r = await client.call<{ hash: string }>('PUT', '/photos', undefined, { raw: bytes });
    return r.data.hash;
  }

  // ─── Orders ──────────────────────────────────────────────────────────────────────────────────
  const orderOf = (r: typeof onlineOrders.$inferSelect & { saleNumber?: number | null }): OnlineOrder => ({
    ...r.order,
    status: r.status as MarketOrder['status'],
    receivedAt: r.receivedAt.toISOString(),
    saleId: r.saleId,
    saleNumber: r.saleNumber ?? null,
  });

  /** Stores the marketplace's copy of an order; returns the status it had here before (null: new). */
  async function keep(exec: Db, o: MarketOrder): Promise<string | null> {
    const [existing] = await exec
      .select({ status: onlineOrders.status })
      .from(onlineOrders)
      .where(eq(onlineOrders.id, o.id));
    await exec
      .insert(onlineOrders)
      .values({
        id: o.id,
        number: o.number,
        status: o.status,
        order: o,
        placedAt: new Date(o.placedAt),
      })
      .onConflictDoUpdate({
        target: onlineOrders.id,
        set: { status: o.status, order: o, updatedAt: new Date() },
      });
    return existing?.status ?? null;
  }

  /** The customer account delivered orders are invoiced to, made on first need. */
  async function partyOf(exec: Db, actor: Actor, s: Shop): Promise<number> {
    if (s.partyId) return s.partyId;
    const { id } = await parties.createIn(exec, actor, {
      kind: 'person',
      name: 'مشتریان فروشگاه اینترنتی',
      isCustomer: true,
      isSupplier: false,
      isVisitor: false,
      creditLimit: null,
      commissionBp: 0,
      isActive: true,
    });
    await exec.update(onlineShop).set({ partyId: id }).where(eq(onlineShop.id, 1));
    return id;
  }

  let pushing: Promise<void> | null = null;
  const listeners = new Set<(e: OnlineEvent) => void>();
  const emit = (e: OnlineEvent) => {
    for (const l of listeners) l(e);
  };

  const module = {
    /** Calls `listener` on each change pulled from the marketplace; returns the unsubscribe. */
    subscribe(listener: (e: OnlineEvent) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async connected(): Promise<boolean> {
      return Boolean((await shop()).storeKey);
    },

    // ═══ Setup ═════════════════════════════════════════════════════════════════════════════════
    async status(): Promise<OnlineStatus> {
      const s = await shop();
      const [counts] = await rows<{ published: number; waiting: number }>(
        db,
        sql`select (select count(*)::int from online_products where published) as published,
                   (select count(*)::int from online_orders where status = 'new') as waiting`,
      );
      return {
        connected: Boolean(s.storeKey),
        marketUrl: s.marketUrl,
        storeUrl: s.storeUrl,
        lastSyncAt: s.lastSyncAt?.toISOString() ?? null,
        lastError: s.lastError,
        published: counts?.published ?? 0,
        waiting: counts?.waiting ?? 0,
        missing: await missing(s),
        config: s.config,
        hasCover: Boolean(s.cover),
      };
    },

    async connect(actor: Actor, input: z.input<typeof OnlineConnectInput>): Promise<OnlineStatus> {
      const { url, code } = OnlineConnectInput.parse(input);
      const marketUrl = url.replace(/\/+$/, '');
      const client = marketClient({ url: marketUrl, fetch: fetcher });
      const { data } = await client.call<MarketConnection>('POST', '/connect', { code });
      await shop();
      await db.transaction(async (tx) => {
        await tx
          .update(onlineShop)
          .set({
            marketUrl,
            storeKey: data.key,
            storeUrl: data.url,
            cursor: 0,
            profileHash: null,
            couponsHash: null,
            connectedAt: new Date(),
            lastError: null,
            updatedAt: new Date(),
          })
          .where(eq(onlineShop.id, 1));
        // A new marketplace holds nothing of ours yet.
        await tx.update(onlineProducts).set({ sentHash: null, photoSent: false });
        await audit(tx, actor, 'connect', 'online', 1, { market: marketUrl, slug: data.slug });
      });
      return module.status();
    },

    async disconnect(actor: Actor): Promise<void> {
      await db.transaction(async (tx) => {
        await tx
          .update(onlineShop)
          .set({ storeKey: null, storeUrl: null, updatedAt: new Date() })
          .where(eq(onlineShop.id, 1));
        await audit(tx, actor, 'disconnect', 'online', 1, {});
      });
    },

    async saveConfig(actor: Actor, input: z.input<typeof OnlineConfig>): Promise<OnlineStatus> {
      const c = OnlineConfig.parse(input);
      const names = c.areas.map((a) => a.name);
      ensure(new Set(names).size === names.length, 'نام هر محله یک بار بیاید');
      const codes = c.coupons.map((x) => x.code);
      ensure(new Set(codes).size === codes.length, 'هر کد تخفیف یک بار بیاید');
      ensure(c.payOnline || c.payOnDelivery, 'حداقل یک روش پرداخت را روشن کنید');
      if (c.payOnline) {
        const gw = (await settings.get()).gateway;
        ensure(
          gw.provider !== 'none' && (gw.provider !== 'zarinpal' || gw.merchantId),
          'برای پرداخت اینترنتی، درگاه را در تنظیمات «پرداخت با QR» راه‌اندازی کنید',
        );
        ensure(gw.bankAccountId, 'حساب بانکی درگاه را در تنظیمات «پرداخت با QR» انتخاب کنید');
      }
      await shop();
      await db.transaction(async (tx) => {
        await tx.update(onlineShop).set({ config: c, updatedAt: new Date() }).where(eq(onlineShop.id, 1));
        await audit(tx, actor, 'update', 'online', 1, { open: c.open, areas: c.areas.length });
      });
      void module.push().catch(() => undefined);
      return module.status();
    },

    async setCover(actor: Actor, bytes: Uint8Array | null): Promise<void> {
      let mime: string | null = null;
      if (bytes) {
        mime = sniff(bytes);
        ensure(mime, 'فقط تصویر PNG، JPEG یا WebP پذیرفته می‌شود');
        ensure(bytes.byteLength <= 400 * 1024, 'حجم تصویر بیش از ۴۰۰ کیلوبایت است');
      }
      await shop();
      await db.transaction(async (tx) => {
        await tx
          .update(onlineShop)
          .set({
            cover: bytes ? Buffer.from(bytes).toString('base64') : null,
            coverMime: mime,
            profileHash: null,
            updatedAt: new Date(),
          })
          .where(eq(onlineShop.id, 1));
        await audit(tx, actor, bytes ? 'upload' : 'delete', 'online-cover', 1, {});
      });
    },

    async cover(): Promise<{ mime: string; bytes: Uint8Array } | null> {
      const s = await shop();
      return s.cover && s.coverMime ? { mime: s.coverMime, bytes: Buffer.from(s.cover, 'base64') } : null;
    },

    // ═══ Products ══════════════════════════════════════════════════════════════════════════════
    async products(query: z.input<typeof OnlineProductQuery> = {}): Promise<Page<OnlineProduct>> {
      const q = OnlineProductQuery.parse(query);
      const s = await shop();
      const warehouseId = await warehouseOf(s);
      const words = (q.q ?? '').trim().split(/\s+/).filter(Boolean);
      const where = sql.join(
        [
          sql`p.is_active`,
          q.categoryId ? sql`p.category_id = ${q.categoryId}` : sql`true`,
          q.only === 'published' ? sql`coalesce(o.published, false)` : sql`true`,
          q.only === 'unpublished' ? sql`not coalesce(o.published, false)` : sql`true`,
          q.only === 'out' ? sql`coalesce(l.qty, 0) <= 0` : sql`true`,
          ...words.map(
            (w) =>
              sql`(p.search_key like ${`%${w.replace(/[\\%_]/g, '\\$&')}%`} or p.code = ${w} or exists (select 1 from barcodes bc where bc.product_id = p.id and bc.code = ${w}))`,
          ),
        ],
        sql` and `,
      );
      const [{ total }] = (await rows<{ total: number }>(
        db,
        sql`select count(*)::int as total from products p
            left join online_products o on o.product_id = p.id
            left join stock_levels l on l.product_id = p.id and l.warehouse_id = ${warehouseId}
            where ${where}`,
      )) as [{ total: number }];
      const list = await rows<OnlineProduct>(
        db,
        sql`select p.id, p.code, p.name, c.name as category, u.name as unit, p.sale_price as price,
              coalesce(l.qty, 0) as stock, coalesce(o.published, false) as published, o.description,
              (o.photo is not null) as "hasPhoto",
              (coalesce(o.published, false) = (o.sent_hash is not null)) as synced
            from products p
            join units u on u.id = p.unit_id
            left join categories c on c.id = p.category_id
            left join online_products o on o.product_id = p.id
            left join stock_levels l on l.product_id = p.id and l.warehouse_id = ${warehouseId}
            where ${where}
            order by coalesce(o.published, false) desc, p.name
            limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total, page: q.page, pageSize: q.pageSize };
    },

    async publish(actor: Actor, input: z.input<typeof OnlinePublishInput>): Promise<{ changed: number }> {
      const p = OnlinePublishInput.parse(input);
      const changed = await db.transaction(async (tx) => {
        const ids = new Set(p.productIds);
        if (p.categoryIds.length) {
          const inCats = await rows<{ id: number }>(
            tx,
            sql`select id from products where is_active and category_id in ${sql`(${sql.join(
              p.categoryIds.map((c) => sql`${c}`),
              sql`, `,
            )})`}`,
          );
          for (const r of inCats) ids.add(r.id);
        }
        for (const productId of ids)
          await tx
            .insert(onlineProducts)
            .values({ productId, published: p.published })
            .onConflictDoUpdate({
              target: onlineProducts.productId,
              set: { published: p.published, updatedAt: new Date() },
            });
        await audit(tx, actor, p.published ? 'publish' : 'unpublish', 'online-products', null, {
          count: ids.size,
        });
        return ids.size;
      });
      void module.push().catch(() => undefined);
      return { changed };
    },

    async setProduct(actor: Actor, productId: number, input: z.input<typeof OnlineProductInput>) {
      const p = OnlineProductInput.parse(input);
      await db.transaction(async (tx) => {
        await tx
          .insert(onlineProducts)
          .values({ productId, description: p.description })
          .onConflictDoUpdate({
            target: onlineProducts.productId,
            set: { description: p.description, updatedAt: new Date() },
          });
        await audit(tx, actor, 'update', 'online-product', productId, {});
      });
      void module.push().catch(() => undefined);
    },

    async setPhoto(actor: Actor, productId: number, bytes: Uint8Array | null) {
      let mime: string | null = null;
      if (bytes) {
        mime = sniff(bytes);
        ensure(mime, 'فقط تصویر PNG، JPEG یا WebP پذیرفته می‌شود');
        ensure(bytes.byteLength <= 400 * 1024, 'حجم تصویر بیش از ۴۰۰ کیلوبایت است');
      }
      const values = {
        photo: bytes ? Buffer.from(bytes).toString('base64') : null,
        photoMime: mime,
        photoHash: bytes ? hash(Buffer.from(bytes).toString('base64')) : null,
        photoSent: false,
        updatedAt: new Date(),
      };
      await db.transaction(async (tx) => {
        await tx
          .insert(onlineProducts)
          .values({ productId, ...values })
          .onConflictDoUpdate({ target: onlineProducts.productId, set: values });
        await audit(tx, actor, bytes ? 'upload' : 'delete', 'online-photo', productId, {});
      });
      void module.push().catch(() => undefined);
    },

    async photo(productId: number): Promise<{ mime: string; bytes: Uint8Array } | null> {
      const [p] = await db
        .select({ photo: onlineProducts.photo, mime: onlineProducts.photoMime })
        .from(onlineProducts)
        .where(eq(onlineProducts.productId, productId));
      return p?.photo && p.mime ? { mime: p.mime, bytes: Buffer.from(p.photo, 'base64') } : null;
    },

    // ═══ Keeping the marketplace current ═══════════════════════════════════════════════════════
    /**
     * Sends what changed: the profile, the discount codes, then the listings (new, changed and
     * withdrawn) in batches. One push at a time; a call during a push waits for it.
     */
    async push(): Promise<void> {
      if (pushing) return pushing;
      pushing = (async () => {
        const s = await shop();
        if (!s.storeKey) return;
        const client = clientOf(s);
        try {
          // The profile, with its pictures sent first.
          const profile = await profileOf(s);
          const images = await settings.images();
          const wanted = hash({ profile, logo: images.logo, cover: s.cover ? hash(s.cover) : null });
          if (wanted !== s.profileHash) {
            const logo = images.logo ? await settings.image('logo').catch(() => null) : null;
            if (logo) profile.logo = await sendPhoto(client, logo.bytes);
            if (s.cover) profile.cover = await sendPhoto(client, Buffer.from(s.cover, 'base64'));
            await client.call('PUT', '/profile', profile);
            await db.update(onlineShop).set({ profileHash: wanted }).where(eq(onlineShop.id, 1));
          }
          const coupons: MarketCoupon[] = s.config.coupons;
          const couponsHash = hash(coupons);
          if (couponsHash !== s.couponsHash) {
            await client.call('PUT', '/coupons', { coupons });
            await db.update(onlineShop).set({ couponsHash }).where(eq(onlineShop.id, 1));
          }
          // Listings: compare what we would show with what the marketplace was last sent.
          const current = await listingsOf(s);
          const sent = await db
            .select({
              productId: onlineProducts.productId,
              sentHash: onlineProducts.sentHash,
              photoSent: onlineProducts.photoSent,
            })
            .from(onlineProducts)
            .where(isNotNull(onlineProducts.sentHash));
          const sentBy = new Map(sent.map((x) => [String(x.productId), x]));
          const changed = [...current.values()].filter(
            (c) => sentBy.get(c.listing.ref)?.sentHash !== hash(c.listing),
          );
          const withdrawn = sent
            .filter((x) => !current.has(String(x.productId)))
            .map((x) => String(x.productId));
          for (const c of changed.filter((x) => x.listing.photo)) {
            const [row] = await db
              .select({ photo: onlineProducts.photo, photoSent: onlineProducts.photoSent })
              .from(onlineProducts)
              .where(eq(onlineProducts.productId, c.productId));
            if (row?.photo && !row.photoSent) {
              c.listing.photo = await sendPhoto(client, Buffer.from(row.photo, 'base64'));
              await db
                .update(onlineProducts)
                .set({ photoSent: true, photoHash: c.listing.photo })
                .where(eq(onlineProducts.productId, c.productId));
            }
          }
          for (let i = 0; i < changed.length; i += BATCH) {
            const batch = changed.slice(i, i + BATCH);
            await client.call('POST', '/listings', { upsert: batch.map((c) => c.listing), remove: [] });
            for (const c of batch)
              await db
                .update(onlineProducts)
                .set({ sentHash: hash(c.listing) })
                .where(eq(onlineProducts.productId, c.productId));
          }
          for (let i = 0; i < withdrawn.length; i += BATCH) {
            const batch = withdrawn.slice(i, i + BATCH);
            await client.call('POST', '/listings', { upsert: [], remove: batch });
            await db
              .update(onlineProducts)
              .set({ sentHash: null })
              .where(inArray(onlineProducts.productId, batch.map(Number)));
          }
          await db
            .update(onlineShop)
            .set({ lastSyncAt: new Date(), lastError: null })
            .where(eq(onlineShop.id, 1));
        } catch (e) {
          await db
            .update(onlineShop)
            .set({ lastError: e instanceof Error ? e.message : String(e) })
            .where(eq(onlineShop.id, 1));
          throw e;
        }
      })().finally(() => {
        pushing = null;
      });
      return pushing;
    },

    /** Fetches orders changed since the last call, waiting up to `waitSeconds` for one; returns new ones. */
    async pull(waitSeconds = 0): Promise<OnlineOrder[]> {
      const s = await shop();
      if (!s.storeKey) return [];
      const client = clientOf(s);
      try {
        const { data } = await client.call<MarketOrderFeed>(
          'GET',
          `/orders?cursor=${s.cursor}&wait=${waitSeconds}`,
          undefined,
          { timeoutMs: (waitSeconds + 15) * 1000 },
        );
        const fresh: OnlineOrder[] = [];
        let cancelled = 0;
        await db.transaction(async (tx) => {
          for (const o of data.orders) {
            const before = await keep(tx, o);
            if (before === null && o.status === 'new')
              fresh.push({ ...o, receivedAt: new Date().toISOString(), saleId: null, saleNumber: null });
            else if (
              o.status === 'cancelled' &&
              before !== null &&
              isActiveOrder(before as MarketOrder['status'])
            )
              cancelled++;
          }
          await tx
            .update(onlineShop)
            .set({ cursor: data.cursor, lastSyncAt: new Date(), lastError: null })
            .where(eq(onlineShop.id, 1));
        });
        if (fresh.length) emit({ kind: 'new-order', count: fresh.length });
        if (cancelled) emit({ kind: 'cancelled', count: cancelled });
        if (!fresh.length && !cancelled && data.orders.length)
          emit({ kind: 'changed', count: data.orders.length });
        return fresh;
      } catch (e) {
        await db
          .update(onlineShop)
          .set({ lastError: e instanceof Error ? e.message : String(e) })
          .where(eq(onlineShop.id, 1));
        throw e;
      }
    },

    // ═══ Answering orders ══════════════════════════════════════════════════════════════════════
    async orders(query: z.input<typeof OnlineOrderQuery> = {}): Promise<Page<OnlineOrder>> {
      const q = OnlineOrderQuery.parse(query);
      const pageSize = 50;
      const where =
        q.status === 'active'
          ? inArray(onlineOrders.status, ['new', 'accepted', 'sending'])
          : q.status === 'done'
            ? inArray(onlineOrders.status, ['delivered', 'rejected', 'cancelled'])
            : undefined;
      const list = await db
        .select({ o: onlineOrders, saleNumber: saleTable.number })
        .from(onlineOrders)
        .leftJoin(saleTable, eq(saleTable.id, onlineOrders.saleId))
        .where(where)
        .orderBy(q.status === 'active' ? asc(onlineOrders.placedAt) : desc(onlineOrders.placedAt))
        .limit(pageSize)
        .offset((q.page - 1) * pageSize);
      const [{ n }] = (await db
        .select({ n: sql<number>`count(*)::int` })
        .from(onlineOrders)
        .where(where)) as [{ n: number }];
      return {
        rows: list.map((r) => orderOf({ ...r.o, saleNumber: r.saleNumber })),
        total: n,
        page: q.page,
        pageSize,
      };
    },

    async order(id: string): Promise<OnlineOrder> {
      const [r] = await db
        .select({ o: onlineOrders, saleNumber: saleTable.number })
        .from(onlineOrders)
        .leftJoin(saleTable, eq(saleTable.id, onlineOrders.saleId))
        .where(eq(onlineOrders.id, id));
      if (!r) throw notFound('سفارش');
      return orderOf({ ...r.o, saleNumber: r.saleNumber });
    },

    /** Accept, reject, send or deliver: the marketplace first (the customer sees it), then here. */
    async decide(actor: Actor, id: string, input: z.input<typeof OnlineDecisionInput>): Promise<OnlineOrder> {
      const u = OnlineDecisionInput.parse(input);
      const local = await module.order(id);
      ensure(isActiveOrder(local.status), 'این سفارش بسته شده است');
      const s = await shop();
      const { data } = await clientOf(s).call<MarketOrder>('POST', `/orders/${encodeURIComponent(id)}`, u);
      await db.transaction(async (tx) => {
        await keep(tx, data);
        await audit(tx, actor, u.status, 'online-order', null, { id, number: data.number, reason: u.reason });
      });
      if (data.status === 'delivered') await module.invoice(actor, id);
      void module.push().catch(() => undefined);
      return module.order(id);
    },

    /**
     * Records a delivered order in the books: a retail invoice to «مشتریان فروشگاه اینترنتی» from
     * the online warehouse, its payment (the gateway's bank account, or the cash box for money
     * paid at the door) and the delivery fee as other income. Once per order.
     */
    async invoice(actor: Actor, id: string): Promise<number> {
      const otherIncome = await accounting.accountId('otherIncome');
      const all = await settings.get();
      return db.transaction(async (tx) => {
        const [row] = await tx.select().from(onlineOrders).where(eq(onlineOrders.id, id)).for('update');
        if (!row) throw notFound('سفارش');
        if (row.saleId) return row.saleId;
        ensure(row.status === 'delivered', 'فقط سفارش تحویل‌شده فاکتور می‌شود');
        const o = row.order;
        const s = await shop(tx);
        const customerId = await partyOf(tx, actor, s);
        const warehouseId = await warehouseOf(s, tx);
        const saleId = await sales.invoiceIn(tx, actor, {
          customerId,
          warehouseId,
          date: todayIso(),
          retail: true,
          lines: o.items.map((i) => ({ productId: Number(i.ref), qty: i.qty, unitPrice: i.price })),
          invoiceDiscount: o.discount || undefined,
          note: `سفارش اینترنتی ${o.number} - ${o.customer.name}، ${o.customer.phone}`,
        });
        const [sale] = await tx
          .select({ total: saleTable.total })
          .from(saleTable)
          .where(eq(saleTable.id, saleId));
        const goods = sale!.total;
        const fund =
          o.payment.method === 'online'
            ? (() => {
                const bankAccountId = all.gateway.bankAccountId;
                ensure(bankAccountId, 'حساب بانکی درگاه در تنظیمات «پرداخت با QR» انتخاب نشده است');
                return (amount: number) => ({
                  method: 'bank' as const,
                  bankAccountId,
                  amount,
                  reference: o.payment.refId ?? undefined,
                });
              })()
            : await (async () => {
                const cashBoxId =
                  s.config.cashBoxId ??
                  (await rows<{ id: number }>(tx, sql`select id from cash_boxes order by id limit 1`))[0]?.id;
                ensure(cashBoxId, 'صندوقی برای پول پرداخت در محل تعیین نشده است');
                return (amount: number) => ({ method: 'cash' as const, cashBoxId, amount });
              })();
        if (goods > 0)
          await treasury.receiveIn(tx, actor, {
            kind: 'receipt',
            partyId: customerId,
            description: `دریافت سفارش اینترنتی ${o.number}`,
            items: [fund(goods)],
          });
        if (o.deliveryFee > 0)
          await treasury.receiveIn(tx, actor, {
            kind: 'receipt',
            accountId: otherIncome,
            description: `هزینه ارسال سفارش اینترنتی ${o.number}`,
            items: [fund(o.deliveryFee)],
          });
        await tx.update(onlineOrders).set({ saleId }).where(eq(onlineOrders.id, id));
        return saleId;
      });
    },

    // ═══ Receipts as links (فاکتور آنلاین) ══════════════════════════════════════════════════════
    async sharedReceipt(saleId: number): Promise<SharedReceipt | null> {
      const [r] = await db.select().from(sharedReceipts).where(eq(sharedReceipts.saleId, saleId));
      return r ? { url: r.url, sentTo: r.sentTo, sentAt: r.sentAt?.toISOString() ?? null } : null;
    },

    /** Puts the sale on the marketplace at an unguessable address; texts it to `mobile` if given. */
    async shareReceipt(actor: Actor, input: z.input<typeof ShareReceiptInput>): Promise<SharedReceipt> {
      const { saleId, mobile } = ShareReceiptInput.parse(input);
      const phone = mobile ? normalizeMobile(mobile) : null;
      ensure(!mobile || phone, 'شماره موبایل را درست وارد کنید (مثل ۰۹۱۲۱۲۳۴۵۶۷)');
      const s = await shop();
      ensure(s.storeKey, 'برای فرستادن فاکتور با لینک، فروشگاه را به بازار وصل کنید (فروشگاه اینترنتی)');
      const sale = await sales.getSale(saleId);
      const all = await settings.get();
      const [existing] = await db.select().from(sharedReceipts).where(eq(sharedReceipts.saleId, saleId));
      const token = existing?.token ?? randomBytes(18).toString('base64url');
      // The tax id is printed once سامانه مؤدیان has accepted the invoice.
      const [tax] = await db
        .select({ taxId: taxInvoices.taxid })
        .from(taxInvoices)
        .where(and(eq(taxInvoices.saleId, saleId), eq(taxInvoices.status, 'success')))
        .orderBy(desc(taxInvoices.id))
        .limit(1);
      const doc = MarketReceipt.parse({
        token,
        kind: sale.kind,
        title: `${sale.channel === 'pos' ? 'رسید' : 'فاکتور'} ${sale.kind === 'return' ? 'برگشت ' : ''}${sale.number}`,
        at: new Date(sale.at).toISOString(),
        store: {
          name: all.store.name,
          phone: all.store.phone,
          address: all.store.address,
          economicCode: all.store.economicCode,
          nationalId: all.store.nationalId,
        },
        customer: sale.customerName,
        lines: sale.lines.map((l) => ({
          name: l.name,
          qty: l.qty,
          unit: l.unitName,
          unitPrice: l.unitPrice,
          discount: l.discount,
          total: l.total,
        })),
        subtotal: sale.gross,
        discount: sale.discount,
        vat: sale.vat,
        total: sale.total,
        payments: sale.payments.map((p) => ({
          label: PAYMENT_METHODS[p.method] ?? p.method,
          amount: p.amount,
        })),
        taxId: tax?.taxId ?? null,
        note: all.store.receiptFooter,
        sms: phone,
      });
      const { data } = await clientOf(s).call<{ url: string; sent: boolean; smsError: string | null }>(
        'PUT',
        `/receipts/${token}`,
        doc,
      );
      const sent = Boolean(phone && data.sent);
      const sentAt = sent ? new Date() : (existing?.sentAt ?? null);
      const sentTo = sent ? phone : (existing?.sentTo ?? null);
      await db.transaction(async (tx) => {
        await tx
          .insert(sharedReceipts)
          .values({ saleId, token, url: data.url, sentTo, sentAt })
          .onConflictDoUpdate({ target: sharedReceipts.saleId, set: { url: data.url, sentTo, sentAt } });
        await audit(tx, actor, sent ? 'send' : 'share', 'receipt', saleId, { to: sent ? phone : null });
      });
      return {
        url: data.url,
        sentTo,
        sentAt: sentAt?.toISOString() ?? null,
        smsError: data.smsError ?? null,
      };
    },
  };
  return module;
}

export type OnlineModule = ReturnType<typeof createOnline>;

function sniff(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45)
    return 'image/webp';
  return null;
}
