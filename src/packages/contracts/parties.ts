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
