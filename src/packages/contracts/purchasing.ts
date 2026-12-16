import { z } from 'zod';
import { DateRangeQuery, id, isoDate, ListQuery, optionalId, qtyMilli, queryId, rial } from './common.ts';

export const PurchaseInput = z.object({
  kind: z.enum(['purchase', 'return']).default('purchase'),
  date: isoDate.optional(),
  supplierId: id,
  warehouseId: id,
  /** The supplier's own invoice number. */
  supplierRef: z.string().trim().max(40).optional(),
  originalId: optionalId,
  lines: z
    .array(
      z.object({
        productId: id,
        unitId: optionalId,
        qty: qtyMilli,
        /** Price of one purchased unit, excluding VAT. */
        unitCost: rial,
        discount: rial.optional(),
        /** Defaults to the store VAT rate (0 for exempt products). */
        vatRateBp: z.number().int().min(0).max(10_000).optional(),
      }),
    )
    .min(1, 'حداقل یک ردیف لازم است')
    .max(500),
  invoiceDiscount: rial.optional(),
  note: z.string().trim().max(500).optional(),
});
export type PurchaseInput = z.infer<typeof PurchaseInput>;

export const PurchaseQuery = ListQuery.extend({
  kind: z.enum(['purchase', 'return']).optional(),
  supplierId: queryId,
  ...DateRangeQuery.shape,
});

export type PurchaseLine = {
  lineNo: number;
  productId: number;
  code: string;
  name: string;
  unitName: string;
  qty: number;
  unitCost: number;
  gross: number;
  discount: number;
  vat: number;
  total: number;
};

export type Purchase = {
  id: number;
  number: number;
  kind: 'purchase' | 'return';
  date: string;
  supplierId: number;
  supplierName: string;
  warehouseId: number;
  warehouseName: string;
  supplierRef: string | null;
  gross: number;
  discount: number;
  vat: number;
  total: number;
  voucherId: number | null;
  note: string | null;
  lines: PurchaseLine[];
};

export type PurchaseRow = Omit<Purchase, 'lines' | 'warehouseId' | 'supplierId'> & { itemCount: number };
