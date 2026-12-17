import { z } from 'zod';

/** Store-wide settings. Every field has a default, so `SettingsSchema.parse({})` is a valid config. */
export const SettingsSchema = z.object({
  store: z
    .object({
      name: z.string().trim().default('فروشگاه من'),
      legalName: z.string().trim().default(''),
      economicCode: z.string().trim().default(''),
      nationalId: z.string().trim().default(''),
      registrationNo: z.string().trim().default(''),
      postalCode: z.string().trim().default(''),
      phone: z.string().trim().default(''),
      address: z.string().trim().default(''),
      receiptFooter: z.string().trim().default('از خرید شما سپاسگزاریم'),
    })
    .prefault({}),
  tax: z
    .object({
      /** Value added tax (مالیات بر ارزش افزوده) in basis points: 1000 = 10%. */
      vatRateBp: z.number().int().min(0).max(10_000).default(1_000),
    })
    .prefault({}),
  pos: z
    .object({
      /** Cash rounding of receipt totals, in Rial (1000 Rial = 100 Toman). */
      roundingStep: z
        .number()
        .int()
        .min(1, 'پایه گرد کردن را وارد کنید')
        .max(100_000, 'پایه گرد کردن حداکثر ۱۰,۰۰۰ تومان است')
        .default(1_000),
      roundingMode: z.enum(['none', 'down', 'up', 'nearest']).default('down'),
      allowNegativeStock: z.boolean().default(true),
      /** Most a register receipt may be discounted (line and invoice discounts together), basis points of its amount; 10000 = no cap. */
      maxDiscountBp: z
        .number()
        .int()
        .min(0, 'سقف تخفیف نمی‌تواند منفی باشد')
        .max(10_000, 'سقف تخفیف حداکثر ۱۰۰٪ است')
        .default(10_000),
      printReceipt: z.boolean().default(true),
      receiptWidthMm: z.union([z.literal(58), z.literal(80)]).default(80),
    })
    .prefault({}),
  scale: z
    .object({
      prefixes: z
        .array(z.string().regex(/^2\d$/))
        .default(['21', '22', '23', '24', '25', '26', '27', '28', '29']),
      itemDigits: z.number().int().min(3).max(6).default(5),
      valueDigits: z.number().int().min(4).max(6).default(5),
      valueKind: z.enum(['weight', 'price']).default('weight'),
      priceUnit: z.enum(['rial', 'toman']).default('toman'),
    })
    .prefault({}),
  barcode: z
    .object({
      internalPrefix: z
        .string()
        .regex(/^2\d{1,3}$/)
        .default('200'),
    })
    .prefault({}),
  /** Electronic invoices to سامانه مؤدیان. The signing key and certificate are files on the server. */
  moadian: z
    .object({
      enabled: z.boolean().default(false),
      /** شناسه یکتای حافظه مالیاتی, e.g. A11216. */
      memoryId: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^([A-Z0-9]{6})?$/, 'شناسه یکتای حافظه مالیاتی ۶ حرف یا رقم انگلیسی است')
        .default(''),
      /** Sales from this date on are sent; earlier ones are not. */
      startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .default(null),
    })
    .prefault({}),
  /** Parts of the program a store can switch off to keep its screens simple; their data stays. */
  features: z
    .object({
      staff: z.boolean().default(true),
      wholesale: z.boolean().default(true),
      visitors: z.boolean().default(true),
      cheques: z.boolean().default(true),
      credit: z.boolean().default(true),
    })
    .prefault({}),
  /** A demo store: the login page offers one-tap sign-in as each demo user, and every screen says so. */
  demo: z.boolean().default(false),
  /** Overrides of the default account code per posting role, e.g. { "sales": "60101" }. */
  accounts: z.record(z.string(), z.string()).default({}),
});

export type Settings = z.infer<typeof SettingsSchema>;
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

export type Feature = keyof Settings['features'];
export type Features = Settings['features'];

/** Each switchable part of the program, as the settings page and the setup wizard name it. */
export const FEATURES: Record<Feature, { label: string; hint: string }> = {
  staff: {
    label: 'چند نفر با برنامه کار می‌کنند',
    hint: 'کاربران و نقش‌ها و رویدادنگاری. برای فروشگاهی که یک نفر می‌گرداند خاموش کنید.',
  },
  wholesale: {
    label: 'فاکتور فروش عمده',
    hint: 'فروش به مغازه‌ها و رستوران‌ها با فاکتور رسمی، نقد یا به حساب مشتری.',
  },
  visitors: {
    label: 'ویزیتورها',
    hint: 'ثبت سفارش مشتری با گوشی ویزیتور، و کمیسیون فروش هر ویزیتور.',
  },
  cheques: {
    label: 'چک',
    hint: 'دریافت و پرداخت با چک صیادی، با سررسید و وصول و برگشت.',
  },
  credit: {
    label: 'فروش نسیه در صندوق',
    hint: 'صندوقدار می‌تواند مبلغ را به حساب مشتری بگذارد.',
  },
};

/**
 * The first-start steps of a new store, in order (the dashboard's «شروع کار»): store details, a bank
 * account, staff accounts, products, customers or suppliers, opening stock, and a first sale.
 */
export const SETUP_STEPS = ['store', 'bank', 'users', 'products', 'parties', 'stock', 'sale'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export type SetupProgress = Record<SetupStep, boolean>;
