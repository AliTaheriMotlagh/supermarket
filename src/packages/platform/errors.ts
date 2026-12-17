/**
 * Errors a service may throw, and how any error becomes an HTTP response. Messages are Persian and
 * shown to the user as-is; `details` carries field errors for forms.
 */

import { ZodError } from 'zod';
import type { ApiError } from '#contracts/common.ts';
import { pgErrorOf } from '#db/client.ts';

export type ErrorCode =
  'VALIDATION' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'RULE' | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RULE: 422,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
  get status(): number {
    return STATUS[this.code];
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} پیدا نشد`);
/** A business rule was violated (HTTP 422). */
export const rule = (message: string, details?: unknown) => new AppError('RULE', message, details);
export const conflict = (message: string) => new AppError('CONFLICT', message);
export const forbidden = (message = 'به این بخش دسترسی ندارید') => new AppError('FORBIDDEN', message);
export const unauthenticated = (message = 'لطفاً دوباره وارد شوید') =>
  new AppError('UNAUTHENTICATED', message);

/** Throws a RULE error unless `condition` holds. */
export function ensure(condition: unknown, message: string, details?: unknown): asserts condition {
  if (!condition) throw rule(message, details);
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  barcodes_pkey: 'این بارکد قبلاً برای کالای دیگری ثبت شده است',
  products_code_unique: 'کد کالا تکراری است',
  products_scaleCode_unique: 'کد ترازو برای کالای دیگری ثبت شده است',
  users_username_lower: 'این نام کاربری قبلاً ثبت شده است',
  roles_code_unique: 'کد نقش تکراری است',
  parties_code_unique: 'کد شخص تکراری است',
  categories_code_unique: 'کد گروه تکراری است',
  units_name_unique: 'این واحد قبلاً تعریف شده است',
  brands_name_unique: 'این برند قبلاً تعریف شده است',
  warehouses_code_unique: 'کد انبار تکراری است',
  accounts_code_unique: 'کد حساب تکراری است',
  registers_name_unique: 'نام صندوق فروش تکراری است',
  cash_boxes_name_unique: 'نام صندوق تکراری است',
  bank_accounts_name_unique: 'عنوان حساب بانکی تکراری است',
  shifts_one_open_per_register: 'این صندوق در حال حاضر یک شیفت باز دارد',
  fiscal_years_title_unique: 'این سال مالی قبلاً تعریف شده است',
  sale_lines_qty: 'مقدار مرجوعی از مقدار فروخته‌شده بیشتر است',
  product_units_product_id_unit_id_index: 'هر واحد فقط یک بار برای کالا تعریف می‌شود',
  stock_doc_lines_doc_id_product_id_index: 'هر کالا فقط یک بار در سند می‌آید',
  club_members_pkey: 'این مشتری از پیش عضو باشگاه است',
};

/** Maps any thrown value to a status and an ApiError body. Unknown errors become a generic 500. */
export function toErrorResponse(e: unknown): { status: number; body: ApiError } {
  const body = (code: string, message: string, details?: unknown): ApiError => ({
    error: { code, message, details },
  });
  if (e instanceof AppError) return { status: e.status, body: body(e.code, e.message, e.details) };
  if (e instanceof ZodError) {
    const details = e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return { status: 400, body: body('VALIDATION', e.issues[0]?.message ?? 'داده نامعتبر است', details) };
  }
  const pg = pgErrorOf(e);
  if (pg) {
    const known = pg.constraint ? CONSTRAINT_MESSAGES[pg.constraint] : undefined;
    if (pg.code === '23505') return { status: 409, body: body('CONFLICT', known ?? 'رکورد تکراری است') };
    if (pg.code === '23503')
      return { status: 409, body: body('CONFLICT', 'این رکورد به اطلاعات دیگری وابسته است') };
    if (pg.code === '23514' || pg.code === '55000' || pg.code === 'P0001') {
      const fromTrigger = /[؀-ۿ]/.test(pg.message) ? pg.message : undefined;
      return { status: 422, body: body('RULE', known ?? fromTrigger ?? 'داده با قواعد سیستم سازگار نیست') };
    }
  }
  return { status: 500, body: body('INTERNAL', 'خطای داخلی سرور؛ دوباره تلاش کنید') };
}
