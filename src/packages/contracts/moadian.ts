import { z } from 'zod';
import { ListQuery } from './common.ts';

export const TAX_STATUS = {
  queued: 'در صف ارسال',
  sent: 'ارسال‌شده، در انتظار نتیجه',
  success: 'پذیرفته‌شده',
  failed: 'رد شده',
} as const;
export type TaxStatus = keyof typeof TAX_STATUS;
export const TAX_SUBJECT = { 1: 'اصلی', 3: 'ابطالی', 4: 'برگشت از فروش' } as const;

export const TaxInvoiceQuery = ListQuery.extend({
  status: z.enum(['queued', 'sent', 'success', 'failed']).optional(),
});

export type TaxInvoiceRow = {
  id: number;
  saleId: number;
  saleNumber: number;
  saleKind: 'sale' | 'return';
  channel: 'pos' | 'invoice';
  date: string;
  total: number;
  subject: 1 | 3 | 4;
  invoiceType: 1 | 2;
  taxid: string;
  irtaxid: string | null;
  status: TaxStatus;
  referenceNumber: string | null;
  errors: string[];
  warnings: string[];
  attempts: number;
  sentAt: string | null;
};

export type MoadianStatus = {
  enabled: boolean;
  memoryId: string;
  /** The signing key and certificate files were found on the server. */
  credentials: boolean;
  startDate: string | null;
  counts: Record<TaxStatus, number>;
  lastSyncAt: string | null;
  /** Why the last sync stopped (network, rejected token…), in Persian. */
  lastError: string | null;
};

/** Tax status of one sale, shown on its page and printed on its invoice. */
export type SaleTaxInfo = {
  taxid: string;
  status: TaxStatus;
  referenceNumber: string | null;
  errors: string[];
};
