// The compact catalog every POS terminal keeps in memory, loaded in one query per sync.

import { type SQL, sql } from 'drizzle-orm';
import type { PosItem } from '#contracts/catalog.ts';
import { type Db, rows } from '#db/client.ts';
import { lineAmount } from '#iran/money.ts';
import { searchKey } from '#iran/text.ts';

type Raw = {
  id: number;
  code: string;
  name: string;
  unit_id: number;
  unit: string;
  decimal: boolean;
  price: number;
  consumer_price: number;
  vat_exempt: boolean;
  scale_code: number | null;
  active: boolean;
  units: { unitId: number; name: string; factor: number; price: number | null }[] | null;
  barcodes: [string, number | null][] | null;
};

/** `where` filters `products p`, e.g. sql`p.is_active` or sql`p.version > ${since}`. */
export async function loadPosItems(db: Db, where: SQL, vatRateBp: number): Promise<PosItem[]> {
  const list = await rows<Raw>(
    db,
    sql`select p.id, p.code, p.name, p.unit_id, u.name as unit, u.is_decimal as decimal, p.sale_price as price,
          p.consumer_price, p.vat_exempt, p.scale_code, p.is_active as active,
          (select json_agg(json_build_object('unitId', pu.unit_id, 'name', uu.name, 'factor', pu.factor, 'price', pu.sale_price))
             from product_units pu join units uu on uu.id = pu.unit_id where pu.product_id = p.id) as units,
          (select json_agg(json_build_array(b.code, b.unit_id)) from barcodes b where b.product_id = p.id) as barcodes
        from products p join units u on u.id = p.unit_id
        where ${where}
        order by p.id`,
  );
  return list.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    key: searchKey(`${p.name} ${p.code}`),
    unitId: p.unit_id,
    unit: p.unit,
    decimal: p.decimal,
    price: p.price,
    consumerPrice: p.consumer_price,
    vatRateBp: p.vat_exempt ? 0 : vatRateBp,
    scaleCode: p.scale_code,
    units: (p.units ?? []).map((u) => ({
      unitId: u.unitId,
      name: u.name,
      factor: Number(u.factor),
      price: u.price ?? lineAmount(p.price, Number(u.factor)),
    })),
    barcodes: p.barcodes ?? [],
    active: p.active,
  }));
}
