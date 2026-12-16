import { z } from 'zod';
import { formatMoney, lineAmount } from '#iran/money.ts';
import { toEnDigits, toFaDigits } from '#iran/text.ts';
import {
  id,
  isoDate,
  ListQuery,
  MAX_QTY_MILLI,
  MAX_RIAL,
  optionalId,
  qtyMilli,
  queryId,
  requiredText,
  rial,
} from './common.ts';

export const UnitInput = z.object({
  name: requiredText('نام واحد'),
  isDecimal: z.boolean().default(false),
  /** Measurement unit code of سامانه مؤدیان (mu), e.g. 1627 for عدد. */
  taxCode: z
    .string()
    .trim()
    .regex(/^(\d{1,8})?$/, 'کد واحد در سامانه مؤدیان عددی است')
    .nullish()
    .transform((v) => v || null),
});
export const BrandInput = z.object({ name: requiredText('نام برند') });
export const CategoryInput = z.object({
  name: requiredText('نام گروه'),
  parentId: optionalId,
  isActive: z.boolean().default(true),
});

export const ProductInput = z
  .object({
    /** Leave empty to get the next code in the product's category (کدینگ خودکار). */
    code: z.string().trim().max(30).optional(),
    name: requiredText('نام کالا'),
    categoryId: optionalId,
    brandId: optionalId,
    unitId: id,
    vatExempt: z.boolean().default(false),
    salePrice: rial,
    wholesalePrice: rial.default(0),
    consumerPrice: rial.default(0),
    minStock: z
      .number()
      .int()
      .min(0, 'حداقل موجودی نمی‌تواند منفی باشد')
      .max(MAX_QTY_MILLI, 'حداقل موجودی بیش از حد مجاز است')
      .default(0),
    isWeighable: z.boolean().default(false),
    /** PLU code programmed into the scales; scale barcodes carry it. */
    scaleCode: z
      .number()
      .int()
      .positive('کد ترازو باید بیشتر از صفر باشد')
      .max(999_999, 'کد ترازو حداکثر ۶ رقم است')
      .nullable()
      .optional(),
    /** شناسه کالا in the tax authority's system (سامانه مودیان): 13 digits. */
    taxId: z
      .string()
      .transform((v) => toEnDigits(v).trim())
      .pipe(z.string().regex(/^(\d{13})?$/, 'شناسه کالا در سامانه مؤدیان ۱۳ رقم است'))
      .nullish()
      .transform((v) => v || null),
    isActive: z.boolean().default(true),
    /** Alternative units, e.g. a carton of 12: { unitId: carton, factor: 12000 }. */
    units: z
      .array(z.object({ unitId: id, factor: qtyMilli, salePrice: rial.nullable().optional() }))
      .default([]),
    barcodes: z
      .array(z.object({ code: z.string().trim().min(1, 'بارکد خالی است'), unitId: optionalId }))
      .default([]),
    /** Issue an internal EAN-13 when the product has no manufacturer barcode. */
    generateBarcode: z.boolean().default(false),
  })
  .superRefine((p, ctx) => {
    // Selling above the printed consumer price is overcharging (گران‌فروشی).
    if (p.consumerPrice <= 0) return;
    if (p.salePrice > p.consumerPrice)
      ctx.addIssue({
        code: 'custom',
        path: ['salePrice'],
        message: `قیمت فروش (${formatMoney(p.salePrice)}) از قیمت مصرف‌کننده (${formatMoney(p.consumerPrice)}) بیشتر است`,
      });
    for (const [i, u] of p.units.entries()) {
      const cap = lineAmount(p.consumerPrice, u.factor);
      if (u.salePrice != null && u.salePrice > cap)
        ctx.addIssue({
          code: 'custom',
          path: ['units', i, 'salePrice'],
          message: `قیمت فروش واحد فرعی ${toFaDigits(String(i + 1))} (${formatMoney(u.salePrice)}) از قیمت مصرف‌کننده آن (${formatMoney(cap)}) بیشتر است`,
        });
    }
  });
export type ProductInput = z.infer<typeof ProductInput>;

export const ProductQuery = ListQuery.extend({
  categoryId: queryId,
  brandId: queryId,
  status: z.enum(['all', 'active', 'inactive']).default('active'),
  /** Only products whose sale price changed on or after this day (Tehran): shelf labels to reprint. */
  priceChangedSince: isoDate.optional(),
});

export const BulkPriceInput = z
  .object({
    productIds: z.array(id).optional(),
    categoryId: optionalId,
    brandId: optionalId,
    field: z.enum(['salePrice', 'wholesalePrice']),
    mode: z.enum(['percent', 'amount']),
    /** Percent in basis points (500 = +5%) or Rial added (negative lowers prices). */
    value: z.number().int().min(-MAX_RIAL).max(MAX_RIAL),
    roundTo: rial.default(1_000),
  })
  .refine((v) => v.productIds?.length || v.categoryId || v.brandId, 'کالا، گروه یا برند را انتخاب کنید')
  .refine((v) => v.mode !== 'percent' || v.value > -10_000, {
    message: 'درصد کاهش باید کمتر از ۱۰۰٪ باشد',
    path: ['value'],
  })
  .refine((v) => v.mode !== 'percent' || v.value <= 100_000, {
    message: 'درصد افزایش حداکثر ۱۰۰۰٪ است',
    path: ['value'],
  });

export type Unit = { id: number; name: string; isDecimal: boolean; taxCode: string | null };
export type Brand = { id: number; name: string };
export type Category = { id: number; parentId: number | null; code: string; name: string; isActive: boolean };

export type ProductUnit = { unitId: number; unitName: string; factor: number; salePrice: number | null };
export type ProductBarcode = { code: string; unitId: number | null };

export type Product = {
  id: number;
  code: string;
  name: string;
  categoryId: number | null;
  categoryName: string | null;
  brandId: number | null;
  brandName: string | null;
  unitId: number;
  unitName: string;
  vatExempt: boolean;
  salePrice: number;
  wholesalePrice: number;
  consumerPrice: number;
  lastCost: number;
  minStock: number;
  isWeighable: boolean;
  scaleCode: number | null;
  taxId: string | null;
  isActive: boolean;
  units: ProductUnit[];
  barcodes: ProductBarcode[];
  /** On hand in all warehouses (thousandths of the base unit). */
  stock: number;
};

export type ProductRow = Omit<Product, 'units' | 'barcodes'> & { barcode: string | null };

/** Compact product record held in memory by every POS terminal. */
export type PosItem = {
  id: number;
  code: string;
  name: string;
  /** searchKey(name + code) for instant client-side search */
  key: string;
  unitId: number;
  unit: string;
  decimal: boolean;
  price: number;
  consumerPrice: number;
  vatRateBp: number;
  scaleCode: number | null;
  units: { unitId: number; name: string; factor: number; price: number }[];
  /** [barcode, unitId | null] */
  barcodes: [string, number | null][];
  active: boolean;
};

/** Delta sync: send `since` = last version seen; `full` means replace the local copy. */
export type PosCatalog = { version: number; full: boolean; vatRateBp: number; items: PosItem[] };

export type PriceChange = {
  at: string;
  field: string;
  oldValue: number;
  newValue: number;
  userName: string | null;
};

/**
 * One product row of a file from another program or a supplier's price list (ورود از فایل). Text names
 * (group, brand, unit) are matched to the store's, and created when missing. An existing product is
 * found by barcode, then by code, and only the fields the file carries change.
 */
export const ProductImportRow = z.object({
  /** The row's number in the file, for messages. */
  row: z.number().int().positive(),
  name: z.string().trim().max(200).optional(),
  code: z.string().trim().max(30).optional(),
  barcode: z.string().trim().max(40).optional(),
  category: z.string().trim().max(100).optional(),
  brand: z.string().trim().max(100).optional(),
  unit: z.string().trim().max(40).optional(),
  salePrice: rial.optional(),
  wholesalePrice: rial.optional(),
  consumerPrice: rial.optional(),
  /** Purchase price: the cost of the opening stock. */
  purchasePrice: rial.optional(),
  /** Opening stock, thousandths of the product's unit. */
  qty: z.number().int().min(0).max(MAX_QTY_MILLI, 'مقدار بیش از حد مجاز است').optional(),
  taxId: z.string().trim().max(20).optional(),
  vatExempt: z.boolean().optional(),
});
export type ProductImportRow = z.infer<typeof ProductImportRow>;

export const ProductImportInput = z.object({
  /** Each row is checked on its own, so one bad row does not hold back the rest. */
  rows: z.array(z.unknown()).min(1, 'فایل ردیفی ندارد').max(2000, 'حداکثر ۲۰۰۰ ردیف در هر بار'),
  /** Only check: report what would happen and write nothing. */
  dryRun: z.boolean().default(false),
  /** Record the rows' quantities as opening stock of this warehouse. */
  warehouseId: optionalId,
});

export type ProductImportResult = {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
  /** Opening stock lines (new and updated products with a quantity). */
  stock: { productId: number; qty: number; unitCost: number }[];
};
