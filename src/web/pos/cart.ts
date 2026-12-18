// The register's state, as pure functions: the in-memory catalog (delta merge, search, scan) and the
// cart (add, change, remove). The screen only renders this and sends it; pricing is `priceCart`, the
// same code the server uses, so the total on screen is the total the server accepts.
import type { PosCatalog, PosItem } from '#contracts/catalog.ts';
import { searchKey, toEnDigits } from '#iran/text.ts';
import { type CartLine, soldUnit } from '#pricing/cart.ts';

export type LocalCatalog = { version: number; vatRateBp: number; items: PosItem[] };

/** Applies a sync response: `full` replaces, otherwise changed items are upserted by id. */
export function mergeCatalog(local: LocalCatalog | null, delta: PosCatalog): LocalCatalog {
  if (delta.full || !local) return { version: delta.version, vatRateBp: delta.vatRateBp, items: delta.items };
  if (delta.items.length === 0)
    return delta.version === local.version ? local : { ...local, version: delta.version };
  const byId = new Map(local.items.map((i) => [i.id, i]));
  for (const item of delta.items) byId.set(item.id, item);
  return { version: delta.version, vatRateBp: delta.vatRateBp, items: [...byId.values()] };
}

/** Active items matching every word of the query; exact code and code-prefix matches first. */
export function searchItems(items: readonly PosItem[], query: string, limit = 30): PosItem[] {
  const q = searchKey(query);
  if (!q) return [];
  // Normalise the query once, not once per product: this runs on every keystroke over the whole catalog.
  const tokens = q.split(' ');
  const code = toEnDigits(query.trim());
  const numeric = /^\d+$/.test(code);
  const exact: PosItem[] = [];
  const rest: PosItem[] = [];
  for (const item of items) {
    if (!item.active) continue;
    if (numeric && item.code.startsWith(code)) {
      exact.push(item);
      if (exact.length >= limit) break;
    } else if (rest.length < limit && tokens.every((t) => item.key.includes(t))) {
      rest.push(item);
      // Words cannot match a product code, so nothing better can follow.
      if (!numeric && rest.length >= limit) break;
    }
  }
  return [...exact, ...rest].slice(0, limit);
}

/**
 * Whether the register lists suggestions while this is typed: two or more characters of a name, or
 * of a product code typed in Persian or Latin digits. A long run of digits is a barcode being scanned
 * (scanners type far faster than a list can help), so suggestions stop after 6 digits.
 */
export function showSuggestions(code: string): boolean {
  const text = code.trim();
  if (text.length < 2) return false;
  if (/\p{L}/u.test(text)) return true;
  const digits = toEnDigits(text);
  return /^\d+$/.test(digits) && digits.length <= 6;
}

/** «3*6260…» or «۳*6260…»: sell several of what follows. */
export function parseMultiplier(raw: string): { times: number; code: string } {
  const m = /^\s*(\d+(?:[.٫]\d+)?)\s*[*×xX]\s*(.*)$/.exec(toEnDigits(raw));
  if (!m) return { times: 1, code: raw.trim() };
  return { times: Number(m[1]!.replace('٫', '.')), code: m[2]!.trim() };
}

export type PosLine = CartLine & {
  key: string /** from a scale label: never merged with another line */;
  weighed: boolean;
};
export type Customer = { id: number; name: string };
export type Cart = {
  lines: PosLine[];
  customer: Customer | null;
  invoiceDiscount: number;
  selected: string | null;
};

export const emptyCart = (): Cart => ({ lines: [], customer: null, invoiceDiscount: 0, selected: null });

let seq = 0;
const newKey = () => `${Date.now().toString(36)}-${(++seq).toString(36)}`;

/**
 * Adds a scanned or picked item. `qty` (thousandths) comes from a scale label; otherwise one unit
 * times `times`. The same item in the same unit without price changes is merged into one line.
 */
export function addItem(
  cart: Cart,
  item: PosItem,
  unitId: number | null,
  qty: number | null,
  times = 1,
): Cart {
  const unit = unitId ?? item.unitId;
  if (qty === null) {
    const add = Math.round(times * 1000);
    const same = cart.lines.find(
      (l) =>
        !l.weighed &&
        l.productId === item.id &&
        (l.unitId ?? item.unitId) === unit &&
        l.unitPrice === undefined &&
        !l.discount,
    );
    if (same)
      return {
        ...cart,
        lines: cart.lines.map((l) => (l === same ? { ...l, qty: l.qty + add } : l)),
        selected: same.key,
      };
  }
  const line: PosLine = {
    key: newKey(),
    productId: item.id,
    unitId: unit === item.unitId ? null : unit,
    qty: qty ?? Math.round(times * 1000),
    weighed: qty !== null,
  };
  return { ...cart, lines: [...cart.lines, line], selected: line.key };
}

export function updateLine(cart: Cart, key: string, patch: Partial<Omit<PosLine, 'key'>>): Cart {
  return { ...cart, lines: cart.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) };
}

export function removeLine(cart: Cart, key: string): Cart {
  const i = cart.lines.findIndex((l) => l.key === key);
  const lines = cart.lines.filter((l) => l.key !== key);
  return { ...cart, lines, selected: lines[Math.min(i, lines.length - 1)]?.key ?? null };
}

/** Moves the selection up or down the cart. */
export function moveSelection(cart: Cart, by: 1 | -1): Cart {
  if (!cart.lines.length) return cart;
  const i = cart.lines.findIndex((l) => l.key === cart.selected);
  const next = i < 0 ? cart.lines.length - 1 : Math.min(Math.max(i + by, 0), cart.lines.length - 1);
  return { ...cart, selected: cart.lines[next]!.key };
}

/** One step of the line's unit: a whole unit, or 1 for counted items. */
export function stepQty(cart: Cart, key: string, by: 1 | -1): Cart {
  const line = cart.lines.find((l) => l.key === key);
  if (!line) return cart;
  const qty = line.qty + by * 1000;
  return qty <= 0 ? removeLine(cart, key) : updateLine(cart, key, { qty });
}

/** True when a quantity is not allowed for the sold unit (fractions of a counted unit). */
export function qtyProblem(item: PosItem, unitId: number | null, qty: number): string | null {
  if (qty <= 0) return 'مقدار باید بیشتر از صفر باشد';
  const unit = soldUnit(item, unitId);
  const decimal = unit.unitId === item.unitId ? item.decimal : false;
  if (!decimal && qty % 1000 !== 0) return `مقدار «${unit.name}» باید عدد صحیح باشد`;
  return null;
}

/** Splits what the customer pays into the request's payments; cash change is computed by the server. */
export type Tender = {
  cash: number;
  card: number;
  transfer: number;
  credit: number;
  /** Paid by QR code through the gateway (always the whole amount at the register). */
  online?: number;
  tendered: number;
};
export function paymentsOf(total: number, t: Omit<Tender, 'cash'>) {
  const online = t.online ?? 0;
  const cash = total - t.card - t.transfer - t.credit - online;
  const payments = [
    { method: 'cash' as const, amount: cash },
    { method: 'card' as const, amount: t.card },
    { method: 'transfer' as const, amount: t.transfer },
    { method: 'credit' as const, amount: t.credit },
    { method: 'online' as const, amount: online },
  ].filter((p) => p.amount > 0);
  const problem =
    cash < 0
      ? 'جمع پرداخت‌ها از مبلغ فاکتور بیشتر است'
      : t.tendered < cash
        ? 'مبلغ دریافتی نقد کمتر از سهم نقدی است'
        : null;
  return { cash, payments, change: Math.max(0, t.tendered - cash), problem };
}

/** Bills a customer is likely to hand over for a cash amount (Rial): the next round 10k/50k/100k/500k/1M Toman. */
export function quickTenders(cash: number): number[] {
  if (cash <= 0) return [];
  const steps = [100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];
  const out = new Set<number>([cash]);
  for (const s of steps) out.add(Math.ceil(cash / s) * s);
  return [...out].sort((a, b) => a - b).slice(0, 5);
}
