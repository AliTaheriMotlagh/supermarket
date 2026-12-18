import { z } from 'zod';
import { toEnDigits } from '#iran/text.ts';
import { isValidLegalId, isValidNationalCode, isValidPostalCode, normalizeMobile } from '#iran/validators.ts';
import {
  DateRangeQuery,
  ListQuery,
  optionalId,
  optionalText,
  queryId,
  requiredText,
  rial,
} from './common.ts';

export const PartyInput = z
  .object({
    kind: z.enum(['person', 'company']).default('person'),
    name: requiredText('نام'),
    code: z.string().trim().max(20).optional(),
    isCustomer: z.boolean().default(false),
    isSupplier: z.boolean().default(false),
    isVisitor: z.boolean().default(false),
    /** کد ملی for people, شناسه ملی for companies. */
    nationalId: optionalText,
    economicCode: optionalText,
    mobile: optionalText,
    phone: optionalText,
    address: optionalText,
    postalCode: optionalText,
    /** Maximum credit (نسیه) balance; null = unlimited, 0 = cash only. */
    creditLimit: rial.nullable().optional(),
    /** Visitor responsible for this customer. */
    visitorId: optionalId,
    /** Visitor commission in basis points (250 = 2.5%). */
    commissionBp: z.number().int().min(0).max(10_000).default(0),
    note: optionalText,
    isActive: z.boolean().default(true),
  })
  .superRefine((p, ctx) => {
    if (!p.isCustomer && !p.isSupplier && !p.isVisitor)
      ctx.addIssue({
        code: 'custom',
        path: ['isCustomer'],
        message: 'حداقل یک نقش (مشتری، تأمین‌کننده یا ویزیتور) را انتخاب کنید',
      });
    if (p.nationalId) {
      const ok = p.kind === 'person' ? isValidNationalCode(p.nationalId) : isValidLegalId(p.nationalId);
      if (!ok)
        ctx.addIssue({
          code: 'custom',
          path: ['nationalId'],
          message: p.kind === 'person' ? 'کد ملی نامعتبر است' : 'شناسه ملی نامعتبر است',
        });
    }
    if (p.mobile && !normalizeMobile(p.mobile))
      ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'شماره موبایل نامعتبر است' });
    if (p.economicCode && !/^\d{10,14}$/.test(toEnDigits(p.economicCode).replace(/[\s-]/g, '')))
      ctx.addIssue({ code: 'custom', path: ['economicCode'], message: 'کد اقتصادی ۱۰ تا ۱۴ رقم است' });
    if (p.postalCode && !isValidPostalCode(p.postalCode))
      ctx.addIssue({ code: 'custom', path: ['postalCode'], message: 'کد پستی ۱۰ رقمی است' });
  });
export type PartyInput = z.infer<typeof PartyInput>;

export const PartyQuery = ListQuery.extend({
  role: z.enum(['customer', 'supplier', 'visitor']).optional(),
  visitorId: queryId,
  status: z.enum(['all', 'active', 'inactive']).default('active'),
});

export const StatementQuery = DateRangeQuery.extend({ fiscalYearId: queryId });

/** A party as a picker lists it: who it is and which roles it has. */
export type PartyOption = {
  id: number;
  name: string;
  code: string;
  mobile: string | null;
  isCustomer: boolean;
  isSupplier: boolean;
  isVisitor: boolean;
};

/** A party's two sides apart, in Rial: what they owe the store, what the store owes them, and how much
 * of the two can be set against each other (تهاتر). */
export type PartySides = { receivable: number; payable: number; offsettable: number };

export type Party = {
  id: number;
  code: string;
  kind: 'person' | 'company';
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
  isVisitor: boolean;
  nationalId: string | null;
  economicCode: string | null;
  mobile: string | null;
  phone: string | null;
  address: string | null;
  postalCode: string | null;
  creditLimit: number | null;
  visitorId: number | null;
  visitorName: string | null;
  commissionBp: number;
  note: string | null;
  isActive: boolean;
  detailId: number;
  /** Debit minus credit across all accounts: positive = owes the store (بدهکار). */
  balance: number;
};

/**
 * One person or company from a file (another program's customer or supplier list). An existing party
 * is found by code, national id, mobile or (when only one has it) exact name; only the file's fields
 * change. `balance` is the opening balance in Rial: positive when they owe the store (بدهکار).
 */
export const PartyImportRow = z.object({
  row: z.number().int().positive(),
  name: z.string().trim().max(200).optional(),
  code: z.string().trim().max(20).optional(),
  kind: z.enum(['person', 'company']).optional(),
  nationalId: z.string().trim().max(20).optional(),
  economicCode: z.string().trim().max(20).optional(),
  mobile: z.string().trim().max(20).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(500).optional(),
  postalCode: z.string().trim().max(20).optional(),
  creditLimit: rial.optional(),
  balance: z.number().int().min(-1e15).max(1e15).optional(),
  note: z.string().trim().max(500).optional(),
});
export type PartyImportRow = z.infer<typeof PartyImportRow>;

export const PartyImportInput = z
  .object({
    rows: z.array(z.unknown()).min(1, 'فایل ردیفی ندارد').max(2000, 'حداکثر ۲۰۰۰ ردیف در هر بار'),
    /** The roles every party of the file gets (added to the roles an existing one has). */
    isCustomer: z.boolean().default(false),
    isSupplier: z.boolean().default(false),
    dryRun: z.boolean().default(false),
  })
  .refine((i) => i.isCustomer || i.isSupplier, {
    message: 'بگویید اشخاص فایل مشتری‌اند یا تأمین‌کننده',
    path: ['isCustomer'],
  });

export type PartyImportResult = {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
  /** Opening balances posted (new parties only), and their voucher. */
  balances: number;
  voucherId: number | null;
};
