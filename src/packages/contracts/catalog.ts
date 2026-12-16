import { z } from 'zod';
import { id, ListQuery, optionalId, qtyMilli, queryId, requiredText, rial } from './common.ts';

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

export const ProductInput = z.object({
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
  minStock: z.number().int().min(0).default(0),
  isWeighable: z.boolean().default(false),
  /** PLU code programmed into the scales; scale barcodes carry it. */
  scaleCode: z.number().int().positive().nullable().optional(),
  /** شناسه کالا in the tax authority's system (سامانه مودیان). */
  taxId: z.string().trim().max(20).nullable().optional(),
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
});
export type ProductInput = z.infer<typeof ProductInput>;

export const ProductQuery = ListQuery.extend({
  categoryId: queryId,
  brandId: queryId,
  status: z.enum(['all', 'active', 'inactive']).default('active'),
});

export const BulkPriceInput = z
  .object({
    productIds: z.array(id).optional(),
    categoryId: optionalId,
    brandId: optionalId,
    field: z.enum(['salePrice', 'wholesalePrice']),
    mode: z.enum(['percent', 'amount']),
    /** Percent in basis points (500 = +5%) or Rial added (negative lowers prices). */
    value: z.number().int(),
    roundTo: rial.default(1_000),
  })
  .refine((v) => v.productIds?.length || v.categoryId || v.brandId, 'کالا، گروه یا برند را انتخاب کنید');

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
