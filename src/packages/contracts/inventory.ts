import { z } from 'zod';
import {
  DateRangeQuery,
  id,
  isoDate,
  ListQuery,
  optionalId,
  qtyMilli,
  queryId,
  requiredText,
  rial,
} from './common.ts';

export const WarehouseInput = z.object({
  code: requiredText('کد انبار'),
  name: requiredText('نام انبار'),
  isActive: z.boolean().default(true),
});

export const STOCK_DOC_KINDS = {
  opening: 'موجودی اول دوره',
  adjust_in: 'اضافی انبار',
  adjust_out: 'ضایعات / کسری',
  transfer: 'انتقال بین انبارها',
  stocktake: 'انبارگردانی',
} as const;
export type StockDocKind = keyof typeof STOCK_DOC_KINDS;

export const StockDocInput = z
  .object({
    kind: z.enum(['opening', 'adjust_in', 'adjust_out', 'transfer']),
    date: isoDate.optional(),
    warehouseId: id,
    toWarehouseId: optionalId,
    note: z.string().trim().max(500).default(''),
    lines: z
      .array(z.object({ productId: id, qty: qtyMilli, unitCost: rial.optional() }))
      .min(1, 'حداقل یک ردیف لازم است'),
  })
  .refine((d) => d.kind !== 'transfer' || (d.toWarehouseId && d.toWarehouseId !== d.warehouseId), {
    message: 'انبار مقصد را انتخاب کنید (متفاوت با مبدأ)',
    path: ['toWarehouseId'],
  });
export type StockDocInput = z.infer<typeof StockDocInput>;

export const StocktakeStartInput = z.object({
  warehouseId: id,
  date: isoDate.optional(),
  note: z.string().trim().max(500).default(''),
});

export const StocktakeCountInput = z.object({
  counts: z.array(z.object({ productId: id, counted: z.number().int().min(0) })).min(1),
});

export const StockQuery = ListQuery.extend({
  warehouseId: queryId,
  categoryId: queryId,
  belowMin: z.enum(['true', 'false']).optional(),
});

export const KardexQuery = DateRangeQuery.extend({
  productId: z.coerce.number().int().positive(),
  warehouseId: queryId,
});
export const StockDocQuery = ListQuery.extend({ kind: z.string().optional(), ...DateRangeQuery.shape });

export type Warehouse = { id: number; code: string; name: string; isActive: boolean };

export type StockRow = {
  productId: number;
  code: string;
  name: string;
  unitName: string;
  categoryName: string | null;
  qty: number;
  value: number;
  /** Rial per base unit (moving weighted average). */
  avgCost: number;
  minStock: number;
};

export type KardexRow = {
  id: number;
  at: string;
  date: string;
  warehouseName: string;
  docType: string;
  docId: number;
  qty: number;
  value: number;
  balanceQty: number;
  balanceValue: number;
};

export type StockDocLine = {
  productId: number;
  code: string;
  name: string;
  unitName: string;
  qty: number;
  systemQty: number | null;
  unitCost: number | null;
  value: number;
};

export type StockDoc = {
  id: number;
  number: number;
  kind: StockDocKind;
  date: string;
  warehouseId: number;
  warehouseName: string;
  toWarehouseId: number | null;
  toWarehouseName: string | null;
  status: 'draft' | 'posted';
  note: string;
  voucherId: number | null;
  lines: StockDocLine[];
};
