/**
 * Demo data for trying the system: a small Iranian supermarket with categories, brands, ~40 products
 * with barcodes, suppliers, customers, visitors, staff accounts (password «demo1234»), a month of
 * purchases and invoices, today's POS shift and some cheques. Runs only on an empty catalog.
 */
import { gtinCheckDigit } from '#barcode/index.ts';
import { addDays, todayIso } from '#iran/jalali.ts';
import { toman } from '#iran/money.ts';
import type { Actor } from '#platform/actor.ts';
import { priceDocument } from '#pricing/index.ts';
import type { System } from './index.ts';

export const DEMO_PASSWORD = 'demo1234';

type P = [
  name: string,
  brand: string | null,
  tomanPrice: number,
  opts?: { unit?: string; weigh?: number; exempt?: boolean; carton?: number },
];

const CATALOG: Record<string, Record<string, P[]>> = {
  لبنیات: {
    شیر: [
      ['شیر کم‌چرب ۱ لیتری', 'پگاه', 52_000],
      ['شیر پرچرب ۱ لیتری', 'میهن', 56_000],
      ['شیر کاکائو ۲۰۰ سی‌سی', 'کاله', 22_000, { carton: 24 }],
    ],
    'ماست و دوغ': [
      ['ماست کم‌چرب ۹۰۰ گرمی', 'پگاه', 68_000],
      ['دوغ گازدار ۱.۵ لیتری', 'آبعلی', 45_000],
    ],
    پنیر: [
      ['پنیر یو اف ۴۰۰ گرمی', 'کاله', 98_000],
      ['پنیر لیقوان فله', null, 520_000, { unit: 'کیلوگرم', weigh: 101 }],
    ],
  },
  نوشیدنی: {
    'نوشابه و آب': [
      ['نوشابه قوطی ۳۳۰ سی‌سی', 'زمزم', 28_000, { carton: 24 }],
      ['آب معدنی ۱.۵ لیتری', 'دماوند', 15_000, { carton: 6 }],
      ['ماءالشعیر لیمویی', 'دلستر', 35_000, { carton: 24 }],
    ],
    آبمیوه: [['آبمیوه پرتقال ۱ لیتری', 'سن‌ایچ', 85_000]],
  },
  خواربار: {
    'برنج و حبوبات': [
      ['برنج هاشمی ۱۰ کیلویی', 'طبیعت', 2_650_000],
      ['عدس ۹۰۰ گرمی', 'گلستان', 165_000],
      ['لوبیا چیتی ۹۰۰ گرمی', 'گلستان', 210_000],
    ],
    'روغن و قند': [
      ['روغن مایع آفتابگردان ۸۱۰ گرمی', 'لادن', 158_000],
      ['روغن جامد ۴ کیلویی', 'اویلا', 690_000],
      ['قند شکسته ۱ کیلویی', 'شاهسوند', 98_000],
      ['شکر ۹۰۰ گرمی', 'گلستان', 72_000],
    ],
    'چای و ادویه': [
      ['چای سیاه ۴۵۰ گرمی', 'گلستان', 420_000],
      ['زعفران ۱ مثقال', 'سحرخیز', 950_000],
    ],
  },
  تنقلات: {
    'چیپس و پفک': [
      ['چیپس ساده بزرگ', 'مزمز', 45_000],
      ['پفک نمکی', 'چی‌توز', 18_000, { carton: 40 }],
    ],
    'بیسکویت و شکلات': [
      ['بیسکویت ساقه طلایی', 'گرجی', 24_000],
      ['شکلات تخته‌ای', 'شیرین‌عسل', 40_000],
    ],
  },
  'شوینده و بهداشتی': {
    شوینده: [
      ['مایع ظرفشویی ۱ لیتری', 'پریل', 95_000],
      ['پودر لباسشویی ۵۰۰ گرمی', 'تاژ', 110_000],
      ['سفیدکننده ۱ لیتری', 'گلرنگ', 48_000],
    ],
    بهداشتی: [
      ['دستمال کاغذی ۱۰۰ برگ', 'تنو', 38_000],
      ['شامپو ۴۰۰ میلی', 'سیو', 175_000],
      ['خمیردندان', 'سیگنال', 89_000],
    ],
  },
  'نان و غلات': {
    نان: [
      ['نان لواش بسته‌ای', null, 30_000, { exempt: true }],
      ['نان تست', 'نان‌آوران', 55_000, { exempt: true }],
    ],
  },
  'میوه و سبزی': {
    میوه: [
      ['سیب قرمز', null, 85_000, { unit: 'کیلوگرم', weigh: 201, exempt: true }],
      ['موز', null, 140_000, { unit: 'کیلوگرم', weigh: 202, exempt: true }],
      ['گوجه فرنگی', null, 45_000, { unit: 'کیلوگرم', weigh: 203, exempt: true }],
    ],
  },
};

/** A well-formed EAN-13 in Iran's GS1 range (626) — demo only. */
const demoBarcode = (n: number) => {
  const body = `6260${String(100_000_00 + n * 7919).slice(-8)}`;
  return body + gtinCheckDigit(body);
};

export async function seedDemo(s: System, admin: Actor): Promise<boolean> {
  if ((await s.catalog.list({ pageSize: 1 })).total > 0) return false;
  const today = todayIso();
  const settings = await s.settings.get();
  await s.settings.update(admin, {
    ...settings,
    demo: true,
    store: {
      ...settings.store,
      name: 'سوپرمارکت نمونه',
      phone: '021-88001234',
      address: 'تهران، خیابان ولیعصر، نرسیده به میدان ونک، پلاک ۱۲۳',
      economicCode: '411111111111',
    },
    club: { ...settings.club, enabled: true, welcomePoints: 50, birthdayPoints: 200 },
  });

  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  const brandIds = new Map<string, number>();
  const products: { id: number; price: number; weighed: boolean; exempt: boolean }[] = [];
  let n = 0;
  for (const [groupName, subs] of Object.entries(CATALOG)) {
    const group = await s.catalog.createCategory(admin, { name: groupName });
    for (const [subName, items] of Object.entries(subs)) {
      const sub = await s.catalog.createCategory(admin, { name: subName, parentId: group.id });
      for (const [name, brand, price, o = {}] of items) {
        if (brand && !brandIds.has(brand))
          brandIds.set(brand, (await s.catalog.createBrand(admin, { name: brand })).id);
        const salePrice = toman(price);
        const { id } = await s.catalog.create(admin, {
          name: brand ? `${name} ${brand}` : name,
          categoryId: sub.id,
          brandId: brand ? brandIds.get(brand) : null,
          unitId: units[o.unit ?? 'عدد']!,
          salePrice,
          wholesalePrice: Math.round((salePrice * 0.85) / 1100) * 1000,
          consumerPrice: o.weigh ? 0 : Math.round((salePrice * 1.08) / 1000) * 1000,
          vatExempt: o.exempt ?? false,
          isWeighable: Boolean(o.weigh),
          scaleCode: o.weigh ?? null,
          minStock: o.weigh ? 5_000 : 12_000,
          units: o.carton ? [{ unitId: units['کارتن']!, factor: o.carton * 1000 }] : [],
          barcodes: o.weigh ? [] : [{ code: demoBarcode(++n) }],
        });
        products.push({ id, price: salePrice, weighed: Boolean(o.weigh), exempt: o.exempt ?? false });
      }
    }
  }

  const party = async (name: string, extra: Record<string, unknown>) =>
    (await s.parties.create(admin, { name, ...extra })).id;
  const suppliers = [
    await party('شرکت پخش البرز', { kind: 'company', isSupplier: true, mobile: '09121234567' }),
    await party('پخش سراسری کاله', { kind: 'company', isSupplier: true }),
    await party('بنکداری حاج رضا', { isSupplier: true, mobile: '09351234567' }),
  ];
  const visitorA = await party('علی رضایی (ویزیتور)', {
    isVisitor: true,
    commissionBp: 150,
    mobile: '09131112233',
  });
  const visitorB = await party('مریم احمدی (ویزیتور)', { isVisitor: true, commissionBp: 200 });
  const customers = [
    await party('رستوران شاندیز', {
      kind: 'company',
      isCustomer: true,
      creditLimit: toman(300_000_000),
      visitorId: visitorA,
    }),
    await party('کافه نارنج', { isCustomer: true, creditLimit: toman(100_000_000), visitorId: visitorA }),
    await party('سوپر محله یاس', { isCustomer: true, visitorId: visitorB }),
    await party('آقای محمدی', { isCustomer: true, mobile: '09121111111', creditLimit: toman(2_000_000) }),
  ];

  const role = (code: string) => s.auth.roleIdByCode(code);
  const user = async (username: string, fullName: string, code: string, partyId: number | null = null) =>
    s.auth.createUser(admin, {
      username,
      fullName,
      roleId: await role(code),
      partyId,
      password: DEMO_PASSWORD,
    });
  const cashier = (await s.auth.actorOf((await user('cashier', 'زهرا کریمی', 'cashier')).id))!;
  await user('manager', 'محمد حسینی', 'manager');
  await user('accountant', 'نرگس موسوی', 'accountant');
  await user('warehouse', 'حسن جعفری', 'warehouse');
  await user('purchaser', 'امیر نوری', 'purchaser');
  const visitorUser = (await s.auth.actorOf((await user('visitor', 'علی رضایی', 'visitor', visitorA)).id))!;
  await user('auditor', 'دفتر حسابرسی', 'auditor');

  const warehouseId = (await s.inventory.listWarehouses())[0]!.id;
  const cashBoxId = (await s.treasury.listCashBoxes())[0]!.id;
  const bank = await s.treasury.createBankAccount(admin, {
    name: 'ملت جاری فروشگاه',
    bankName: 'ملت',
    accountNo: '1234567890',
    iban: 'IR160120000000001234567890',
  });
  const [register] = await s.sales.listRegisters();
  await s.sales.updateRegister(admin, register!.id, {
    name: register!.name,
    warehouseId,
    cashBoxId,
    bankAccountId: bank.id,
  });
  await s.sales.createRegister(admin, { name: 'صندوق ۲', warehouseId, cashBoxId, bankAccountId: bank.id });

  // Stock up a month ago, then a month of wholesale invoices.
  const start = addDays(today, -32);
  for (const [i, supplierId] of suppliers.entries()) {
    const mine = products.filter((_, k) => k % suppliers.length === i);
    await s.purchasing.create(admin, {
      date: start,
      supplierId,
      warehouseId,
      supplierRef: `F-${1400 + i}`,
      lines: mine.map((p) => ({
        productId: p.id,
        qty: p.weighed ? 80_000 : 120_000,
        unitCost: Math.round((p.price * 0.7) / 1100) * 1000,
      })),
    });
  }
  await s.treasury.createDoc(admin, {
    kind: 'payment',
    date: addDays(start, 2),
    partyId: suppliers[0]!,
    items: [
      { method: 'bank', bankAccountId: bank.id, amount: toman(40_000_000), reference: '7788' },
      {
        method: 'cheque',
        bankAccountId: bank.id,
        cheque: {
          serialNo: '334455',
          bankName: 'ملت',
          dueDate: addDays(today, 5),
          amount: toman(25_000_000),
          sayadId: '1234567890123456',
        },
      },
    ],
  });
  await s.db.transaction(async (tx) => {
    await s.accounting.post(tx, admin, {
      date: start,
      description: 'آورده نقدی مؤسس',
      source: 'manual',
      entries: [
        { account: 'bank', detail: { kind: 'bank', refId: bank.id }, amount: toman(150_000_000) },
        { account: 'capital', amount: -toman(150_000_000) },
      ],
    });
  });
  const packaged = products.filter((p) => !p.weighed);
  for (let day = 30; day >= 1; day -= 3) {
    const customerId = customers[day % 3]!; // the walk-in customer (last) buys at the register only
    await s.sales.createInvoice(admin, {
      date: addDays(today, -day),
      customerId,
      warehouseId,
      lines: [0, 1, 2].map((k) => ({
        productId: packaged[(day + k * 5) % packaged.length]!.id,
        qty: (2 + ((day + k) % 4)) * 1000,
      })),
    });
  }
  await s.treasury.createDoc(admin, {
    kind: 'receipt',
    date: addDays(today, -4),
    partyId: customers[0]!,
    items: [
      {
        method: 'cheque',
        cheque: {
          serialNo: '778899',
          bankName: 'صادرات',
          dueDate: addDays(today, 3),
          amount: toman(8_000_000),
          sayadId: '9876543210987654',
        },
      },
      { method: 'cash', cashBoxId, amount: toman(1_500_000) },
    ],
  });

  // Today at the registers: one closed shift. Totals are priced exactly as a POS terminal does.
  const { tax, pos } = await s.settings.get();
  // Club members who joined at the register; some of today's receipts are theirs.
  const members: number[] = [];
  for (const [name, mobile, birthday] of [
    ['مریم احمدی', '09121112233', '07-15'],
    ['علی رضایی', '09351234567', null],
    ['سارا کریمی', '09191234567', '01-02'],
    ['رضا موسوی', '09031234567', null],
  ] as const)
    members.push((await s.loyalty.join(cashier, { name, mobile, birthday })).partyId);
  const shift = await s.sales.openShift(cashier, { registerId: register!.id, openingCash: toman(2_000_000) });
  for (let r = 0; r < 24; r++) {
    const picked = [0, 1, 2, 3]
      .slice(0, 1 + (r % 4))
      .map((k) => products[(r * 3 + k * 7) % products.length]!);
    const lines = [...new Set(picked)].map((p, k) => ({
      productId: p.id,
      qty: p.weighed ? 500 + ((r * 137) % 1500) : 1_000 * (1 + ((r + k) % 3)),
    }));
    const { total } = priceDocument({
      lines: lines.map((l, k) => ({
        unitPrice: picked[k]!.price,
        qtyMilli: l.qty,
        vatRateBp: picked[k]!.exempt ? 0 : tax.vatRateBp,
      })),
      vatInclusive: true,
      rounding: { step: pos.roundingStep, mode: pos.roundingMode },
    });
    await s.sales.posSale(cashier, {
      clientUuid: `demo-${today}-${r}`,
      shiftId: shift.id,
      customerId: r % 3 === 1 ? members[r % members.length] : undefined,
      lines,
      payments: [{ method: r % 3 === 0 ? 'card' : 'cash', amount: total }],
    });
  }
  const summary = await s.sales.shiftSummary(shift.id);
  await s.sales.closeShift(cashier, shift.id, { countedCash: summary.expectedCash });

  await s.visitors.createOrder(visitorUser, {
    customerId: customers[1]!,
    lines: packaged.slice(0, 4).map((p) => ({ productId: p.id, qty: 6_000 })),
    note: 'تحویل صبح',
  });
  return true;
}
