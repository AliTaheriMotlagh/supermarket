// Moving weighted average costing over the append-only stock ledger.
//
// Each (warehouse, product) keeps a running quantity and value in stock_levels (maintained by a DB
// trigger from stock_moves). An outgoing move takes value in proportion to quantity; taking the last
// unit takes exactly the remaining value, so no rounding residue is left behind. With no stock on hand
// the product's last purchase cost is used.

import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '#db/client.ts';
import { products, stockLevels, stockMoves } from '#db/schema.ts';
import { lineAmount, mulDiv } from '#iran/money.ts';
import { formatQty } from '#iran/quantity.ts';
import { rule } from '#platform/errors.ts';

export type Move = {
  productId: number;
  /** Signed, in thousandths of the base unit: positive = in, negative = out. */
  qty: number;
  /** Known value of an incoming move (purchase cost, original cost of a return). Omit to use average cost. */
  value?: number;
};

export type MoveRequest = {
  docType: string;
  docId: number;
  date: string;
  warehouseId: number;
  moves: Move[];
  /** Refuse moves that would leave negative stock. */
  forbidNegative: boolean;
};

/** Writes the moves and returns the signed value of each (its cost), in input order. */
export async function applyMoves(tx: Db, req: MoveRequest): Promise<number[]> {
  const moves = req.moves.filter((m) => m.qty !== 0);
  if (moves.length === 0) return req.moves.map(() => 0);
  const ids = [...new Set(moves.map((m) => m.productId))];
  const levels = await tx
    .select({ productId: stockLevels.productId, qty: stockLevels.qty, value: stockLevels.value })
    .from(stockLevels)
    .where(and(eq(stockLevels.warehouseId, req.warehouseId), inArray(stockLevels.productId, ids)))
    .for('update');
  const info = await tx
    .select({ id: products.id, name: products.name, lastCost: products.lastCost })
    .from(products)
    .where(inArray(products.id, ids));
  const product = new Map(info.map((p) => [p.id, p]));
  const state = new Map(levels.map((l) => [l.productId, { qty: l.qty, value: l.value }]));

  const values = req.moves.map((m) => {
    if (m.qty === 0) return 0;
    const p = product.get(m.productId);
    if (!p) throw rule('کالای سند پیدا نشد');
    let cur = state.get(m.productId);
    if (!cur) {
      cur = { qty: 0, value: 0 };
      state.set(m.productId, cur);
    }
    const atAverage = (qty: number) =>
      cur.qty > 0 ? mulDiv(cur.value, qty, cur.qty) : lineAmount(p.lastCost, qty);
    let value: number;
    if (m.qty > 0) value = m.value ?? atAverage(m.qty);
    else {
      if (req.forbidNegative && cur.qty + m.qty < 0)
        throw rule(
          `موجودی «${p.name}» کافی نیست (موجود ${formatQty(Math.max(cur.qty, 0))}، درخواست ${formatQty(-m.qty)})`,
        );
      value = cur.qty + m.qty === 0 ? -cur.value : -atAverage(-m.qty);
    }
    cur.qty += m.qty;
    cur.value += value;
    return value;
  });

  await tx.insert(stockMoves).values(
    req.moves.flatMap((m, i) =>
      m.qty === 0
        ? []
        : [
            {
              date: req.date,
              warehouseId: req.warehouseId,
              productId: m.productId,
              qty: m.qty,
              value: values[i]!,
              docType: req.docType,
              docId: req.docId,
            },
          ],
    ),
  );
  return values;
}
