import { z } from 'zod';
import { id, isoDate, rial } from './common.ts';

/**
 * باشگاه مشتریان: customers earn points on what they buy and spend them at the register. Points are
 * worth money only when spent, and then the store pays that part of the receipt from its marketing
 * cost (docs/adr/0013): prices, VAT and the receipt's total stay as they are.
 */
export const ClubTier = z.object({
  name: z.string().trim().min(1).max(30),
  /** Spent in the last 12 months to reach this level (Rial). */
  minSpend: rial,
  /** Points earned, in percent of the base rate (100 = the base rate). */
  earnPercent: z.number().int().min(100).max(500),
});
export type ClubTier = z.infer<typeof ClubTier>;

export const ClubRules = z
  .object({
    enabled: z.boolean().default(false),
    /** Rial of purchase for one point. */
    spendPerPoint: z.number().int().min(1000, 'مبلغ هر امتیاز دست‌کم ۱۰۰ تومان است').default(100_000),
    /** What one point is worth when spent (Rial). */
    pointValue: z.number().int().min(10).default(1_000),
    /** Fewest points spent at once. */
    minRedeem: z.number().int().min(0).default(100),
    /** Points pay at most this share of a receipt. */
    maxRedeemPercent: z.number().int().min(1).max(100).default(50),
    /** Points not spent expire after this many months; 0: never. */
    expiryMonths: z.number().int().min(0).max(60).default(12),
    welcomePoints: z.number().int().min(0).max(100_000).default(0),
    birthdayPoints: z.number().int().min(0).max(100_000).default(0),
    tiers: z
      .array(ClubTier)
      .min(1)
      .max(6)
      .default([
        { name: 'برنزی', minSpend: 0, earnPercent: 100 },
        { name: 'نقره‌ای', minSpend: 50_000_000, earnPercent: 125 },
        { name: 'طلایی', minSpend: 200_000_000, earnPercent: 150 },
      ]),
    /** After each purchase, text the member the points earned and the balance. */
    smsAfterPurchase: z.boolean().default(false),
  })
  .refine((r) => r.tiers[0]?.minSpend === 0, {
    message: 'سطح اول باید از صفر شروع شود',
    path: ['tiers'],
  });
export type ClubRules = z.infer<typeof ClubRules>;

/** The level a customer stands at for what they spent in the last 12 months. */
export function tierOf(rules: Pick<ClubRules, 'tiers'>, spend12m: number): ClubTier {
  const sorted = [...rules.tiers].sort((a, b) => a.minSpend - b.minSpend);
  let tier = sorted[0]!;
  for (const t of sorted) if (spend12m >= t.minSpend) tier = t;
  return tier;
}

/** Points a purchase of `amount` Rial earns at `tier`; whole points only, never negative. */
export function pointsFor(
  rules: Pick<ClubRules, 'spendPerPoint'>,
  tier: Pick<ClubTier, 'earnPercent'>,
  amount: number,
) {
  if (amount <= 0) return 0;
  return Math.floor((amount * tier.earnPercent) / (rules.spendPerPoint * 100));
}

/**
 * The most a member may pay with points on a receipt of `total` Rial: no more than their balance,
 * the rule's share of the receipt, in whole points; zero below the minimum.
 */
export function redeemable(
  rules: Pick<ClubRules, 'pointValue' | 'minRedeem' | 'maxRedeemPercent'>,
  balance: number,
  total: number,
): { points: number; amount: number } {
  const byShare = Math.floor((total * rules.maxRedeemPercent) / 100 / rules.pointValue);
  const points = Math.max(0, Math.min(balance, byShare));
  if (points < Math.max(1, rules.minRedeem)) return { points: 0, amount: 0 };
  return { points, amount: points * rules.pointValue };
}

export const CLUB_SEGMENTS = {
  all: 'همه اعضا',
  new: 'تازه‌واردها (۳۰ روز اخیر)',
  loyal: 'وفادارها (۴ خرید یا بیشتر در ۹۰ روز)',
  slipping: 'در خطر رفتن (۴۵ تا ۱۲۰ روز بی‌خرید)',
  asleep: 'خواب (بیش از ۱۲۰ روز بی‌خرید)',
  birthday: 'تولد این ماه',
  top: 'بالاترین سطح',
} as const;
export type ClubSegment = keyof typeof CLUB_SEGMENTS;

export type ClubMember = {
  partyId: number;
  code: string;
  name: string;
  mobile: string | null;
  tier: string;
  points: number;
  /** Spent in the last 12 months (Rial). */
  spend12m: number;
  purchases12m: number;
  lastPurchaseAt: string | null;
  joinedAt: string;
  /** Jalali month and day, «MM-DD», or null. */
  birthday: string | null;
  smsOptOut: boolean;
};

export const POINT_KINDS = {
  earn: 'خرید',
  redeem: 'خرج در خرید',
  refund: 'برگشت امتیاز خرج‌شده (مرجوعی)',
  reverse: 'کسر امتیاز خرید مرجوعی',
  expire: 'انقضا',
  adjust: 'اصلاح دستی',
  welcome: 'هدیه عضویت',
  birthday: 'هدیه تولد',
} as const;
export type PointKind = keyof typeof POINT_KINDS;

export type PointsEntry = {
  id: number;
  kind: PointKind;
  points: number;
  /** Rial the points paid or gave back (spending and returns). */
  amount: number;
  saleId: number | null;
  saleNumber: number | null;
  note: string | null;
  at: string;
  expiresOn: string | null;
};

export type ClubMemberDetail = ClubMember & {
  history: PointsEntry[];
  nextTier: { name: string; left: number } | null;
};

/** A member at the register: who, their level and what they can spend now. */
export type ClubCard = {
  partyId: number;
  name: string;
  mobile: string | null;
  tier: string;
  earnPercent: number;
  points: number;
};

export const ClubMemberQuery = z.object({
  q: z.string().trim().optional(),
  segment: z.enum(Object.keys(CLUB_SEGMENTS) as [ClubSegment, ...ClubSegment[]]).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const birthday = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'روز تولد را درست وارد کنید')
  .nullable()
  .default(null);

/** Joining: an existing customer by id, or a new one by name and mobile (at the register, in seconds). */
export const JoinInput = z.union([
  z.object({ partyId: id, birthday }),
  z.object({
    name: z.string().trim().min(2, 'نام مشتری را بنویسید').max(100),
    mobile: z.string().trim().min(10, 'شماره موبایل را درست وارد کنید').max(20),
    birthday,
  }),
]);

export const MemberUpdate = z.object({ birthday, smsOptOut: z.boolean().default(false) });

export const AdjustInput = z.object({
  points: z
    .number()
    .int()
    .refine((n) => n !== 0, 'تعداد امتیاز صفر است'),
  note: z.string().trim().min(3, 'دلیل را بنویسید').max(200),
});

export type ClubSummary = {
  members: number;
  /** Members who bought in the last 30 days. */
  active30: number;
  joined30: number;
  points: number;
  /** What the points not yet spent are worth (Rial): the store's promise to its customers. */
  pointsValue: number;
  earned30: number;
  redeemed30: number;
  redeemedValue30: number;
  /** Share of sales (Rial) made by members in the last 30 days, in percent. */
  memberShare30: number;
  byTier: { name: string; members: number }[];
  segments: Record<ClubSegment, number>;
};

// ─── SMS to customers ──────────────────────────────────────────────────────────────────────────
export const SMS_PROVIDERS = { none: 'بدون پیامک', kavenegar: 'کاوه‌نگار' } as const;

export const SmsPanelInput = z.object({
  provider: z.enum(['none', 'kavenegar']),
  /** Kept as is when omitted (the screen shows only its last characters). */
  apiKey: z.string().trim().max(200).optional(),
  /** The sending line, e.g. 10004346. */
  sender: z.string().trim().max(20).default(''),
});
export type SmsPanel = { provider: keyof typeof SMS_PROVIDERS; apiKeyHint: string | null; sender: string };

/** The word in a text that becomes each member's first name. */
export const NAME_TOKEN = '{نام}';

/** Iranian advertising texts end with the opt-out word, by the rules of the regulator. */
export const OPT_OUT = 'لغو۱۱';

export const CampaignInput = z.object({
  segment: z.enum(Object.keys(CLUB_SEGMENTS) as [ClubSegment, ...ClubSegment[]]),
  /** «{نام}» becomes each member's first name. */
  text: z.string().trim().min(5, 'متن پیامک کوتاه است').max(600),
  /** Send to this mobile only, to see the text on a phone first. */
  testTo: z.string().trim().max(20).optional(),
});

export type Campaign = {
  id: number;
  segment: ClubSegment;
  text: string;
  recipients: number;
  sent: number;
  failed: number;
  at: string;
  by: string | null;
};

/** How many SMS parts a Persian text takes (70 characters for one, 67 for each of several). */
export const smsParts = (text: string) => (text.length <= 70 ? 1 : Math.ceil(text.length / 67));

export const CampaignQuery = z.object({ page: z.coerce.number().int().min(1).default(1) });

export const ClubHistoryQuery = z.object({ from: isoDate.optional() });
