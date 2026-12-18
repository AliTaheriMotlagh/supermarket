import { z } from 'zod';
import { DateRangeQuery, id, isoDate, ListQuery, optionalId, qtyMilli, queryId, rial } from './common.ts';

export const ORDER_STATUS = {
  submitted: 'در انتظار تأیید',
  approved: 'تأیید شده',
  invoiced: 'فاکتور شده',
  rejected: 'رد شده',
  cancelled: 'لغو شده',
} as const;
export type OrderStatus = keyof typeof ORDER_STATUS;

export const OrderInput = z.object({
  customerId: id,
  date: isoDate.optional(),
  lines: z
    .array(z.object({ productId: id, unitId: optionalId, qty: qtyMilli, discount: rial.optional() }))
    .min(1, 'سفارش خالی است')
    .max(300),
  note: z.string().trim().max(500).optional(),
  /** Managers may place an order on behalf of a visitor. */
  visitorId: optionalId,
});
export type OrderInput = z.infer<typeof OrderInput>;

export const OrderDecisionInput = z.object({
  approve: z.boolean(),
  /** Warehouse the goods leave from when the order becomes an invoice. */
  warehouseId: optionalId,
  note: z.string().trim().max(500).optional(),
});

/** Turning an approved order into an invoice: the warehouse the goods leave from. */
export const OrderInvoiceInput = z.object({
  warehouseId: z.number({ error: 'انبار را انتخاب کنید' }).int().positive(),
});

export const OrderQuery = ListQuery.extend({
  status: z.enum(['submitted', 'approved', 'invoiced', 'rejected', 'cancelled']).optional(),
  visitorId: queryId,
  customerId: queryId,
  ...DateRangeQuery.shape,
});

export const CommissionQuery = DateRangeQuery.extend({ visitorId: queryId });
export const CommissionPostInput = z.object({ visitorId: id, from: isoDate, to: isoDate });

export type OrderLine = {
  productId: number;
  code: string;
  name: string;
  unitName: string;
  qty: number;
  unitPrice: number;
  discount: number;
  total: number;
};

export type Order = {
  id: number;
  number: number;
  date: string;
  visitorId: number;
  visitorName: string;
  customerId: number;
  customerName: string;
  status: OrderStatus;
  total: number;
  saleId: number | null;
  note: string | null;
  decisionNote: string | null;
  lines: OrderLine[];
};

export type OrderRow = Omit<Order, 'lines'> & { itemCount: number };

export type CommissionRow = {
  visitorId: number;
  visitorName: string;
  rateBp: number;
  invoiceCount: number;
  /** Net sales excluding VAT, after returns. */
  netSales: number;
  commission: number;
  /** Commission already posted for an overlapping period. */
  posted: number;
};
