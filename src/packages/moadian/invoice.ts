/**
 * The electronic invoice (صورتحساب الکترونیکی) of سامانه مؤدیان, built from a sale: the 22-character
 * tax id (شماره منحصربه‌فرد مالیاتی), header, lines and totals, following the tax administration's
 * arithmetic (Rial amounts are whole numbers; VAT is truncated, never rounded).
 *
 * Sources: INTA «دستورالعمل فنی اتصال به سامانه مودیان» RC_TICS.IS_v1.3 (example invoice and tax id)
 * and «قالب شناسه یکتای حافظه مالیاتی و شماره منحصربه‌فرد مالیاتی» RC_DCPS.SN_V1.3 (tax id test vectors).
 */

const DAY_MS = 86_400_000;

// Verhoeff check digit (dihedral group D5).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function verhoeffDigit(digits: string): number {
  let c = 0;
  for (let i = 0; i < digits.length; i++) c = D[c]![P[(i + 1) % 8]![Number(digits[digits.length - 1 - i])]!]!;
  return INV[c]!;
}

/** A memory id (شناسه یکتای حافظه مالیاتی): six letters and digits, e.g. «A11216». */
export const isMemoryId = (id: string) => /^[A-Z0-9]{6}$/.test(id);

/**
 * The 22-character tax id: memory id, the invoice's UTC day since 1970 (5 hex), its serial (10 hex)
 * and a Verhoeff digit over the decimal form (letters as their ASCII codes, day in 6 digits, serial in 12).
 */
export function taxId(memoryId: string, indatimMs: number, serial: number): string {
  const id = memoryId.toUpperCase();
  if (!isMemoryId(id)) throw new Error(`invalid memory id ${memoryId}`);
  if (!Number.isSafeInteger(serial) || serial < 1 || serial >= 16 ** 10)
    throw new Error(`invalid serial ${serial}`);
  const days = Math.floor(indatimMs / DAY_MS);
  const numeric = [...id].map((ch) => (/\d/.test(ch) ? ch : String(ch.charCodeAt(0)))).join('');
  const check = verhoeffDigit(numeric + String(days).padStart(6, '0') + String(serial).padStart(12, '0'));
  return (
    `${id}${days.toString(16).padStart(5, '0')}${serial.toString(16).padStart(10, '0')}`.toUpperCase() + check
  );
}

/** Reads a tax id back: its day, serial, and whether the check digit holds. */
export function parseTaxId(
  taxid: string,
): { memoryId: string; days: number; serial: number; valid: boolean } | null {
  if (!/^[A-Z0-9]{6}[0-9A-F]{15}\d$/.test(taxid)) return null;
  const memoryId = taxid.slice(0, 6);
  const days = Number.parseInt(taxid.slice(6, 11), 16);
  const serial = Number.parseInt(taxid.slice(11, 21), 16);
  return { memoryId, days, serial, valid: serial >= 1 && taxId(memoryId, days * DAY_MS, serial) === taxid };
}

// ———————————————————————————————— Invoice

/** inty: 1 = with full buyer identity (buyer may claim the VAT credit); 2 = buyer optional. */
export type InvoiceType = 1 | 2;
/** ins: 1 original, 2 correction, 3 cancellation, 4 return from sale. */
export type InvoiceSubject = 1 | 2 | 3 | 4;
/** tob: 1 natural person, 2 legal entity, 3 civil partnership, 4 foreign national. */
export type BuyerType = 1 | 2 | 3 | 4;

export type TaxLine = {
  /** شناسه کالا/خدمت, 13 digits, registered at stuffid.tax.gov.ir. */
  sstid: string | null;
  name: string;
  /** Measurement unit code from the official list, if known. */
  mu: string | null;
  /** Thousandths of the sold unit. */
  qty: number;
  /** Line amount before discount, excluding VAT (Rial). */
  grossEx: number;
  /** Line discount excluding VAT (Rial). */
  discountEx: number;
  vatRateBp: number;
};

export type TaxDocument = {
  memoryId: string;
  /** Seller's economic code (شماره اقتصادی), 11 or 14 digits. */
  tins: string;
  serial: number;
  /** Invoice time, milliseconds since 1970. */
  at: number;
  type: InvoiceType;
  subject: InvoiceSubject;
  /** Tax id of the invoice a correction, cancellation or return refers to. */
  irtaxid?: string;
  buyer?: { tob?: BuyerType; tinb?: string; bid?: string; bpc?: string };
  /** setm: 1 cash, 2 credit (on account). Type 1 only; mixed settlement (3) is not produced. */
  settlement?: 1 | 2;
  lines: TaxLine[];
};

/** A decimal written into the JSON exactly as given (JSON numbers would lose digits). */
class Raw {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

function toJson(v: unknown): string {
  if (v instanceof Raw) return v.text;
  if (Array.isArray(v)) return `[${v.map(toJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${JSON.stringify(k)}:${toJson(x)}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

/** Thousandths → decimal text: 1250 → "1.25". */
const qtyText = (milli: number) => {
  const s = String(milli).padStart(4, '0');
  const int = s.slice(0, -3);
  const frac = s.slice(-3).replace(/0+$/, '');
  return frac ? `${Number(int)}.${frac}` : String(Number(int));
};

/** Unit price with up to 8 decimals, rounded up so that truncate(am × fee) equals the line amount. */
function feeText(amount: number, milli: number): string {
  const scaled = (BigInt(amount) * 100_000_000_000n + BigInt(milli) - 1n) / BigInt(milli); // amount×1e8×1000 / milli, ceiling
  const s = scaled.toString().padStart(9, '0');
  const int = s.slice(0, -8);
  const frac = s.slice(-8).replace(/0+$/, '');
  return frac ? `${BigInt(int)}.${frac}` : String(BigInt(int));
}

export class TaxInvoiceError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join('؛ '));
    this.problems = problems;
  }
}

export type BuiltInvoice = {
  taxid: string;
  /** The invoice JSON to sign. */
  json: string;
  totals: { tprdis: number; tdis: number; tadis: number; tvam: number; tbill: number };
};

/** Builds the invoice, or throws `TaxInvoiceError` listing (in Persian) what is missing. */
export function buildInvoice(doc: TaxDocument): BuiltInvoice {
  const problems: string[] = [];
  if (!isMemoryId(doc.memoryId))
    problems.push('شناسه یکتای حافظه مالیاتی در تنظیمات ثبت نشده یا نامعتبر است');
  if (!/^(\d{11}|\d{14})$/.test(doc.tins))
    problems.push('شماره اقتصادی فروشگاه (۱۱ یا ۱۴ رقم) در تنظیمات ثبت نشده است');
  if (doc.subject !== 1 && !doc.irtaxid) problems.push('شماره مالیاتی صورتحساب مرجع مشخص نیست');
  const cancel = doc.subject === 3;
  if (!cancel && doc.lines.length === 0) problems.push('صورتحساب ردیفی ندارد');
  for (const l of doc.lines)
    if (!l.sstid || !/^\d{13}$/.test(l.sstid))
      problems.push(`شناسه ۱۳ رقمی کالا/خدمت برای «${l.name}» ثبت نشده است`);
  if (problems.length) throw new TaxInvoiceError([...new Set(problems)]);

  const taxid = taxId(doc.memoryId, doc.at, doc.serial);
  const body = cancel
    ? []
    : doc.lines.map((l) => {
        const prdis = l.grossEx;
        const dis = Math.min(l.discountEx, prdis);
        const adis = prdis - dis;
        const vam = Math.floor((adis * l.vatRateBp) / 10_000);
        return {
          sstid: l.sstid!,
          sstt: l.name.slice(0, 400),
          mu: l.mu ?? undefined,
          am: new Raw(qtyText(l.qty)),
          fee: new Raw(feeText(prdis, l.qty)),
          prdis,
          dis,
          adis,
          vra: new Raw(String(l.vatRateBp / 100)),
          vam,
          tsstam: adis + vam,
        };
      });
  const sum = (f: (l: (typeof body)[number]) => number) => body.reduce((a, l) => a + f(l), 0);
  const totals = {
    tprdis: sum((l) => l.prdis),
    tdis: sum((l) => l.dis),
    tadis: sum((l) => l.adis),
    tvam: sum((l) => l.vam),
    tbill: sum((l) => l.tsstam),
  };
  const typeOne = doc.type === 1;
  const header = {
    taxid,
    inno: String(doc.serial),
    indatim: doc.at,
    inty: cancel ? undefined : doc.type,
    inp: cancel ? undefined : 1,
    ins: doc.subject,
    irtaxid: doc.irtaxid,
    tins: doc.tins,
    tob: doc.buyer?.tob,
    bid: doc.buyer?.bid,
    tinb: doc.buyer?.tinb,
    bpc: doc.buyer?.bpc,
    ...(cancel
      ? {}
      : {
          tprdis: totals.tprdis,
          tdis: totals.tdis,
          tadis: totals.tadis,
          tvam: totals.tvam,
          todam: 0,
          tbill: totals.tbill,
        }),
    setm: typeOne && !cancel ? (doc.settlement ?? 1) : undefined,
  };
  return { taxid, json: toJson({ header, body, payments: [] }), totals };
}
