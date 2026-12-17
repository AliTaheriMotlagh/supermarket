/**
 * The marketplace database: its own, apart from any store's. It holds what stores published (a copy;
 * the stores are the source of truth), customers, carts and orders. `npm run market:db:generate`
 * writes a migration from this file.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { MarketCoupon, MarketOrder, MarketProfile, MarketReceipt } from '#contracts/market.ts';

const pk = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = () => bigint({ mode: 'number' });
const money = () => bigint({ mode: 'number' }).notNull().default(0);
const instant = () => timestamp({ withTimezone: true, mode: 'date' });
const now = () => instant().notNull().defaultNow();

/** Every change of an order takes the next value: a store's feed cursor. */
export const orderFeed = pgSequence('order_feed');
/** Order numbers customers and stores read out to each other. */
export const orderNumbers = pgSequence('order_numbers', { startWith: 1001 });

export const stores = pgTable(
  'stores',
  {
    id: pk(),
    /** The address of its page: /s/<slug>. */
    slug: text().notNull().unique(),
    name: text().notNull(),
    city: text().notNull().default(''),
    /** pending: has a connect code, not yet connected; active; suspended by the operator. */
    status: text({ enum: ['pending', 'active', 'suspended'] })
      .notNull()
      .default('pending'),
    /** SHA-256 of the one-time connect code, until it is used. */
    codeHash: text().unique(),
    codeExpiresAt: instant(),
    /** SHA-256 of the store's key; the key itself is shown once, to the store. */
    keyHash: text().unique(),
    featured: boolean().notNull().default(false),
    profile: jsonb().$type<MarketProfile>(),
    /** Last time the store's server called: a store not heard from takes no orders. */
    seenAt: instant(),
    ratingSum: integer().notNull().default(0),
    ratingCount: integer().notNull().default(0),
    createdAt: now(),
    updatedAt: now(),
  },
  (t) => [
    index().on(t.status),
    check('stores_status', sql`${t.status} in ('pending', 'active', 'suspended')`),
  ],
);

/** Pictures, stored once per content: a logo, a cover or a product photo. */
export const photos = pgTable('photos', {
  hash: text().primaryKey(),
  mime: text().notNull(),
  data: text().notNull(),
  createdAt: now(),
});

export const listings = pgTable(
  'listings',
  {
    storeId: ref()
      .notNull()
      .references(() => stores.id),
    ref: text().notNull(),
    name: text().notNull(),
    searchKey: text().notNull(),
    category: text(),
    brand: text(),
    description: text(),
    unit: text().notNull(),
    step: integer().notNull(),
    price: money(),
    listPrice: bigint({ mode: 'number' }),
    stock: bigint({ mode: 'number' }).notNull().default(0),
    barcode: text(),
    photo: text(),
    updatedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.ref] }),
    index().on(t.storeId, t.category),
    check('listings_price', sql`${t.price} > 0`),
  ],
);

export const coupons = pgTable(
  'coupons',
  {
    storeId: ref()
      .notNull()
      .references(() => stores.id),
    code: text().notNull(),
    rule: jsonb().$type<MarketCoupon>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.code] })],
);

export const customers = pgTable('customers', {
  id: pk(),
  /** 09xxxxxxxxx */
  phone: text().notNull().unique(),
  name: text().notNull().default(''),
  createdAt: now(),
});

/** The last code sent to a phone; a new code replaces it. */
export const otpCodes = pgTable('otp_codes', {
  phone: text().primaryKey(),
  codeHash: text().notNull(),
  expiresAt: instant().notNull(),
  attempts: integer().notNull().default(0),
  sentAt: now(),
  /** Codes sent in the current hour, to stop a phone being flooded. */
  hourCount: integer().notNull().default(1),
  hourStart: now(),
});

/** Browser sessions: a cart before login, a customer after; or the operator. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text().primaryKey(),
    customerId: ref().references(() => customers.id),
    operator: boolean().notNull().default(false),
    expiresAt: instant().notNull(),
    createdAt: now(),
  },
  (t) => [index().on(t.expiresAt)],
);

export const addresses = pgTable(
  'addresses',
  {
    id: pk(),
    customerId: ref()
      .notNull()
      .references(() => customers.id),
    title: text().notNull().default(''),
    city: text().notNull(),
    area: text().notNull(),
    line: text().notNull(),
    plaque: text().notNull().default(''),
    unit: text().notNull().default(''),
    note: text().notNull().default(''),
    createdAt: now(),
  },
  (t) => [index().on(t.customerId)],
);

/** One cart per browser and store, as on the shop's shelf: an order comes from one store. */
export const carts = pgTable(
  'carts',
  {
    session: text().notNull(),
    storeId: ref()
      .notNull()
      .references(() => stores.id),
    items: jsonb().$type<{ ref: string; qty: number }[]>().notNull(),
    updatedAt: now(),
  },
  (t) => [primaryKey({ columns: [t.session, t.storeId] })],
);

export const ORDER_STATES = [
  'unpaid',
  'new',
  'accepted',
  'sending',
  'delivered',
  'rejected',
  'cancelled',
] as const;
export type OrderState = (typeof ORDER_STATES)[number];

export const orders = pgTable(
  'orders',
  {
    /** Unguessable: the order page's address. */
    id: text().primaryKey(),
    number: integer().notNull().unique(),
    storeId: ref()
      .notNull()
      .references(() => stores.id),
    customerId: ref()
      .notNull()
      .references(() => customers.id),
    /** unpaid: waiting for the gateway, unseen by the store; then the protocol's statuses. */
    status: text({ enum: ORDER_STATES }).notNull(),
    items: jsonb().$type<MarketOrder['items']>().notNull(),
    subtotal: money(),
    discount: money(),
    coupon: text(),
    deliveryFee: money(),
    total: money(),
    customerName: text().notNull(),
    phone: text().notNull(),
    address: jsonb().$type<MarketOrder['address']>().notNull(),
    note: text().notNull().default(''),
    payMethod: text({ enum: ['online', 'on_delivery'] }).notNull(),
    paid: boolean().notNull().default(false),
    authority: text().unique(),
    refId: text(),
    cardPan: text(),
    minutes: integer(),
    reason: text(),
    rating: integer(),
    review: text(),
    /** Feed position: the store fetches orders changed after the last one it saw. */
    seq: bigint({ mode: 'number' }).notNull(),
    createdAt: now(),
    placedAt: instant(),
    acceptedAt: instant(),
    sentAt: instant(),
    doneAt: instant(),
    updatedAt: now(),
  },
  (t) => [
    index().on(t.storeId, t.seq),
    index().on(t.customerId),
    index().on(t.status),
    check('orders_total', sql`${t.total} >= 0`),
    check('orders_rating', sql`${t.rating} is null or ${t.rating} between 1 and 5`),
  ],
);

/** A customer's use of a discount code, counted against its per-customer limit. */
export const couponUses = pgTable(
  'coupon_uses',
  {
    storeId: ref().notNull(),
    code: text().notNull(),
    customerId: ref()
      .notNull()
      .references(() => customers.id),
    orderId: text()
      .notNull()
      .references(() => orders.id),
  },
  (t) => [uniqueIndex().on(t.orderId), index().on(t.storeId, t.code, t.customerId)],
);

/**
 * A sale's receipt a store put here for its buyer (فاکتور آنلاین): shown at /r/<token> to whoever has
 * the link, never listed or indexed. The token is the store's random secret; the store may replace
 * or withdraw the receipt.
 */
export const receipts = pgTable(
  'receipts',
  {
    token: text().primaryKey(),
    storeId: ref()
      .notNull()
      .references(() => stores.id),
    doc: jsonb().$type<Omit<MarketReceipt, 'sms'>>().notNull(),
    /** The last number it was texted to, and when (a store's daily texts are limited). */
    smsTo: text(),
    smsAt: instant(),
    views: integer().notNull().default(0),
    createdAt: now(),
    updatedAt: now(),
  },
  (t) => [index().on(t.storeId, t.smsAt), index().on(t.createdAt)],
);
