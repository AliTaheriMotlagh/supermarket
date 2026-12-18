import { z } from 'zod';
import { ClubRules } from './loyalty.ts';

/** Store-wide settings. Every field has a default, so `SettingsSchema.parse({})` is a valid config. */
/** The looks a printed document can take (قالب چاپ). */
export const PRINT_TEMPLATES = ['classic', 'modern', 'minimal'] as const;
/** The colours a modern or minimal document can use; dark enough for any printer. */
export const PRINT_ACCENTS = ['blue', 'green', 'teal', 'red', 'purple', 'black'] as const;
export type PrintTemplate = (typeof PRINT_TEMPLATES)[number];
export type PrintAccent = (typeof PRINT_ACCENTS)[number];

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
  /** How receipts and A4/A5 documents print (قالب چاپ); the logo and stamp images are kept apart. */
  print: z
    .object({
      /** Paper of invoices, quotes, purchases and vouchers. */
      paper: z.enum(['a4', 'a5']).default('a4'),
      textSize: z.enum(['small', 'normal', 'large']).default('normal'),
      /** The store's logo at the head of receipts and documents, once one is uploaded. */
      logo: z.boolean().default(true),
      /** The store's stamp image over the seller's signature box, once one is uploaded. */
      stamp: z.boolean().default(true),
      productCode: z.boolean().default(true),
      amountInWords: z.boolean().default(true),
      signatures: z.boolean().default(true),
      /** Printed under every invoice and quote: terms of sale, returns, bank account for payment. */
      terms: z.string().trim().max(600, 'متن پایین فاکتور حداکثر ۶۰۰ حرف است').default(''),
      /** A line under the store's name on receipts: an Instagram page, a website, opening hours. */
      receiptHeader: z.string().trim().max(120, 'متن زیر نام فروشگاه حداکثر ۱۲۰ حرف است').default(''),
      /** The receipt number as a barcode, for a quick return at the register. */
      receiptBarcode: z.boolean().default(true),
      /** Each line's code on the receipt. */
      receiptProductCode: z.boolean().default(false),
      /** One line per item (name, quantity, amount) and no address: a shorter receipt. */
      receiptCompact: z.boolean().default(false),
      /** «سود شما از این خرید» under the total, when the sale had discounts. */
      receiptSavings: z.boolean().default(true),
      /** Each payment method and the change under the total. */
      receiptPayments: z.boolean().default(true),
      /** The look of invoices and other documents: lines and boxes (classic), a coloured head (modern), or few lines (minimal). */
      template: z.enum(PRINT_TEMPLATES).default('classic'),
      /** The colour of a modern or minimal document's title and table head; classic prints in black. */
      accent: z.enum(PRINT_ACCENTS).default('blue'),
      /** The store's name and logo at the side of the title, or centred above it. */
      headerAlign: z.enum(['side', 'center']).default('side'),
      /** The buyer's box on a sales invoice: always, or only when the sale has a customer. */
      buyerBox: z.enum(['always', 'known']).default('always'),
    })
    .prefault({}),
  /** Payment by QR code through an internet payment gateway (درگاه پرداخت شاپرک). */
  gateway: z
    .object({
      provider: z.enum(['none', 'zarinpal', 'simulator']).default('none'),
      /** مرچنت کد: the 36-character code the gateway gave the store. */
      merchantId: z
        .string()
        .trim()
        .regex(
          /^([0-9a-fA-F-]{36})?$/,
          'مرچنت کد ۳۶ حرف و رقم انگلیسی است (مثل xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)',
        )
        .default(''),
      /** The gateway's test environment: nothing is really charged. */
      sandbox: z.boolean().default(false),
      /** The bank account the gateway settles into. */
      bankAccountId: z.number().int().positive().nullable().default(null),
      /** Where the payer lands after paying: a page on the website registered with the gateway. */
      returnUrl: z.union([z.url('نشانی بازگشت نامعتبر است'), z.literal('')]).default(''),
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
      online: z.boolean().default(true),
      club: z.boolean().default(true),
    })
    .prefault({}),
  /** باشگاه مشتریان: points on purchases, levels and gifts (docs/adr/0013). */
  club: ClubRules.prefault({}),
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
  online: {
    label: 'فروشگاه اینترنتی',
    hint: 'فروش در بازار اینترنتی محله با ارسال به خانه، و فرستادن فاکتور با لینک و پیامک.',
  },
  club: {
    label: 'باشگاه مشتریان',
    hint: 'امتیاز برای هر خرید، سطح‌بندی مشتریان، هدیه تولد و پیامک به مشتریان.',
  },
};

/** Pictures a store uploads for its prints (and its page on the marketplace). */
export const STORE_IMAGES = ['logo', 'stamp'] as const;
export type StoreImageKind = (typeof STORE_IMAGES)[number];
/** When each picture last changed (a version for its URL), or null when there is none. */
export type StoreImages = Record<StoreImageKind, string | null>;
/** A picture is stored as sent; the browser shrinks it first. */
export const MAX_STORE_IMAGE_BYTES = 300 * 1024;
export const STORE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/**
 * The first-start steps of a new store, in order (the dashboard's «شروع کار»): store details, a bank
 * account, staff accounts, products, customers or suppliers, opening stock, and a first sale.
 */
export const SETUP_STEPS = ['store', 'bank', 'users', 'products', 'parties', 'stock', 'sale'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export type SetupProgress = Record<SetupStep, boolean>;
