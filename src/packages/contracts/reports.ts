import { z } from 'zod';
import { DateRangeQuery, queryId } from './common.ts';

export const SalesReportQuery = DateRangeQuery.extend({
  categoryId: queryId,
  limit: z.coerce.number().int().min(1).max(1000).default(50),
});

/** Net figures exclude VAT and subtract returns. Profit = net sales − cost of goods sold. */
export type DayFigures = {
  sales: number;
  receipts: number;
  avgBasket: number;
  profit: number;
  returns: number;
};

export type Dashboard = {
  date: string;
  today: DayFigures;
  yesterday: DayFigures;
  last30: { date: string; sales: number; profit: number }[];
  byHour: { hour: number; sales: number; receipts: number }[];
  topProducts: { productId: number; name: string; qty: number; sales: number }[];
  lowStock: { productId: number; name: string; qty: number; minStock: number; unitName: string }[];
  openShifts: number;
  receivables: number;
  payables: number;
  cash: number;
  chequesDue: {
    id: number;
    direction: 'received' | 'issued';
    partyName: string;
    amount: number;
    dueDate: string;
  }[];
  pendingOrders: number;
};

export type ProductSalesRow = {
  productId: number;
  code: string;
  name: string;
  categoryName: string | null;
  qty: number;
  sales: number;
  cost: number;
  profit: number;
  /** Profit as basis points of sales. */
  marginBp: number;
};

export type GroupSalesRow = {
  key: string;
  label: string;
  receipts: number;
  sales: number;
  cost: number;
  profit: number;
};

export type ValuationRow = { categoryName: string; products: number; qty: number; value: number };
