/**
 * The marketplace: stores that publish, customers who order, and the orders between them. This is
 * the one module behind every page and API of `src/market`; routes only adapt HTTP to it.
 *
 * Money rules: the customer pays the store (its own gateway, or at the door), never the marketplace;
 * prices are the store's, VAT included, integer Rial; quantities are thousandths of the unit.
 */
import { and, asc, desc, eq, gt, gte, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  canMove,
  MAX_MARKET_PHOTO_BYTES,
  MarketConnectInput,
  type MarketConnection,
  type MarketCoupon,
  MarketCoupons,
  MarketListingBatch,
  type MarketOrder,
  type MarketOrderFeed,
  type MarketOrderStatus,
  MarketOrderUpdate,
  MarketProfile,
  MarketReceipt,
  type PayMethod,
} from '#contracts/market.ts';
import { type GatewayDriver, simulatorDriver, zarinpalDriver } from '#gateway/drivers.ts';
import { tehranIsoDate } from '#iran/jalali.ts';
import { lineAmount } from '#iran/money.ts';
import { searchKey } from '#iran/text.ts';
import { normalizeMobile } from '#iran/validators.ts';
import { AppError, ensure, notFound, rule } from '#platform/errors.ts';
import type { MarketDb } from './db/client.ts';
import {
  addresses,
  carts,
  coupons,
  couponUses,
  customers,
  listings,
  type OrderState,
  orderFeed,
  orderNumbers,
  orders,
  otpCodes,
  photos,
  receipts,
  sessions,
  stores,
} from './db/schema.ts';
import type { SmsSender } from './lib/sms.ts';
import { type Clock, digits, sameSecret, sha256, slugify, token, withinHours } from './lib/util.ts';

/** A store not heard from for this long takes no orders: nobody would see them. */
export const STORE_SILENT_MS = 2 * 60_000;
/** An order not paid by then is cancelled and its cart is free again. */
export const UNPAID_MINUTES = 20;
/** Why an order nobody paid for in time was cancelled. */
const TIMED_OUT = 'پرداخت در مهلت انجام نشد';
const SESSION_DAYS = 60;
const CODE_MINUTES = 3;
/** Name given to the demo customer (see MarketDeps.demoLogin). */
const DEMO_NAME = 'مشتری آزمایشی';

/** Tries at one login code, the right one included. */
const OTP_TRIES = 5;
const CART_LINES = 100;
/** Texts of receipt links one store may send in a day (each costs the marketplace). */
export const RECEIPT_SMS_PER_DAY = 300;
/** A receipt link works this long after it was made. */
export const RECEIPT_DAYS = 366;
/** The same receipt to the same number again within this is the same request, not a new text. */
const RESEND_MS = 2 * 60_000;

export type DriverFor = (gateway: NonNullable<MarketProfile['gateway']>, base: string) => GatewayDriver;
const defaultDriver: DriverFor = (g, base) =>
  g.provider === 'zarinpal'
    ? zarinpalDriver({ merchantId: g.merchantId, sandbox: g.sandbox })
    : simulatorDriver({ base });

export type MarketDeps = {
  db: MarketDb;
  sms: SmsSender;
  /**
   * A phone number that always gets this login code, for demos before SMS is connected (set with
   * MARKET_DEMO_LOGIN). It gets no SMS and no one-minute wait, and is registered as a customer at
   * start. Every other number gets a random code by SMS as usual.
   */
  demoLogin?: { phone: string; code: string } | null;
  /** The marketplace's public address, e.g. https://bazar.example.ir: links, sitemaps, callbacks. */
  base: string;
  name: string;
  operatorPassword: string;
  driverFor?: DriverFor;
  clock?: Clock;
  /** Receipt texts one store may send a day (default RECEIPT_SMS_PER_DAY). */
  receiptSmsPerDay?: number;
};

// ─── What pages show ─────────────────────────────────────────────────────────────────────────────

export type StoreCard = {
  id: number;
  slug: string;
  name: string;
  city: string;
  tagline: string;
  about: string;
  phone: string;
  address: string;
  logo: string | null;
  cover: string | null;
  /** Taking orders right now. */
  open: boolean;
  /** Why not, in Persian («بسته است — از ساعت ۹:۰۰»). */
  closedReason: string | null;
  hours: MarketProfile['hours'];
  areas: MarketProfile['areas'];
  minOrder: number;
  freeDeliveryFrom: number | null;
  /** The cheapest delivery fee and the quickest time over its areas. */
  feeFrom: number;
  minutes: number;
  payOnline: boolean;
  payOnDelivery: boolean;
  rating: number | null;
  ratingCount: number;
  featured: boolean;
  /** Products on offer (price below the crossed-out price). */
  offers: number;
};

export type Product = {
  ref: string;
  name: string;
  category: string | null;
  brand: string | null;
  description: string | null;
  unit: string;
  step: number;
  price: number;
  listPrice: number | null;
  stock: number;
  barcode: string | null;
  photo: string | null;
};

export type CartLine = Product & { qty: number; total: number };
export type Cart = { store: StoreCard; lines: CartLine[]; subtotal: number; count: number };

export type Quote = {
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  coupon: string | null;
  /** Why the coupon does not apply, shown beside it. */
  couponError: string | null;
  /** Why the order cannot be placed now; null when it can. */
  blocker: string | null;
};

export type AddressInput = z.input<typeof AddressInput>;
export const AddressInput = z.object({
  title: z.string().trim().max(30).default(''),
  area: z.string().trim().min(1, 'محله را انتخاب کنید').max(60),
  line: z.string().trim().min(5, 'نشانی را کامل بنویسید').max(250),
  plaque: z.string().trim().max(10).default(''),
  unit: z.string().trim().max(10).default(''),
  note: z.string().trim().max(150).default(''),
});

export const PlaceInput = z.object({
  storeId: z.number().int().positive(),
  name: z.string().trim().min(2, 'نام خود را بنویسید').max(60),
  address: AddressInput,
  payMethod: z.enum(['online', 'on_delivery']),
  coupon: z.string().trim().max(20).optional(),
  note: z.string().trim().max(300).default(''),
  saveAddress: z.boolean().default(true),
});

export type OrderView = MarketOrder & {
  storeSlug: string;
  storeName: string;
  storePhone: string;
  state: OrderState;
  acceptedAt: string | null;
  sentAt: string | null;
  doneAt: string | null;
  rating: number | null;
  review: string | null;
  /** Unpaid: the order waits for the gateway (or was left there). */
  payable: boolean;
};

type StoreRow = typeof stores.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type Exec = Pick<MarketDb, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export function createMarket(deps: MarketDeps) {
  const { db, sms } = deps;
  const demoLogin = deps.demoLogin ?? null;
  const now = deps.clock ?? (() => new Date());
  const driverFor = deps.driverFor ?? defaultDriver;
  const base = deps.base.replace(/\/$/, '');

  // ─── Long-poll: a store's server waits for its next order here ────────────────────────────────
  const waiting = new Map<number, Set<() => void>>();
  const wake = (storeId: number) => {
    for (const w of waiting.get(storeId) ?? []) w();
  };
  const nextSeq = async (exec: Exec) => {
    const r = await exec.execute<{ v: number }>(sql`select nextval(${orderFeed.seqName}) as v`);
    return Number((r as unknown as { rows: { v: number }[] }).rows[0]!.v);
  };
  const nextNumber = async (exec: Exec) => {
    const r = await exec.execute<{ v: number }>(sql`select nextval(${orderNumbers.seqName}) as v`);
    return Number((r as unknown as { rows: { v: number }[] }).rows[0]!.v);
  };

  // ─── Stores ──────────────────────────────────────────────────────────────────────────────────
  const cardOf = (s: StoreRow, offers = 0): StoreCard => {
    const p = s.profile;
    const at = now();
    const heard = s.seenAt !== null && at.getTime() - s.seenAt.getTime() < STORE_SILENT_MS;
    const closedReason =
      s.status !== 'active' || !p
        ? 'فعلاً سفارش نمی‌گیرد'
        : !p.open
          ? 'فروشگاه سفارش نمی‌پذیرد'
          : !heard
            ? 'فروشگاه در دسترس نیست'
            : !withinHours(p.hours, at)
              ? 'خارج از ساعت کاری'
              : null;
    const areas = p?.areas ?? [];
    return {
      id: s.id,
      slug: s.slug,
      name: p?.name ?? s.name,
      city: p?.city ?? s.city,
      tagline: p?.tagline ?? '',
      about: p?.about ?? '',
      phone: p?.phone ?? '',
      address: p?.address ?? '',
      logo: p?.logo ?? null,
      cover: p?.cover ?? null,
      open: closedReason === null,
      closedReason,
      hours: p?.hours ?? [],
      areas,
      minOrder: p?.minOrder ?? 0,
      freeDeliveryFrom: p?.freeDeliveryFrom ?? null,
      feeFrom: areas.length ? Math.min(...areas.map((a) => a.fee)) : 0,
      minutes: areas.length ? Math.min(...areas.map((a) => a.minutes)) : 0,
      payOnline: Boolean(p?.payOnline && p.gateway),
      payOnDelivery: p?.payOnDelivery ?? false,
      rating: s.ratingCount ? Math.round((s.ratingSum / s.ratingCount) * 10) / 10 : null,
      ratingCount: s.ratingCount,
      featured: s.featured,
      offers,
    };
  };

  const storeBySlug = async (slug: string) => {
    const [s] = await db.select().from(stores).where(eq(stores.slug, slug));
    if (s?.status !== 'active' || !s.profile) throw notFound('فروشگاه');
    return s;
  };
  const storeById = async (exec: Exec, id: number) => {
    const [s] = await exec.select().from(stores).where(eq(stores.id, id));
    if (s?.status !== 'active' || !s.profile) throw notFound('فروشگاه');
    return s;
  };

  const offersBy = async (ids: number[]) => {
    if (!ids.length) return new Map<number, number>();
    const r = await db
      .select({ storeId: listings.storeId, n: sql<number>`count(*)::int` })
      .from(listings)
      .where(
        and(
          inArray(listings.storeId, ids),
          sql`${listings.listPrice} > ${listings.price}`,
          gt(listings.stock, 0),
        ),
      )
      .groupBy(listings.storeId);
    return new Map(r.map((x) => [x.storeId, x.n]));
  };

  const uniqueSlug = async (name: string) => {
    const root = slugify(name);
    for (let i = 1; ; i++) {
      const slug = i === 1 ? root : `${root}-${i}`;
      const [taken] = await db.select({ id: stores.id }).from(stores).where(eq(stores.slug, slug));
      if (!taken) return slug;
    }
  };

  // ─── Customers and sessions ──────────────────────────────────────────────────────────────────
  const sessionOf = async (raw: string | undefined) => {
    if (!raw || raw.length > 100) return null;
    const [s] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, sha256(raw)), gt(sessions.expiresAt, now())));
    return s ?? null;
  };

  // ─── Carts ───────────────────────────────────────────────────────────────────────────────────
  const productColumns = {
    ref: listings.ref,
    name: listings.name,
    category: listings.category,
    brand: listings.brand,
    description: listings.description,
    unit: listings.unit,
    step: listings.step,
    price: listings.price,
    listPrice: listings.listPrice,
    stock: listings.stock,
    barcode: listings.barcode,
    photo: listings.photo,
  };

  const linesOf = async (exec: Exec, storeId: number, items: { ref: string; qty: number }[]) => {
    if (!items.length) return [];
    const found = await exec
      .select(productColumns)
      .from(listings)
      .where(
        and(
          eq(listings.storeId, storeId),
          inArray(
            listings.ref,
            items.map((i) => i.ref),
          ),
        ),
      );
    const byRef = new Map(found.map((p) => [p.ref, p]));
    const lines: CartLine[] = [];
    for (const i of items) {
      const p = byRef.get(i.ref);
      if (!p || p.stock <= 0) continue;
      const qty = Math.min(i.qty, p.stock - (p.stock % p.step) || p.stock);
      if (qty <= 0) continue;
      lines.push({ ...p, qty, total: lineAmount(p.price, qty) });
    }
    return lines;
  };

  /** Carts are kept under the hash of the session token, never the token itself. */
  const cartKey = (session: string) => sha256(`cart:${session}`);
  const cartItems = async (exec: Exec, session: string, storeId: number) => {
    const [c] = await exec
      .select({ items: carts.items })
      .from(carts)
      .where(and(eq(carts.session, cartKey(session)), eq(carts.storeId, storeId)));
    return c?.items ?? [];
  };

  // ─── Pricing an order ────────────────────────────────────────────────────────────────────────
  const couponFor = async (
    exec: Exec,
    storeId: number,
    code: string | undefined,
    subtotal: number,
    customerId: number | null,
  ): Promise<{ rule: MarketCoupon | null; error: string | null }> => {
    const wanted = code?.trim().toUpperCase();
    if (!wanted) return { rule: null, error: null };
    const [c] = await exec
      .select({ rule: coupons.rule })
      .from(coupons)
      .where(and(eq(coupons.storeId, storeId), eq(coupons.code, wanted)));
    const r = c?.rule;
    if (!r?.active) return { rule: null, error: 'این کد تخفیف معتبر نیست' };
    if (r.endsOn && r.endsOn < tehranIsoDate(now()))
      return { rule: null, error: 'مهلت این کد تخفیف تمام شده است' };
    if (subtotal < r.minOrder)
      return { rule: null, error: `این کد برای خرید از ${toman(r.minOrder)} به بالاست` };
    if (customerId) {
      // An order still waiting for its payment counts: else two unpaid orders could each take a code
      // meant for one, and both be paid later.
      const live = or(
        inArray(orders.status, ['new', 'accepted', 'sending', 'delivered']),
        and(
          eq(orders.status, 'unpaid'),
          gte(orders.createdAt, new Date(now().getTime() - UNPAID_MINUTES * 60_000)),
        ),
      );
      const placed = sql<number>`count(*) filter (where ${orders.status} <> 'unpaid')::int`;
      const waiting = sql<number>`count(*) filter (where ${orders.status} = 'unpaid')::int`;
      const unpaidError =
        'این کد در سفارشی از شما به کار رفته که هنوز پرداخت نشده است؛ آن را بپردازید یا لغو کنید';
      const [used] = await exec
        .select({ done: placed, waiting })
        .from(couponUses)
        .innerJoin(orders, eq(orders.id, couponUses.orderId))
        .where(
          and(
            eq(couponUses.storeId, storeId),
            eq(couponUses.code, wanted),
            eq(couponUses.customerId, customerId),
            live,
          ),
        );
      if (r.firstOrderOnly) {
        const [before] = await exec
          .select({ done: placed, waiting })
          .from(orders)
          .where(and(eq(orders.storeId, storeId), eq(orders.customerId, customerId), live));
        if ((before?.done ?? 0) > 0)
          return { rule: null, error: 'این کد فقط برای اولین سفارش از این فروشگاه است' };
        if ((before?.waiting ?? 0) > 0) return { rule: null, error: unpaidError };
      }
      if ((used?.done ?? 0) + (used?.waiting ?? 0) >= r.perCustomer)
        return {
          rule: null,
          error: (used?.done ?? 0) >= r.perCustomer ? 'شما پیش‌تر از این کد استفاده کرده‌اید' : unpaidError,
        };
    }
    return { rule: r, error: null };
  };

  const quoteOf = async (
    exec: Exec,
    store: StoreCard,
    lines: CartLine[],
    input: { area?: string; coupon?: string; customerId: number | null },
  ): Promise<Quote> => {
    const subtotal = lines.reduce((s, l) => s + l.total, 0);
    const area = store.areas.find((a) => a.name === input.area);
    const { rule: coupon, error: couponError } = await couponFor(
      exec,
      store.id,
      input.coupon,
      subtotal,
      input.customerId,
    );
    const free =
      (store.freeDeliveryFrom !== null && subtotal >= store.freeDeliveryFrom) || coupon?.kind === 'delivery';
    const deliveryFee = area && !free ? area.fee : 0;
    let discount = 0;
    if (coupon?.kind === 'percent') discount = Math.floor((subtotal * coupon.value) / 100);
    if (coupon?.kind === 'amount') discount = coupon.value;
    if (coupon?.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
    discount = Math.min(discount, subtotal);
    const blocker = !store.open
      ? (store.closedReason ?? 'فروشگاه بسته است')
      : lines.length === 0
        ? 'سبد خرید خالی است'
        : subtotal < store.minOrder
          ? `حداقل سفارش در این فروشگاه ${toman(store.minOrder)} است`
          : input.area !== undefined && !area
            ? 'این فروشگاه به این محله ارسال ندارد'
            : null;
    return {
      subtotal,
      discount,
      deliveryFee,
      total: subtotal - discount + deliveryFee,
      coupon: coupon ? coupon.code : null,
      couponError,
      blocker,
    };
  };

  // ─── Orders ──────────────────────────────────────────────────────────────────────────────────
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const protocolOf = (o: OrderRow): MarketOrder => ({
    id: o.id,
    number: String(o.number),
    status: (o.status === 'unpaid' ? 'new' : o.status) as MarketOrderStatus,
    placedAt: (o.placedAt ?? o.createdAt).toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    minutes: o.minutes,
    reason: o.reason,
    customer: { name: o.customerName, phone: o.phone },
    address: o.address,
    items: o.items,
    subtotal: o.subtotal,
    discount: o.discount,
    coupon: o.coupon,
    deliveryFee: o.deliveryFee,
    total: o.total,
    payment: { method: o.payMethod as PayMethod, paid: o.paid, refId: o.refId, cardPan: o.cardPan },
    note: o.note,
  });

  const viewOf = (o: OrderRow, s: StoreRow): OrderView => ({
    ...protocolOf(o),
    state: o.status,
    storeSlug: s.slug,
    storeName: s.profile?.name ?? s.name,
    storePhone: s.profile?.phone ?? '',
    acceptedAt: iso(o.acceptedAt),
    sentAt: iso(o.sentAt),
    doneAt: iso(o.doneAt),
    rating: o.rating,
    review: o.review,
    payable: o.status === 'unpaid',
  });

  /**
   * An order still waiting for its money: unpaid, or cancelled only because its time ran out (the
   * payer may come back from the bank a little late; a payment the gateway verifies still places it).
   */
  const awaitsPayment = (o: OrderRow) =>
    o.status === 'unpaid' || (o.status === 'cancelled' && o.reason === TIMED_OUT && !o.doneAt);

  /** Unpaid orders past their time are cancelled (lazily, whenever orders are read). */
  const expireUnpaid = async () => {
    const before = new Date(now().getTime() - UNPAID_MINUTES * 60_000);
    await db
      .update(orders)
      .set({ status: 'cancelled', reason: TIMED_OUT, updatedAt: now() })
      .where(and(eq(orders.status, 'unpaid'), lt(orders.createdAt, before)));
  };

  const startPayment = async (o: OrderRow, s: StoreRow) => {
    const gw = s.profile?.gateway;
    ensure(gw && s.profile?.payOnline, 'پرداخت اینترنتی در این فروشگاه فعال نیست');
    const driver = driverFor(gw, base);
    try {
      const started = await driver.start({
        amount: o.total,
        description: `سفارش ${o.number} از ${s.profile?.name ?? s.name}`,
        callbackUrl: `${base}/pay/return?order=${o.id}`,
        orderId: `M-${o.number}`,
        mobile: o.phone,
      });
      await db
        .update(orders)
        .set({ authority: started.authority, updatedAt: now() })
        .where(eq(orders.id, o.id));
      return started.payUrl;
    } catch (e) {
      throw e instanceof AppError ? e : rule(e instanceof Error ? e.message : 'درگاه پرداخت پاسخ نداد');
    }
  };

  /** Marks an order placed (paid, or to pay at the door): the store sees it from now. */
  const announce = async (exec: Exec, o: OrderRow, s: StoreRow, extra: Partial<OrderRow> = {}) => {
    const seq = await nextSeq(exec);
    await exec
      .update(orders)
      .set({ ...extra, status: 'new', placedAt: now(), updatedAt: now(), seq })
      .where(eq(orders.id, o.id));
    return () => {
      wake(s.id);
      const phone = s.profile?.phone;
      const mobile = phone ? normalizeMobile(phone) : null;
      if (mobile)
        sms.note(mobile, `سفارش تازه ${o.number} در ${deps.name}: ${toman(o.total)}`).catch(() => undefined);
    };
  };

  const market = {
    name: deps.name,
    base,

    // ═══ Operator ══════════════════════════════════════════════════════════════════════════════
    async operatorLogin(password: string): Promise<string | null> {
      if (!deps.operatorPassword || !sameSecret(password, deps.operatorPassword)) return null;
      const raw = token();
      await db.insert(sessions).values({
        tokenHash: sha256(raw),
        operator: true,
        expiresAt: new Date(now().getTime() + 12 * 3600_000),
      });
      return raw;
    },

    async isOperator(raw: string | undefined) {
      return (await sessionOf(raw))?.operator === true;
    },

    /** A new store and the one-time code its owner types into «فروشگاه اینترنتی». */
    async registerStore(input: { name: string; city: string }): Promise<{ id: number; code: string }> {
      const { name, city } = z
        .object({
          name: z.string().trim().min(2, 'نام فروشگاه را بنویسید').max(100),
          city: z.string().trim().min(2, 'شهر را بنویسید').max(40),
        })
        .parse(input);
      const code = digits(10);
      const [s] = await db
        .insert(stores)
        .values({
          slug: await uniqueSlug(name),
          name,
          city,
          codeHash: sha256(code),
          codeExpiresAt: new Date(now().getTime() + 7 * 86400_000),
        })
        .returning({ id: stores.id });
      return { id: s!.id, code };
    },

    /** A fresh connect code (the last one was lost, or the store moves to a new computer). */
    async newConnectCode(id: number): Promise<string> {
      const code = digits(10);
      const r = await db
        .update(stores)
        .set({
          codeHash: sha256(code),
          codeExpiresAt: new Date(now().getTime() + 7 * 86400_000),
          updatedAt: now(),
        })
        .where(eq(stores.id, id))
        .returning({ id: stores.id });
      if (!r.length) throw notFound('فروشگاه');
      return code;
    },

    async setStoreStatus(id: number, status: 'active' | 'suspended') {
      await db.update(stores).set({ status, updatedAt: now() }).where(eq(stores.id, id));
    },

    async setFeatured(id: number, featured: boolean) {
      await db.update(stores).set({ featured, updatedAt: now() }).where(eq(stores.id, id));
    },

    async operatorStores() {
      const list = await db.select().from(stores).orderBy(desc(stores.createdAt));
      const counts = await db
        .select({
          storeId: orders.storeId,
          orders: sql<number>`count(*) filter (where ${orders.status} <> 'unpaid')::int`,
          sales: sql<number>`coalesce(sum(${orders.total}) filter (where ${orders.status} = 'delivered'), 0)::bigint`,
        })
        .from(orders)
        .groupBy(orders.storeId);
      const products = await db
        .select({ storeId: listings.storeId, n: sql<number>`count(*)::int` })
        .from(listings)
        .groupBy(listings.storeId);
      const by = new Map(counts.map((c) => [c.storeId, c]));
      const pn = new Map(products.map((p) => [p.storeId, p.n]));
      return list.map((s) => ({
        ...cardOf(s),
        status: s.status,
        connected: s.keyHash !== null,
        seenAt: iso(s.seenAt),
        products: pn.get(s.id) ?? 0,
        orders: by.get(s.id)?.orders ?? 0,
        sales: Number(by.get(s.id)?.sales ?? 0),
      }));
    },

    async operatorOrders(limit = 100): Promise<OrderView[]> {
      await expireUnpaid();
      const r = await db
        .select({ o: orders, s: stores })
        .from(orders)
        .innerJoin(stores, eq(stores.id, orders.storeId))
        .where(ne(orders.status, 'unpaid'))
        .orderBy(desc(orders.createdAt))
        .limit(limit);
      return r.map(({ o, s }) => viewOf(o, s));
    },

    // ═══ Stores' servers (the sync protocol) ═══════════════════════════════════════════════════
    async connect(input: unknown): Promise<MarketConnection> {
      const { code } = MarketConnectInput.parse(input);
      const [s] = await db
        .select()
        .from(stores)
        .where(eq(stores.codeHash, sha256(code.replace(/\D/g, ''))));
      ensure(s?.codeExpiresAt && s.codeExpiresAt > now(), 'کد اتصال درست نیست یا مهلتش تمام شده است');
      ensure(s.status !== 'suspended', 'این فروشگاه در بازار معلق شده است');
      const key = `mk_${token(32)}`;
      await db
        .update(stores)
        .set({
          keyHash: sha256(key),
          codeHash: null,
          codeExpiresAt: null,
          status: 'active',
          seenAt: now(),
          updatedAt: now(),
        })
        .where(eq(stores.id, s.id));
      return { storeId: s.id, slug: s.slug, key, market: deps.name, url: `${base}/s/${s.slug}` };
    },

    /** The store a key belongs to; marks it as heard from. */
    async storeOfKey(key: string | undefined): Promise<StoreRow> {
      if (!key?.startsWith('mk_')) throw new AppError('UNAUTHENTICATED', 'کلید اتصال به بازار معتبر نیست');
      const [s] = await db
        .select()
        .from(stores)
        .where(eq(stores.keyHash, sha256(key)));
      if (!s) throw new AppError('UNAUTHENTICATED', 'کلید اتصال به بازار معتبر نیست؛ دوباره وصل شوید');
      if (s.status === 'suspended') throw new AppError('FORBIDDEN', 'این فروشگاه در بازار معلق شده است');
      const at = now();
      if (!s.seenAt || at.getTime() - s.seenAt.getTime() > 10_000) {
        await db.update(stores).set({ seenAt: at }).where(eq(stores.id, s.id));
        s.seenAt = at;
      }
      return s;
    },

    async setProfile(store: StoreRow, input: unknown) {
      const profile = MarketProfile.parse(input);
      if (profile.payOnline)
        ensure(profile.gateway, 'برای پرداخت اینترنتی، درگاه پرداخت فروشگاه را تنظیم کنید');
      ensure(profile.payOnline || profile.payOnDelivery, 'حداقل یک روش پرداخت را فعال کنید');
      await db
        .update(stores)
        .set({ profile, name: profile.name, city: profile.city, updatedAt: now() })
        .where(eq(stores.id, store.id));
    },

    /** Stores a picture by its content and returns its hash (the same picture is stored once). */
    async putPhoto(bytes: Uint8Array): Promise<string> {
      ensure(bytes.byteLength > 0, 'تصویر خالی است');
      ensure(bytes.byteLength <= MAX_MARKET_PHOTO_BYTES, 'حجم تصویر بیش از ۴۰۰ کیلوبایت است');
      const mime = sniff(bytes);
      ensure(mime, 'فقط تصویر PNG، JPEG یا WebP پذیرفته می‌شود');
      const hash = sha256(bytes).slice(0, 32);
      await db
        .insert(photos)
        .values({ hash, mime, data: Buffer.from(bytes).toString('base64') })
        .onConflictDoNothing();
      return hash;
    },

    async photo(hash: string): Promise<{ mime: string; bytes: Buffer } | null> {
      if (!/^[a-f0-9]{16,64}$/.test(hash)) return null;
      const [p] = await db.select().from(photos).where(eq(photos.hash, hash));
      return p ? { mime: p.mime, bytes: Buffer.from(p.data, 'base64') } : null;
    },

    async syncListings(store: StoreRow, input: unknown): Promise<{ upserted: number; removed: number }> {
      const batch = MarketListingBatch.parse(input);
      await db.transaction(async (tx) => {
        for (const l of batch.upsert) {
          const row = {
            storeId: store.id,
            ref: l.ref,
            name: l.name,
            searchKey: searchKey([l.name, l.brand ?? '', l.category ?? '', l.barcode ?? ''].join(' ')),
            category: l.category,
            brand: l.brand,
            description: l.description,
            unit: l.unit,
            step: l.step,
            price: l.price,
            listPrice: l.listPrice,
            stock: l.stock,
            barcode: l.barcode,
            photo: l.photo,
            updatedAt: now(),
          };
          await tx
            .insert(listings)
            .values(row)
            .onConflictDoUpdate({ target: [listings.storeId, listings.ref], set: row });
        }
        if (batch.remove.length)
          await tx
            .delete(listings)
            .where(and(eq(listings.storeId, store.id), inArray(listings.ref, batch.remove)));
      });
      return { upserted: batch.upsert.length, removed: batch.remove.length };
    },

    /** What the marketplace holds for this store, so a store can resend only what differs. */
    async listingRefs(store: StoreRow): Promise<string[]> {
      const r = await db.select({ ref: listings.ref }).from(listings).where(eq(listings.storeId, store.id));
      return r.map((x) => x.ref);
    },

    async setCoupons(store: StoreRow, input: unknown) {
      const { coupons: list } = MarketCoupons.parse(input);
      await db.transaction(async (tx) => {
        await tx.delete(coupons).where(eq(coupons.storeId, store.id));
        for (const c of list)
          await tx.insert(coupons).values({ storeId: store.id, code: c.code, rule: c }).onConflictDoNothing();
      });
    },

    /** Orders of this store changed after `cursor`; waits up to `waitMs` for one when there is none. */
    async feed(store: StoreRow, cursor: number, waitMs = 0): Promise<MarketOrderFeed> {
      const read = () =>
        db
          .select()
          .from(orders)
          .where(and(eq(orders.storeId, store.id), gt(orders.seq, cursor), ne(orders.status, 'unpaid')))
          .orderBy(asc(orders.seq))
          .limit(50);
      let found = await read();
      if (!found.length && waitMs > 0) {
        await new Promise<void>((done) => {
          const set = waiting.get(store.id) ?? new Set();
          waiting.set(store.id, set);
          const finish = () => {
            clearTimeout(timer);
            set.delete(finish);
            done();
          };
          const timer = setTimeout(finish, waitMs);
          set.add(finish);
        });
        found = await read();
      }
      return { orders: found.map(protocolOf), cursor: found.at(-1)?.seq ?? cursor };
    },

    async updateOrder(store: StoreRow, id: string, input: unknown): Promise<MarketOrder> {
      const u = MarketOrderUpdate.parse(input);
      const o = await db.transaction(async (tx) => {
        const [o] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.id, id), eq(orders.storeId, store.id)))
          .for('update');
        if (!o || o.status === 'unpaid') throw notFound('سفارش');
        if (o.status === u.status) return o;
        ensure(
          canMove(o.status as MarketOrderStatus, u.status),
          o.status === 'cancelled'
            ? 'مشتری این سفارش را لغو کرده است'
            : 'این تغییر وضعیت برای این سفارش ممکن نیست',
        );
        const at = now();
        const [next] = await tx
          .update(orders)
          .set({
            status: u.status,
            seq: await nextSeq(tx),
            updatedAt: at,
            ...(u.status === 'accepted' ? { acceptedAt: at, minutes: u.minutes ?? null } : {}),
            ...(u.status === 'sending' ? { sentAt: at } : {}),
            ...(u.status === 'delivered' || u.status === 'rejected' ? { doneAt: at } : {}),
            ...(u.status === 'rejected' ? { reason: u.reason ?? null } : {}),
          })
          .where(eq(orders.id, id))
          .returning();
        return next!;
      });
      return protocolOf(o);
    },

    // ═══ Receipts as links (فاکتور آنلاین) ══════════════════════════════════════════════════════
    /**
     * Keeps a store's receipt at /r/<token> (made again with the same token, it is replaced) and
     * texts the link to the buyer when asked. A failed text leaves the link working.
     */
    async putReceipt(
      store: StoreRow,
      token: string,
      input: unknown,
    ): Promise<{ url: string; sent: boolean; smsError: string | null }> {
      const { sms: smsTo, ...doc } = MarketReceipt.parse(input);
      ensure(doc.token === token, 'نشانی فاکتور با خود فاکتور یکی نیست');
      const phone = smsTo ? normalizeMobile(smsTo) : null;
      ensure(!smsTo || phone, 'شماره موبایل خریدار درست نیست');
      const [existing] = await db.select().from(receipts).where(eq(receipts.token, token));
      // Tokens are the store's random secret; one already taken by another store is refused.
      ensure(!existing || existing.storeId === store.id, 'این نشانی پیش‌تر گرفته شده است؛ دوباره بفرستید');
      const at = now();
      await db
        .insert(receipts)
        .values({ token, storeId: store.id, doc, createdAt: at, updatedAt: at })
        .onConflictDoUpdate({ target: receipts.token, set: { doc, updatedAt: at } });
      const url = `${base}/r/${token}`;
      if (!phone) return { url, sent: false, smsError: null };
      const repeated =
        existing?.smsTo === phone && existing.smsAt && at.getTime() - existing.smsAt.getTime() < RESEND_MS;
      if (repeated) return { url, sent: true, smsError: null };
      const [{ n }] = (await db
        .select({ n: sql<number>`count(*)::int` })
        .from(receipts)
        .where(
          and(eq(receipts.storeId, store.id), gt(receipts.smsAt, new Date(at.getTime() - 86_400_000))),
        )) as [{ n: number }];
      const cap = deps.receiptSmsPerDay ?? RECEIPT_SMS_PER_DAY;
      if (n >= cap)
        return {
          url,
          sent: false,
          smsError: `سقف ${cap.toLocaleString('fa-IR')} پیامک فاکتور در روز پر شده است؛ لینک را خودتان بفرستید`,
        };
      try {
        await sms.note(phone, `${doc.store.name}\n${doc.title}: ${url}`);
      } catch (e) {
        return { url, sent: false, smsError: e instanceof Error ? e.message : 'پیامک فرستاده نشد' };
      }
      await db.update(receipts).set({ smsTo: phone, smsAt: at }).where(eq(receipts.token, token));
      return { url, sent: true, smsError: null };
    },

    async removeReceipt(store: StoreRow, token: string): Promise<void> {
      await db.delete(receipts).where(and(eq(receipts.token, token), eq(receipts.storeId, store.id)));
    },

    /** A receipt for its page, with the store's page when it sells here; null when unknown or old. */
    async receipt(token: string): Promise<{
      doc: Omit<MarketReceipt, 'sms'>;
      store: { slug: string; name: string; logo: string | null } | null;
      until: Date;
    } | null> {
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
      const [r] = await db.select().from(receipts).where(eq(receipts.token, token));
      const until = r ? new Date(r.createdAt.getTime() + RECEIPT_DAYS * 86_400_000) : null;
      if (!r || !until || until < now()) return null;
      await db
        .update(receipts)
        .set({ views: sql`${receipts.views} + 1` })
        .where(eq(receipts.token, token));
      // The receipt stays readable when the store has left; the link to its shop does not.
      const [s] = await db.select().from(stores).where(eq(stores.id, r.storeId));
      return {
        doc: r.doc,
        store:
          s?.status === 'active' && s.profile ? { slug: s.slug, name: s.name, logo: s.profile.logo } : null,
        until,
      };
    },

    // ═══ Customers: the public site ════════════════════════════════════════════════════════════
    /** Cities with active stores, for the city picker. */
    async cities(): Promise<string[]> {
      const r = await db
        .selectDistinct({ city: stores.city })
        .from(stores)
        .where(and(eq(stores.status, 'active'), sql`${stores.profile} is not null`))
        .orderBy(asc(stores.city));
      return r.map((x) => x.city).filter(Boolean);
    },

    /** Stores for the home page: open first, then featured, then best rated. */
    async storeCards(filter: { city?: string; area?: string } = {}): Promise<StoreCard[]> {
      const list = await db
        .select()
        .from(stores)
        .where(
          and(
            eq(stores.status, 'active'),
            sql`${stores.profile} is not null`,
            filter.city ? eq(stores.city, filter.city) : undefined,
          ),
        );
      const offers = await offersBy(list.map((s) => s.id));
      return list
        .map((s) => cardOf(s, offers.get(s.id) ?? 0))
        .filter((c) => !filter.area || c.areas.some((a) => a.name === filter.area))
        .sort(
          (a, b) =>
            Number(b.open) - Number(a.open) ||
            Number(b.featured) - Number(a.featured) ||
            (b.rating ?? 0) - (a.rating ?? 0) ||
            a.name.localeCompare(b.name, 'fa'),
        );
    },

    async store(slug: string): Promise<StoreCard> {
      const s = await storeBySlug(slug);
      return cardOf(s, (await offersBy([s.id])).get(s.id) ?? 0);
    },

    async categories(storeId: number): Promise<{ name: string; count: number }[]> {
      const r = await db
        .select({ name: listings.category, count: sql<number>`count(*)::int` })
        .from(listings)
        .where(eq(listings.storeId, storeId))
        .groupBy(listings.category)
        .orderBy(desc(sql`count(*)`));
      return r.map((c) => ({ name: c.name ?? 'سایر', count: c.count }));
    },

    /** A store's products: a category, a search, or its offers; in stock first. */
    async products(
      storeId: number,
      q: { category?: string; search?: string; offers?: boolean; page?: number; pageSize?: number } = {},
    ): Promise<{ rows: Product[]; total: number }> {
      const pageSize = q.pageSize ?? 60;
      const page = Math.max(1, q.page ?? 1);
      const words = q.search ? searchKey(q.search).split(' ').filter(Boolean) : [];
      const where = and(
        eq(listings.storeId, storeId),
        q.category === 'سایر'
          ? sql`${listings.category} is null`
          : q.category
            ? eq(listings.category, q.category)
            : undefined,
        q.offers ? sql`${listings.listPrice} > ${listings.price}` : undefined,
        ...words.map((w) => sql`${listings.searchKey} like ${`%${w.replace(/[\\%_]/g, '\\$&')}%`}`),
      );
      const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(listings).where(where);
      const rows = await db
        .select(productColumns)
        .from(listings)
        .where(where)
        .orderBy(desc(sql`${listings.stock} > 0`), asc(listings.name))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { rows, total: count?.n ?? 0 };
    },

    async product(storeId: number, ref: string): Promise<Product> {
      const [p] = await db
        .select(productColumns)
        .from(listings)
        .where(and(eq(listings.storeId, storeId), eq(listings.ref, ref)));
      if (!p) throw notFound('کالا');
      return p;
    },

    /** Products across the open stores of a city: the search page. */
    async search(text: string, city?: string): Promise<{ store: StoreCard; product: Product }[]> {
      const words = searchKey(text).split(' ').filter(Boolean);
      if (!words.length) return [];
      const r = await db
        .select({ p: productColumns, s: stores })
        .from(listings)
        .innerJoin(stores, eq(stores.id, listings.storeId))
        .where(
          and(
            eq(stores.status, 'active'),
            city ? eq(stores.city, city) : undefined,
            gt(listings.stock, 0),
            ...words.map((w) => sql`${listings.searchKey} like ${`%${w.replace(/[\\%_]/g, '\\$&')}%`}`),
          ),
        )
        .orderBy(asc(listings.price))
        .limit(60);
      return r
        .map(({ p, s }) => ({ store: cardOf(s), product: p }))
        .sort((a, b) => Number(b.store.open) - Number(a.store.open));
    },

    /** Every public page, for sitemap.xml. */
    async sitemap(): Promise<{ path: string; updated: Date }[]> {
      const list = await db
        .select({ id: stores.id, slug: stores.slug, updated: stores.updatedAt })
        .from(stores)
        .where(and(eq(stores.status, 'active'), sql`${stores.profile} is not null`));
      const items = await db
        .select({ storeId: listings.storeId, ref: listings.ref, updated: listings.updatedAt })
        .from(listings)
        .innerJoin(stores, eq(stores.id, listings.storeId))
        .where(eq(stores.status, 'active'))
        .limit(45_000);
      const slugs = new Map(list.map((s) => [s.id, s.slug]));
      return [
        ...list.map((s) => ({ path: `/s/${s.slug}`, updated: s.updated })),
        ...items
          .filter((i) => slugs.has(i.storeId))
          .map((i) => ({
            path: `/s/${slugs.get(i.storeId)}/p/${encodeURIComponent(i.ref)}`,
            updated: i.updated,
          })),
      ];
    },

    // ─── Sessions and login ──────────────────────────────────────────────────────────────────
    /** A browser session (made on the first cart action); returns the cookie value. */
    async newSession(): Promise<string> {
      const raw = token();
      await db.insert(sessions).values({
        tokenHash: sha256(raw),
        expiresAt: new Date(now().getTime() + SESSION_DAYS * 86400_000),
      });
      return raw;
    },

    async sessionExists(raw: string | undefined): Promise<boolean> {
      return (await sessionOf(raw)) !== null;
    },

    /** The customer signed in on this session, or null. */
    async customerOf(raw: string | undefined): Promise<{ id: number; phone: string; name: string } | null> {
      const s = await sessionOf(raw);
      if (!s?.customerId) return null;
      const [c] = await db.select().from(customers).where(eq(customers.id, s.customerId));
      return c ? { id: c.id, phone: c.phone, name: c.name } : null;
    },

    async sendCode(phoneInput: string): Promise<string> {
      const phone = normalizeMobile(phoneInput);
      ensure(phone, 'شماره موبایل را درست وارد کنید (مثل ۰۹۱۲۱۲۳۴۵۶۷)');
      const at = now();
      const [last] = await db.select().from(otpCodes).where(eq(otpCodes.phone, phone));
      const demo = demoLogin?.phone === phone;
      if (last) {
        ensure(
          demo || at.getTime() - last.sentAt.getTime() >= 60_000,
          'کد قبلی تازه فرستاده شده؛ یک دقیقه صبر کنید',
        );
        const sameHour = at.getTime() - last.hourStart.getTime() < 3600_000;
        ensure(!sameHour || last.hourCount < 5, 'تعداد درخواست کد زیاد بوده؛ یک ساعت دیگر امتحان کنید');
      }
      const code = demo && demoLogin ? demoLogin.code : digits(5);
      const values = {
        phone,
        codeHash: sha256(`${phone}:${code}`),
        expiresAt: new Date(at.getTime() + CODE_MINUTES * 60_000),
        attempts: 0,
        sentAt: at,
        hourCount: last && at.getTime() - last.hourStart.getTime() < 3600_000 ? last.hourCount + 1 : 1,
        hourStart: last && at.getTime() - last.hourStart.getTime() < 3600_000 ? last.hourStart : at,
      };
      await db.insert(otpCodes).values(values).onConflictDoUpdate({ target: otpCodes.phone, set: values });
      if (!demo) await sms.code(phone, code);
      return phone;
    },

    /** Registers the demo number as a customer (see MarketDeps.demoLogin), once. */
    async ensureDemoCustomer() {
      if (!demoLogin) return;
      await db
        .insert(customers)
        .values({ phone: demoLogin.phone, name: DEMO_NAME })
        .onConflictDoNothing({ target: customers.phone });
    },

    /**
     * Checks the code and signs in (creating the customer on their first login). Returns a new
     * session token: the one used before login is retired, and its baskets move to the new one.
     */
    async verifyCode(
      session: string,
      phoneInput: string,
      code: string,
    ): Promise<{ id: number; isNew: boolean; token: string }> {
      const phone = normalizeMobile(phoneInput);
      ensure(phone, 'شماره موبایل را درست وارد کنید');
      const s = await sessionOf(session);
      ensure(s, 'نشست شما تمام شده؛ صفحه را دوباره باز کنید');
      const [otp] = await db.select().from(otpCodes).where(eq(otpCodes.phone, phone));
      ensure(otp && otp.expiresAt > now(), 'کد منقضی شده است؛ کد تازه بگیرید');
      // Each try is counted before the code is compared, in one statement: guesses sent at the same
      // moment cannot all read the same count and slip past the limit.
      const [counted] = await db
        .update(otpCodes)
        .set({ attempts: sql`${otpCodes.attempts} + 1` })
        .where(and(eq(otpCodes.phone, phone), lt(otpCodes.attempts, OTP_TRIES)))
        .returning({ codeHash: otpCodes.codeHash });
      ensure(counted, 'تعداد تلاش زیاد بوده؛ کد تازه بگیرید');
      const clean = code.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, '');
      if (!sameSecret(counted.codeHash, sha256(`${phone}:${clean}`))) throw rule('کد درست نیست');
      await db.delete(otpCodes).where(eq(otpCodes.phone, phone));
      let [c] = await db.select().from(customers).where(eq(customers.phone, phone));
      const isNew = !c;
      if (!c) [c] = await db.insert(customers).values({ phone }).returning();
      const fresh = token();
      await db.transaction(async (tx) => {
        await tx.insert(sessions).values({
          tokenHash: sha256(fresh),
          customerId: c!.id,
          expiresAt: new Date(now().getTime() + SESSION_DAYS * 86400_000),
        });
        await tx
          .update(carts)
          .set({ session: cartKey(fresh) })
          .where(eq(carts.session, cartKey(session)));
        await tx.delete(sessions).where(eq(sessions.tokenHash, s.tokenHash));
      });
      return { id: c!.id, isNew, token: fresh };
    },

    async logout(raw: string | undefined) {
      if (raw) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(raw)));
    },

    async setName(customerId: number, name: string) {
      const n = z.string().trim().min(2, 'نام خود را بنویسید').max(60).parse(name);
      await db.update(customers).set({ name: n }).where(eq(customers.id, customerId));
    },

    async addresses(customerId: number) {
      return db
        .select()
        .from(addresses)
        .where(eq(addresses.customerId, customerId))
        .orderBy(desc(addresses.createdAt));
    },

    async removeAddress(customerId: number, id: number) {
      await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.customerId, customerId)));
    },

    // ─── Cart ────────────────────────────────────────────────────────────────────────────────
    async cart(session: string, storeId: number): Promise<Cart> {
      const s = await storeById(db, storeId);
      const store = cardOf(s);
      const lines = await linesOf(db, storeId, await cartItems(db, session, storeId));
      return {
        store,
        lines,
        subtotal: lines.reduce((t, l) => t + l.total, 0),
        count: lines.length,
      };
    },

    /** Carts of this session with something in them, for the header's basket. */
    async carts(session: string): Promise<{ store: StoreCard; count: number; subtotal: number }[]> {
      const list = await db
        .select()
        .from(carts)
        .where(eq(carts.session, cartKey(session)))
        .orderBy(desc(carts.updatedAt));
      const out = [];
      for (const c of list) {
        if (!c.items.length) continue;
        const [s] = await db.select().from(stores).where(eq(stores.id, c.storeId));
        if (s?.status !== 'active') continue;
        const lines = await linesOf(db, s.id, c.items);
        if (lines.length)
          out.push({
            store: cardOf(s),
            count: lines.length,
            subtotal: lines.reduce((t, l) => t + l.total, 0),
          });
      }
      return out;
    },

    /** Sets a line's quantity (0 removes it), kept to the product's steps and stock. */
    async setQty(session: string, storeId: number, ref: string, qty: number): Promise<Cart> {
      await storeById(db, storeId);
      const p = await market.product(storeId, ref);
      const items = (await cartItems(db, session, storeId)).filter((i) => i.ref !== ref);
      const steps = Math.round(Math.max(0, qty) / p.step);
      const wanted = Math.min(steps * p.step, p.stock - (p.stock % p.step));
      if (wanted > 0) {
        ensure(items.length < CART_LINES, 'سبد خرید بیش از ۱۰۰ قلم نمی‌گیرد');
        const at = (await cartItems(db, session, storeId)).findIndex((i) => i.ref === ref);
        items.splice(at < 0 ? items.length : at, 0, { ref, qty: wanted });
      }
      await db
        .insert(carts)
        .values({ session: cartKey(session), storeId, items, updatedAt: now() })
        .onConflictDoUpdate({ target: [carts.session, carts.storeId], set: { items, updatedAt: now() } });
      return market.cart(session, storeId);
    },

    /** Adds one step (the «+» button). */
    async add(session: string, storeId: number, ref: string, delta: 1 | -1): Promise<Cart> {
      const p = await market.product(storeId, ref);
      const current = (await cartItems(db, session, storeId)).find((i) => i.ref === ref)?.qty ?? 0;
      return market.setQty(session, storeId, ref, current + delta * p.step);
    },

    async quote(
      session: string,
      storeId: number,
      input: { area?: string; coupon?: string; customerId: number | null },
    ): Promise<{ cart: Cart; quote: Quote }> {
      const cart = await market.cart(session, storeId);
      return { cart, quote: await quoteOf(db, cart.store, cart.lines, input) };
    },

    // ─── Ordering ────────────────────────────────────────────────────────────────────────────
    /** Places the session's cart as an order; online payment returns the gateway's page. */
    async place(
      session: string,
      customerId: number,
      input: z.input<typeof PlaceInput>,
    ): Promise<{ order: OrderView; payUrl: string | null }> {
      const p = PlaceInput.parse(input);
      const [customer] = await db.select().from(customers).where(eq(customers.id, customerId));
      ensure(customer, 'دوباره وارد شوید');
      const s = await storeById(db, p.storeId);
      const card = cardOf(s);
      ensure(
        p.payMethod === 'online' ? card.payOnline : card.payOnDelivery,
        'این روش پرداخت در این فروشگاه فعال نیست',
      );
      const created = await db.transaction(async (tx) => {
        // One placement per customer at a time, so a code's limits hold for orders sent at once.
        await tx
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.id, customerId))
          .for('update');
        const lines = await linesOf(tx, s.id, await cartItems(tx, session, s.id));
        const q = await quoteOf(tx, card, lines, { area: p.address.area, coupon: p.coupon, customerId });
        ensure(!q.blocker, q.blocker ?? '');
        ensure(!p.coupon || !q.couponError, q.couponError ?? '');
        const id = token(12);
        const number = await nextNumber(tx);
        const [o] = await tx
          .insert(orders)
          .values({
            id,
            number,
            storeId: s.id,
            customerId,
            status: 'unpaid',
            items: lines.map((l) => ({
              ref: l.ref,
              name: l.name,
              unit: l.unit,
              qty: l.qty,
              price: l.price,
              total: l.total,
            })),
            subtotal: q.subtotal,
            discount: q.discount,
            coupon: q.coupon,
            deliveryFee: q.deliveryFee,
            total: q.total,
            customerName: p.name,
            phone: customer.phone,
            address: {
              area: p.address.area,
              line: p.address.line,
              plaque: p.address.plaque,
              unit: p.address.unit,
              note: p.address.note,
            },
            note: p.note,
            payMethod: p.payMethod,
            seq: 0,
            createdAt: now(),
            updatedAt: now(),
          })
          .returning();
        if (q.coupon)
          await tx.insert(couponUses).values({ storeId: s.id, code: q.coupon, customerId, orderId: id });
        await tx.delete(carts).where(and(eq(carts.session, cartKey(session)), eq(carts.storeId, s.id)));
        if (p.name !== customer.name)
          await tx.update(customers).set({ name: p.name }).where(eq(customers.id, customerId));
        if (p.saveAddress) {
          const same = await tx
            .select({ id: addresses.id })
            .from(addresses)
            .where(
              and(
                eq(addresses.customerId, customerId),
                eq(addresses.line, p.address.line),
                eq(addresses.area, p.address.area),
              ),
            );
          if (!same.length) await tx.insert(addresses).values({ customerId, city: card.city, ...p.address });
        }
        const done = p.payMethod === 'on_delivery' ? await announce(tx, o!, s) : null;
        return { o: o!, done };
      });
      created.done?.();
      const payUrl = p.payMethod === 'online' ? await startPayment(created.o, s) : null;
      return { order: await market.order(created.o.id), payUrl };
    },

    /** Pay again for an order left unpaid (the payer closed the bank page). */
    async payAgain(customerId: number, id: string): Promise<string> {
      const o = await market.order(id, customerId);
      ensure(o.payable, 'این سفارش پرداخت شده یا بسته شده است');
      const [row] = await db.select().from(orders).where(eq(orders.id, id));
      return startPayment(row!, await storeById(db, row!.storeId));
    },

    /** The payer is back from the gateway: verify, and the store sees the order. */
    async paymentReturn(id: string, authority: string, status: string): Promise<OrderView> {
      const [o] = await db.select().from(orders).where(eq(orders.id, id));
      if (!o || o.authority !== authority) throw notFound('سفارش');
      if (!awaitsPayment(o) || status !== 'OK') return market.order(id);
      const s = await storeById(db, o.storeId);
      const result = await driverFor(s.profile!.gateway!, base).verify(authority, o.total);
      if (!result.ok) return market.order(id);
      const done = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
        if (!locked || !awaitsPayment(locked)) return null;
        return announce(tx, locked, s, {
          paid: true,
          refId: result.refId,
          cardPan: result.cardPan,
          reason: null,
        });
      });
      done?.();
      return market.order(id);
    },

    async order(id: string, customerId?: number): Promise<OrderView> {
      await expireUnpaid();
      const [r] = await db
        .select({ o: orders, s: stores })
        .from(orders)
        .innerJoin(stores, eq(stores.id, orders.storeId))
        .where(and(eq(orders.id, id), customerId ? eq(orders.customerId, customerId) : undefined));
      if (!r) throw notFound('سفارش');
      return viewOf(r.o, r.s);
    },

    async myOrders(customerId: number): Promise<OrderView[]> {
      await expireUnpaid();
      const r = await db
        .select({ o: orders, s: stores })
        .from(orders)
        .innerJoin(stores, eq(stores.id, orders.storeId))
        .where(eq(orders.customerId, customerId))
        .orderBy(desc(orders.createdAt))
        .limit(100);
      return r.map(({ o, s }) => viewOf(o, s));
    },

    /** The customer cancels before the store accepted. */
    async cancel(customerId: number, id: string): Promise<OrderView> {
      const storeId = await db.transaction(async (tx) => {
        const [o] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.id, id), eq(orders.customerId, customerId)))
          .for('update');
        if (!o) throw notFound('سفارش');
        ensure(
          o.status === 'new' || o.status === 'unpaid',
          'فروشگاه سفارش را پذیرفته؛ برای لغو با فروشگاه تماس بگیرید',
        );
        await tx
          .update(orders)
          .set({
            status: 'cancelled',
            reason: 'لغو به درخواست مشتری',
            doneAt: now(),
            updatedAt: now(),
            // The store hears of it only if it ever saw the order (an unpaid one never reached it).
            ...(o.status === 'new' ? { seq: await nextSeq(tx) } : {}),
          })
          .where(eq(orders.id, id));
        return o.status === 'new' ? o.storeId : null;
      });
      if (storeId) wake(storeId);
      return market.order(id);
    },

    async rate(customerId: number, id: string, rating: number, review: string) {
      const r = z.number().int().min(1).max(5).parse(rating);
      const text = z.string().trim().max(300).parse(review);
      await db.transaction(async (tx) => {
        const [o] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.id, id), eq(orders.customerId, customerId)))
          .for('update');
        if (!o) throw notFound('سفارش');
        ensure(o.status === 'delivered', 'پس از تحویل سفارش می‌توانید امتیاز بدهید');
        ensure(o.rating === null, 'به این سفارش امتیاز داده‌اید');
        await tx
          .update(orders)
          .set({ rating: r, review: text || null })
          .where(eq(orders.id, id));
        await tx
          .update(stores)
          .set({ ratingSum: sql`${stores.ratingSum} + ${r}`, ratingCount: sql`${stores.ratingCount} + 1` })
          .where(eq(stores.id, o.storeId));
      });
    },

    /** Recent reviews of a store, for its page. */
    async reviews(storeId: number) {
      return db
        .select({
          rating: orders.rating,
          review: orders.review,
          name: orders.customerName,
          at: orders.doneAt,
        })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), sql`${orders.rating} is not null`))
        .orderBy(desc(orders.doneAt))
        .limit(10);
    },

    /** Demo only (MARKET_DEMO): every active store counts as heard from just now. */
    async demoKeepAlive() {
      await db.update(stores).set({ seenAt: now() }).where(eq(stores.status, 'active'));
    },

    /** Removes expired sessions and codes (daily). */
    async purge() {
      await db.delete(sessions).where(lt(sessions.expiresAt, now()));
      await db.delete(otpCodes).where(lt(otpCodes.expiresAt, new Date(now().getTime() - 86400_000)));
      await db.delete(carts).where(lt(carts.updatedAt, new Date(now().getTime() - 30 * 86400_000)));
      await db
        .delete(receipts)
        .where(lt(receipts.createdAt, new Date(now().getTime() - RECEIPT_DAYS * 86400_000)));
    },
  };
  return market;
}

export type Market = ReturnType<typeof createMarket>;
export type { StoreRow };

/** Toman text for messages: «۱۲۵٬۰۰۰ تومان». */
export function toman(rial: number): string {
  return `${Math.round(rial / 10).toLocaleString('fa-IR')} تومان`;
}

function sniff(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return 'image/webp';
  return null;
}
