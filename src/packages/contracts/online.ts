import { z } from 'zod';
import { id, optionalId, rial } from './common.ts';
import {
  MARKET_ORDER_STATUS,
  MarketArea,
  MarketCoupon,
  MarketHours,
  type MarketOrder,
  type MarketOrderStatus,
} from './market.ts';

/**
 * فروشگاه اینترنتی: this store on a marketplace (docs/adr/0012). The owner connects once with the
 * operator's code, chooses what to sell online, and answers orders; delivered orders become invoices.
 */
export const OnlineConfig = z.object({
  tagline: z.string().trim().max(80).default(''),
  about: z.string().trim().max(1000).default(''),
  phone: z.string().trim().max(20).default(''),
  city: z.string().trim().max(40).default(''),
  address: z.string().trim().max(200).default(''),
  /** Taking orders: off closes the shop on the marketplace at once (e.g. a busy hour). */
  open: z.boolean().default(true),
  hours: z.array(MarketHours).max(21).default([]),
  areas: z.array(MarketArea).max(200).default([]),
  minOrder: rial.default(0),
  freeDeliveryFrom: rial.nullable().default(null),
  payOnline: z.boolean().default(false),
  payOnDelivery: z.boolean().default(true),
  /** Stock is published from, and invoices are issued from, this warehouse. */
  warehouseId: optionalId,
  /** Money paid at the door goes into this cash box. */
  cashBoxId: optionalId,
  /** Units kept back from the shelf count, so the last one on the shelf is not sold twice. */
  reserve: z.number().int().min(0).max(1000).default(0),
  coupons: z.array(MarketCoupon).max(200).default([]),
});
export type OnlineConfig = z.infer<typeof OnlineConfig>;

export const OnlineConnectInput = z.object({
  url: z
    .string()
    .trim()
    .pipe(
      z.url({ protocol: /^https?$/, error: 'نشانی بازار را کامل بنویسید، مثل https://bazar.example.ir' }),
    ),
  code: z.string().trim().min(6, 'کد اتصال را کامل وارد کنید').max(40),
});

export type OnlineStatus = {
  connected: boolean;
  marketUrl: string | null;
  storeUrl: string | null;
  lastSyncAt: string | null;
  /** The last sync failed with this (Persian) message; null when fine. */
  lastError: string | null;
  published: number;
  /** Orders waiting for an answer. */
  waiting: number;
  /** What still keeps the shop from taking orders, in Persian; empty when it can. */
  missing: string[];
  config: OnlineConfig;
  hasCover: boolean;
};

export const OnlineProductQuery = z.object({
  q: z.string().trim().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  only: z.enum(['all', 'published', 'unpublished', 'out']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type OnlineProduct = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  unit: string;
  price: number;
  /** Thousandths in the online warehouse. */
  stock: number;
  published: boolean;
  description: string | null;
  hasPhoto: boolean;
  /** The marketplace holds what we last sent. */
  synced: boolean;
};

export const OnlinePublishInput = z.object({
  productIds: z.array(id).max(5000).default([]),
  /** Or every active product of these categories. */
  categoryIds: z.array(id).max(500).default([]),
  published: z.boolean(),
});

export const OnlineProductInput = z.object({ description: z.string().trim().max(1000).nullable() });

export const ONLINE_ORDER_STATUS = MARKET_ORDER_STATUS;
export type OnlineOrder = MarketOrder & {
  receivedAt: string;
  /** The sales invoice this delivered order became. */
  saleId: number | null;
  saleNumber: number | null;
};

export const OnlineOrderQuery = z.object({
  status: z.enum(['active', 'done', 'all']).default('active'),
  page: z.coerce.number().int().min(1).default(1),
});

export const OnlineDecisionInput = z
  .object({
    status: z.enum(['accepted', 'sending', 'delivered', 'rejected']),
    reason: z.string().trim().max(200).optional(),
    minutes: z.number().int().min(5).max(240).optional(),
  })
  .refine((u) => u.status !== 'rejected' || Boolean(u.reason), {
    message: 'دلیل رد سفارش را بنویسید؛ مشتری آن را می‌بیند',
    path: ['reason'],
  });

export const REJECT_REASONS = [
  'بعضی کالاها تمام شده است',
  'به این نشانی ارسال نداریم',
  'فروشگاه فعلاً سفارش نمی‌گیرد',
] as const;

export const isActiveOrder = (s: MarketOrderStatus) => s === 'new' || s === 'accepted' || s === 'sending';

/** A sale sent to its buyer as a link (فاکتور آنلاین). */
export const ShareReceiptInput = z.object({
  saleId: id,
  /** Send the link by SMS to this mobile; omit to only make the link. */
  mobile: z.string().trim().max(20).optional(),
});
export type SharedReceipt = {
  url: string;
  /** The last mobile the link was texted to, and when. */
  sentTo: string | null;
  sentAt: string | null;
  /** Why the text just asked for did not go (the link still works); null when it went or none was asked. */
  smsError?: string | null;
};
