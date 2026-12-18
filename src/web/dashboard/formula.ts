// Formulas for custom dashboard widgets: «(فروش - خرید) / رسید» and the like. A small parser of its
// own (no eval): numbers in Persian or Latin digits, the store's figures by their Persian or English
// names, + − × ÷ and parentheses, % after a number, and min, max, abs and round. A division by zero
// gives no figure rather than infinity. Pure, so it is tested without a browser.

import { toEnDigits } from '#iran/text.ts';

/** Figures a formula can use: summed over the widget's period, except the balances (as of now). */
export const VARIABLES = {
  sales: { fa: 'فروش', hint: 'فروش خالص، بدون مالیات (مرجوعی کم شده)', kind: 'money', daily: true },
  profit: { fa: 'سود', hint: 'سود ناخالص فروش', kind: 'money', daily: true },
  receipts: { fa: 'رسید', hint: 'تعداد رسیدها و فاکتورهای فروش', kind: 'count', daily: true },
  returns: { fa: 'مرجوعی', hint: 'مبلغ مرجوعی، بدون مالیات', kind: 'money', daily: true },
  purchases: { fa: 'خرید', hint: 'خرید خالص، بدون مالیات', kind: 'money', daily: true },
  expenses: { fa: 'هزینه', hint: 'هزینه‌های ثبت‌شده (اجاره، حقوق، قبوض…)', kind: 'money', daily: true },
  days: { fa: 'روز', hint: 'تعداد روزهای دوره', kind: 'count', daily: true },
  cash: { fa: 'نقد', hint: 'موجودی صندوق‌ها و بانک‌ها، همین حالا', kind: 'money', daily: false },
  receivables: { fa: 'مطالبات', hint: 'طلب از مشتریان، همین حالا', kind: 'money', daily: false },
  payables: { fa: 'بدهی', hint: 'بدهی به تأمین‌کنندگان، همین حالا', kind: 'money', daily: false },
} as const;
export type Variable = keyof typeof VARIABLES;
export type Values = Partial<Record<Variable, number>>;

const BY_NAME = new Map<string, Variable>(
  (Object.keys(VARIABLES) as Variable[]).flatMap((k) => [
    [k.toLowerCase(), k],
    [VARIABLES[k].fa, k],
  ]),
);
const FUNCTIONS = {
  min: (a: number[]) => Math.min(...a),
  max: (a: number[]) => Math.max(...a),
  abs: (a: number[]) => Math.abs(a[0]!),
  round: (a: number[]) => Math.round(a[0]!),
} as const;
const FUNCTION_NAMES: Record<string, keyof typeof FUNCTIONS> = {
  min: 'min',
  max: 'max',
  abs: 'abs',
  round: 'round',
  کمینه: 'min',
  بیشینه: 'max',
  قدرمطلق: 'abs',
  گرد: 'round',
};

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'var'; name: Variable }
  | { k: 'neg'; e: Expr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr }
  | { k: 'fn'; name: keyof typeof FUNCTIONS; args: Expr[] };

export class FormulaError extends Error {}

type Token = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenize(source: string): Token[] {
  const s = toEnDigits(source)
    .replace(/[×✕]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/٫/g, '.')
    .replace(/[،٬]/g, ',');
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/\s|\u200c/.test(c)) {
      i++;
    } else if (/[\d.]/.test(c)) {
      const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i))!;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if ('+-*/(),%'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
    } else if (/[\p{L}_]/u.test(c)) {
      const m = /^[\p{L}\p{M}_\u200c\d]+/u.exec(s.slice(i))!;
      out.push({ t: 'id', v: m[0].replace(/\u200c/g, '') });
      i += m[0].length;
    } else {
      throw new FormulaError(`نویسه «${c}» در فرمول شناخته نشد`);
    }
  }
  return out;
}

/** The formula as a tree, or a FormulaError that says in Persian what is wrong. */
export function parseFormula(source: string): Expr {
  const tokens = tokenize(source);
  if (!tokens.length) throw new FormulaError('فرمول خالی است');
  let at = 0;
  const peek = () => tokens[at];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(v === ')' ? 'پرانتز بسته نشده' : `«${v}» لازم است`);
    at++;
  };

  const primary = (): Expr => {
    const tok = peek();
    if (!tok) throw new FormulaError('فرمول ناتمام است');
    if (tok.t === 'num') {
      at++;
      if (isOp('%')) {
        at++;
        return { k: 'num', v: tok.v / 100 };
      }
      return { k: 'num', v: tok.v };
    }
    if (tok.t === 'id') {
      at++;
      const fn = FUNCTION_NAMES[tok.v.toLowerCase()];
      if (fn && isOp('(')) {
        at++;
        const args = [expr()];
        while (isOp(',')) {
          at++;
          args.push(expr());
        }
        expect(')');
        if ((fn === 'abs' || fn === 'round') && args.length !== 1)
          throw new FormulaError(`${tok.v} یک عدد می‌گیرد`);
        return { k: 'fn', name: fn, args };
      }
      const name = BY_NAME.get(tok.v.toLowerCase());
      if (!name) throw new FormulaError(`«${tok.v}» شناخته نشد`);
      return { k: 'var', name };
    }
    if (tok.v === '(') {
      at++;
      const e = expr();
      expect(')');
      return e;
    }
    if (tok.v === '-' || tok.v === '+') {
      at++;
      const e = primary();
      return tok.v === '-' ? { k: 'neg', e } : e;
    }
    throw new FormulaError(`«${tok.v}» این‌جا نمی‌آید`);
  };
  const term = (): Expr => {
    let a = primary();
    while (isOp('*') || isOp('/')) {
      const op = (tokens[at++] as { v: '*' | '/' }).v;
      a = { k: 'bin', op, a, b: primary() };
    }
    return a;
  };
  const expr = (): Expr => {
    let a = term();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[at++] as { v: '+' | '-' }).v;
      a = { k: 'bin', op, a, b: term() };
    }
    return a;
  };
  const tree = expr();
  if (at < tokens.length) throw new FormulaError(`«${(tokens[at] as { v: string | number }).v}» اضافه است`);
  return tree;
}

/** The figure, or null where it has none (a division by zero, a figure not known). */
export function evaluate(e: Expr, values: Values): number | null {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'var':
      return values[e.name] ?? null;
    case 'neg': {
      const v = evaluate(e.e, values);
      return v === null ? null : -v;
    }
    case 'bin': {
      const a = evaluate(e.a, values);
      const b = evaluate(e.b, values);
      if (a === null || b === null) return null;
      if (e.op === '/') return b === 0 ? null : a / b;
      return e.op === '+' ? a + b : e.op === '-' ? a - b : a * b;
    }
    case 'fn': {
      const args = e.args.map((x) => evaluate(x, values));
      if (args.some((x) => x === null)) return null;
      return FUNCTIONS[e.name](args as number[]);
    }
  }
}

/** The figures a formula uses. */
export function variablesOf(e: Expr): Set<Variable> {
  const out = new Set<Variable>();
  const walk = (x: Expr) => {
    if (x.k === 'var') out.add(x.name);
    else if (x.k === 'neg') walk(x.e);
    else if (x.k === 'bin') {
      walk(x.a);
      walk(x.b);
    } else if (x.k === 'fn') x.args.forEach(walk);
  };
  walk(e);
  return out;
}

/** Whether every figure in it can be drawn day by day (balances are only known as of now). */
export const isDaily = (e: Expr) => [...variablesOf(e)].every((v) => VARIABLES[v].daily);

/** Parses without throwing: the tree, or the message to show beside the field. */
export function tryParse(source: string): { expr: Expr; error: null } | { expr: null; error: string } {
  try {
    return { expr: parseFormula(source), error: null };
  } catch (e) {
    return { expr: null, error: e instanceof FormulaError ? e.message : 'فرمول نادرست است' };
  }
}
