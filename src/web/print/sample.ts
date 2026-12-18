// A made-up sale for the print settings preview and its sample print: a few everyday lines with a
// discount, VAT and two payments, so every part of a receipt and an invoice shows.

import type { Quote, SaleDetail } from '#contracts/sales.ts';

const line = (
  lineNo: number,
  code: string,
  name: string,
  unitName: string,
  qty: number,
  unitPrice: number,
  discount = 0,
) => {
  const gross = Math.round((unitPrice * qty) / 1000);
  const vat = Math.round((gross - discount) / 10);
  return {
    id: lineNo,
    lineNo,
    productId: lineNo,
    code,
    name,
    unitName,
    qty,
    unitPrice,
    gross,
    discount,
    vat,
    total: gross - discount + vat,
    consumerPrice: unitPrice,
    returnedQty: 0,
  };
};

const lines = [
  line(1, '1001', 'شیر کم‌چرب ۱ لیتری', 'عدد', 2000, 380_000),
  line(2, '1002', 'نان تست سبوس‌دار', 'بسته', 1000, 520_000, 20_000),
  line(3, '2001', 'پنیر سفید ۴۰۰ گرمی', 'عدد', 1000, 1_150_000),
  line(4, '3005', 'سیب قرمز', 'کیلوگرم', 1500, 900_000),
];
const sum = (k: 'gross' | 'discount' | 'vat' | 'total') => lines.reduce((a, l) => a + l[k], 0);
const total = Math.floor(sum('total') / 1000) * 1000;

export function sampleSale(channel: 'pos' | 'invoice'): SaleDetail {
  return {
    id: 0,
    number: 1024,
    kind: 'sale',
    channel,
    date: new Date().toISOString().slice(0, 10),
    at: new Date().toISOString(),
    registerName: 'صندوق ۱',
    cashierName: 'مریم احمدی',
    customerId: null,
    customerName: channel === 'invoice' ? 'رستوران نمونه' : null,
    visitorName: null,
    originalSaleId: null,
    gross: sum('gross'),
    discount: sum('discount'),
    vat: sum('vat'),
    rounding: total - sum('total'),
    total,
    savings: sum('discount'),
    change: 0,
    vatInclusive: false,
    lines,
    payments: [
      { method: 'card', amount: total - 1_000_000, reference: null },
      { method: 'cash', amount: 1_000_000, reference: null },
    ],
    voucherId: null,
    note: null,
  };
}

/** The same lines as a quote for a customer, valid for a week. */
export function sampleQuote(): Quote {
  const today = new Date();
  const week = new Date(today.getTime() + 7 * 86_400_000);
  return {
    id: 0,
    number: 87,
    date: today.toISOString().slice(0, 10),
    validUntil: week.toISOString().slice(0, 10),
    customerId: 0,
    customerName: 'رستوران نمونه',
    status: 'open',
    invoiceDiscount: 0,
    base: sum('gross') - sum('discount'),
    vat: sum('vat'),
    total: sum('total'),
    saleId: null,
    saleNumber: null,
    note: null,
    lines: lines.map((l) => ({
      productId: l.productId,
      productName: l.name,
      productCode: l.code,
      unitId: null,
      unitName: l.unitName,
      qty: l.qty,
      unitPrice: l.unitPrice,
      discount: l.discount,
      vat: l.vat,
      total: l.total,
    })),
  };
}
