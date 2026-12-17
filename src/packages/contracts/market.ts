import { z } from 'zod';
import { positiveRial, rial } from './common.ts';

/**
 * The marketplace protocol (بازار اینترنتی): what a store sends to the marketplace and what it gets
 * back. The store always calls the marketplace (it sits behind the shop's router and has no public
 * address); the marketplace never calls the store. Both sides validate with these schemas, so a
 * change here is a change of protocol: add fields as optional, and raise MARKET_PROTOCOL when a
 * store on the old shape could no longer be understood.
 */
export const MARKET_PROTOCOL = 1;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ساعت را به شکل ۰۹:۳۰ بنویسید');
const shortText = (max: number) => z.string().trim().max(max);
const hash = z
  .string()
  .regex(/^[a-f0-9]{16,64}$/)
  .nullable();

/** One delivery area (محله) the store sends to, with its fee and usual time. */
export const MarketArea = z.object({
  name: z.string().trim().min(1, 'نام محله الزامی است').max(60),
  fee: rial,
  minutes: z.number().int().min(5).max(240).default(45),
});
export type MarketArea = z.infer<typeof MarketArea>;

/** Opening hours of one day of the week (0 = Saturday … 6 = Friday, as Iranian calendars run). */
export const MarketHours = z.object({ day: z.number().int().min(0).max(6), from: hhmm, to: hhmm });
export type MarketHours = z.infer<typeof MarketHours>;

export const WEEK_DAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] as const;

/** The store's public page: who it is, where it delivers, when and how customers pay. */
export const MarketProfile = z.object({
  name: z.string().trim().min(1).max(100),
  tagline: shortText(80).default(''),
  about: shortText(1000).default(''),
  phone: shortText(20).default(''),
  city: z.string().trim().min(1, 'شهر الزامی است').max(40),
  address: shortText(200).default(''),
  /** Taking orders now; off closes the shop on the marketplace at once. */
  open: z.boolean(),
  hours: z.array(MarketHours).max(21).default([]),
  areas: z.array(MarketArea).min(1, 'حداقل یک محله برای ارسال لازم است').max(200),
  minOrder: rial.default(0),
  /** Orders from this amount up are delivered free; null = never. */
  freeDeliveryFrom: rial.nullable().default(null),
  payOnline: z.boolean(),
  payOnDelivery: z.boolean(),
  /** The store's own gateway: customers pay the store directly, the marketplace never holds money. */
  gateway: z
    .object({
      provider: z.enum(['zarinpal', 'simulator']),
      merchantId: z.string().max(36),
      sandbox: z.boolean(),
    })
    .nullable(),
  logo: hash.default(null),
  cover: hash.default(null),
});
export type MarketProfile = z.infer<typeof MarketProfile>;

/** One product as customers see it. Quantities are thousandths of `unit`, like everywhere else. */
export const MarketListing = z.object({
  ref: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  category: shortText(100).nullable(),
  brand: shortText(100).nullable(),
  description: shortText(1000).nullable(),
  unit: z.string().trim().min(1).max(40),
  /** What one tap of «+» adds: 1000 for pieces, 250 for a quarter kilo. */
  step: z.number().int().min(1).max(1_000_000),
  /** Per whole unit, VAT included. */
  price: positiveRial,
  /** The crossed-out price, shown when it is higher than `price`. */
  listPrice: rial.nullable(),
  /** Thousandths a customer may order now; 0 = out of stock. */
  stock: z.number().int().min(0),
  barcode: shortText(40).nullable(),
  photo: hash,
});
export type MarketListing = z.infer<typeof MarketListing>;

export const MarketListingBatch = z.object({
  upsert: z.array(MarketListing).max(500).default([]),
  remove: z.array(z.string().min(1).max(40)).max(5000).default([]),
});

/** A discount code the store hands out (کد تخفیف). The store pays for it: it is its own price. */
export const MarketCoupon = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{3,20}$/, 'کد تخفیف فقط حروف انگلیسی و عدد، ۳ تا ۲۰ نویسه'),
    kind: z.enum(['percent', 'amount', 'delivery']),
    /** Percent (1–100) or Rial; ignored for free delivery. */
    value: z.number().int().min(0).max(1_000_000_000),
    maxDiscount: rial.nullable().default(null),
    minOrder: rial.default(0),
    firstOrderOnly: z.boolean().default(false),
    /** Each customer may use it this many times. */
    perCustomer: z.number().int().min(1).max(100).default(1),
    endsOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .default(null),
    active: z.boolean().default(true),
  })
  .refine((c) => c.kind !== 'percent' || (c.value >= 1 && c.value <= 100), {
    message: 'درصد تخفیف باید بین ۱ و ۱۰۰ باشد',
    path: ['value'],
  });
export type MarketCoupon = z.infer<typeof MarketCoupon>;
export const MarketCoupons = z.object({ coupons: z.array(MarketCoupon).max(200) });

export const MARKET_ORDER_STATUS = {
  new: 'در انتظار تأیید فروشگاه',
  accepted: 'در حال آماده‌سازی',
  sending: 'ارسال شد',
  delivered: 'تحویل شد',
  rejected: 'رد شد',
  cancelled: 'لغو شد',
} as const;
export type MarketOrderStatus = keyof typeof MARKET_ORDER_STATUS;

/** The moves a store may make; a customer may only cancel a `new` order. */
const MOVES: Record<MarketOrderStatus, MarketOrderStatus[]> = {
  new: ['accepted', 'rejected', 'cancelled'],
  accepted: ['sending', 'rejected'],
  sending: ['delivered'],
  delivered: [],
  rejected: [],
  cancelled: [],
};
export const canMove = (from: MarketOrderStatus, to: MarketOrderStatus) => MOVES[from].includes(to);
export const isFinished = (s: MarketOrderStatus) => MOVES[s].length === 0;

export const PAY_METHODS = { online: 'پرداخت اینترنتی', on_delivery: 'پرداخت در محل' } as const;
export type PayMethod = keyof typeof PAY_METHODS;

export type MarketOrder = {
  id: string;
  number: string;
  status: MarketOrderStatus;
  placedAt: string;
  updatedAt: string;
  /** Minutes the store said it needs, once accepted. */
  minutes: number | null;
  reason: string | null;
  customer: { name: string; phone: string };
  address: { area: string; line: string; plaque: string; unit: string; note: string };
  items: { ref: string; name: string; unit: string; qty: number; price: number; total: number }[];
  subtotal: number;
  discount: number;
  coupon: string | null;
  deliveryFee: number;
  total: number;
  payment: { method: PayMethod; paid: boolean; refId: string | null; cardPan: string | null };
  note: string;
};

/** What the store says about an order. */
export const MarketOrderUpdate = z
  .object({
    status: z.enum(['accepted', 'sending', 'delivered', 'rejected']),
    reason: z.string().trim().max(200).optional(),
    minutes: z.number().int().min(5).max(240).optional(),
  })
  .refine((u) => u.status !== 'rejected' || Boolean(u.reason), {
    message: 'دلیل رد سفارش را بنویسید؛ مشتری آن را می‌بیند',
    path: ['reason'],
  });
export type MarketOrderUpdate = z.infer<typeof MarketOrderUpdate>;

/** Orders changed after `cursor`, oldest first; send the returned cursor next time. */
export type MarketOrderFeed = { orders: MarketOrder[]; cursor: number };

/** Exchanging the one-time connect code the marketplace operator gave the store owner. */
export const MarketConnectInput = z.object({ code: z.string().trim().min(6).max(40) });
export type MarketConnection = { storeId: number; slug: string; key: string; market: string; url: string };

/** The store's page address on the marketplace. */
export const MAX_MARKET_PHOTO_BYTES = 400 * 1024;

/**
 * A receipt or invoice the store hands its buyer as a link (فاکتور آنلاین): what the paper says, kept
 * on the marketplace at an unguessable address, and sent by SMS when the store asks.
 */
export const MarketReceipt = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  kind: z.enum(['sale', 'return']),
  /** «رسید ۱۲۴» or «فاکتور ۵۸». */
  title: z.string().trim().min(1).max(60),
  at: z.string().datetime(),
  store: z.object({
    name: z.string().trim().min(1).max(100),
    phone: shortText(30).default(''),
    address: shortText(200).default(''),
    economicCode: shortText(20).default(''),
    nationalId: shortText(20).default(''),
  }),
  customer: z.string().trim().max(100).nullable().default(null),
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        qty: z.number().int(),
        unit: z.string().trim().max(40),
        unitPrice: rial,
        discount: rial.default(0),
        total: z.number().int(),
      }),
    )
    .min(1)
    .max(500),
  subtotal: z.number().int(),
  discount: rial.default(0),
  vat: rial.default(0),
  total: z.number().int(),
  payments: z
    .array(z.object({ label: z.string().max(40), amount: z.number().int() }))
    .max(10)
    .default([]),
  /** شماره منحصربه‌فرد مالیاتی, once the tax system has it. */
  taxId: shortText(40).nullable().default(null),
  note: shortText(300).default(''),
  /** Send the link to this mobile by SMS. */
  sms: z.string().max(20).nullable().default(null),
});
export type MarketReceipt = z.infer<typeof MarketReceipt>;
