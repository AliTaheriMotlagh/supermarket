// A label print job: what the labels page hands to the print view (through localStorage, so the print
// window or tab can read it), and the label stock this computer's printer takes.
import type { ProductRow } from '#contracts/catalog.ts';

export type LabelKind = 'barcode' | 'shelf';

/** An A4 sheet of labels, or a roll of one size on a label printer (one label per page). */
export const LABEL_SIZES = {
  a4: { label: 'برگه A4', w: 0, h: 0 },
  '40x30': { label: 'رول لیبل ۴۰×۳۰ میلی‌متر', w: 40, h: 30 },
  '50x25': { label: 'رول لیبل ۵۰×۲۵ میلی‌متر', w: 50, h: 25 },
  '38x25': { label: 'رول لیبل ۳۸×۲۵ میلی‌متر', w: 38, h: 25 },
  '60x40': { label: 'رول لیبل ۶۰×۴۰ میلی‌متر', w: 60, h: 40 },
} as const;
export type LabelSize = keyof typeof LABEL_SIZES;

export type LabelItem = {
  name: string;
  code: string;
  barcode: string | null;
  price: number;
  consumerPrice: number;
  unit: string;
  copies: number;
};

export type LabelJob = { kind: LabelKind; size: LabelSize; items: LabelItem[] };

export const LABEL_JOB = 'label-job';
/** The code on the device check's test pages and label: scanning it closes the loop. */
export const TEST_BARCODE = 'TEST-1234';
const SIZE_KEY = 'label-size';

/** The label stock last used on this computer (printers belong to a computer, not to the store). */
export function savedLabelSize(): LabelSize {
  const v = localStorage.getItem(SIZE_KEY);
  return v && v in LABEL_SIZES ? (v as LabelSize) : 'a4';
}
export const saveLabelSize = (size: LabelSize) => localStorage.setItem(SIZE_KEY, size);

export function readLabelJob(): LabelJob | null {
  try {
    const raw = localStorage.getItem(LABEL_JOB);
    if (!raw) return null;
    const job = JSON.parse(raw) as Partial<LabelJob>;
    return job.items ? { kind: job.kind ?? 'shelf', size: job.size ?? 'a4', items: job.items } : null;
  } catch {
    return null;
  }
}

export const labelItem = (
  p: Pick<ProductRow, 'name' | 'code' | 'barcode' | 'salePrice' | 'consumerPrice' | 'unitName'>,
): LabelItem => ({
  name: p.name,
  code: p.code,
  barcode: p.barcode,
  price: p.salePrice,
  consumerPrice: p.consumerPrice,
  unit: p.unitName,
  copies: 1,
});
