/**
 * Demo stores for a marketplace with none (MARKET_DEMO=true): a few neighbourhood shops with their
 * shelves, published through the same steps a real store's server takes. While the demo runs, each
 * shop "calls in" every minute, as a store's server would, so they stay open.
 */
import type { MarketListing, MarketProfile } from '#contracts/market.ts';
import type { Market } from './market.ts';

type DemoStore = { name: string; city: string; profile: Partial<MarketProfile>; featured?: boolean };

const STORES: DemoStore[] = [
  {
    name: 'سوپرمارکت برادران رضایی',
    city: 'تهران',
    featured: true,
    profile: {
      tagline: 'میوه و سبزی تازه هر صبح از میدان',
      about: 'سوپرمارکت خانوادگی محله از سال ۱۳۷۲؛ لبنیات و نان تازه هر روز.',
      phone: '02144556677',
      address: 'تهران، صادقیه، بلوار آیت‌الله کاشانی، پلاک ۱۲۰',
      areas: [
        { name: 'صادقیه', fee: 0, minutes: 25 },
        { name: 'آریاشهر', fee: 150_000, minutes: 35 },
        { name: 'ستارخان', fee: 250_000, minutes: 45 },
      ],
      minOrder: 1_000_000,
      freeDeliveryFrom: 5_000_000,
    },
  },
  {
    name: 'هایپر محله گلستان',
    city: 'تهران',
    profile: {
      tagline: 'همه‌چیز برای خانه، با تخفیف هر هفته',
      phone: '02188776655',
      address: 'تهران، شهرک غرب، بلوار فرحزادی',
      areas: [
        { name: 'شهرک غرب', fee: 200_000, minutes: 40 },
        { name: 'سعادت‌آباد', fee: 300_000, minutes: 50 },
      ],
      minOrder: 2_000_000,
      freeDeliveryFrom: 8_000_000,
    },
  },
  {
    name: 'بقالی آقا مهدی',
    city: 'تهران',
    profile: {
      tagline: 'نزدیک‌ترین بقالی به شما',
      phone: '09121234567',
      areas: [
        { name: 'ستارخان', fee: 100_000, minutes: 20 },
        { name: 'صادقیه', fee: 150_000, minutes: 30 },
      ],
      minOrder: 500_000,
      freeDeliveryFrom: null,
      payOnline: false,
    },
  },
  {
    name: 'سوپر پروتئین البرز',
    city: 'کرج',
    profile: {
      tagline: 'گوشت و مرغ تازه، بسته‌بندی بهداشتی',
      phone: '02632223344',
      areas: [
        { name: 'گوهردشت', fee: 200_000, minutes: 35 },
        { name: 'عظیمیه', fee: 200_000, minutes: 35 },
      ],
      minOrder: 1_500_000,
      freeDeliveryFrom: 6_000_000,
    },
  },
];

/** [name, category, brand, unit, step, price in Toman, list price in Toman or 0] */
const SHELF: [string, string, string | null, string, number, number, number][] = [
  ['شیر کم‌چرب ۱ لیتری', 'لبنیات', 'پگاه', 'عدد', 1000, 48_000, 52_000],
  ['ماست پرچرب ۹۰۰ گرمی', 'لبنیات', 'دامداران', 'عدد', 1000, 89_000, 0],
  ['پنیر سفید ۴۰۰ گرمی', 'لبنیات', 'کاله', 'عدد', 1000, 135_000, 149_000],
  ['کره حیوانی ۱۰۰ گرمی', 'لبنیات', 'پگاه', 'عدد', 1000, 98_000, 0],
  ['دوغ گازدار ۱٫۵ لیتری', 'لبنیات', 'آبعلی', 'عدد', 1000, 52_000, 0],
  ['تخم‌مرغ ۱۲ عددی', 'لبنیات', null, 'بسته', 1000, 165_000, 0],
  ['سیب قرمز', 'میوه و سبزی', null, 'کیلوگرم', 500, 85_000, 0],
  ['پرتقال تامسون', 'میوه و سبزی', null, 'کیلوگرم', 500, 72_000, 80_000],
  ['موز', 'میوه و سبزی', null, 'کیلوگرم', 500, 160_000, 0],
  ['گوجه‌فرنگی', 'میوه و سبزی', null, 'کیلوگرم', 500, 45_000, 0],
  ['خیار گلخانه‌ای', 'میوه و سبزی', null, 'کیلوگرم', 500, 38_000, 0],
  ['سیب‌زمینی', 'میوه و سبزی', null, 'کیلوگرم', 1000, 32_000, 0],
  ['سبزی خوردن', 'میوه و سبزی', null, 'بسته', 1000, 40_000, 0],
  ['نان بربری', 'نان', null, 'عدد', 1000, 15_000, 0],
  ['نان سنگک', 'نان', null, 'عدد', 1000, 25_000, 0],
  ['نان تست سبوس‌دار', 'نان', 'نان آوران', 'بسته', 1000, 68_000, 0],
  ['برنج ایرانی طارم ۵ کیلویی', 'خواربار', 'خاطره', 'کیسه', 1000, 1_450_000, 1_600_000],
  ['روغن مایع ۱٫۸ لیتری', 'خواربار', 'لادن', 'عدد', 1000, 289_000, 0],
  ['ماکارونی ۷۰۰ گرمی', 'خواربار', 'زر ماکارون', 'بسته', 1000, 58_000, 63_000],
  ['رب گوجه‌فرنگی ۸۰۰ گرمی', 'خواربار', 'چین‌چین', 'عدد', 1000, 112_000, 0],
  ['عدس ۹۰۰ گرمی', 'خواربار', 'گلستان', 'بسته', 1000, 145_000, 0],
  ['چای ایرانی ۴۵۰ گرمی', 'خواربار', 'رفاه', 'بسته', 1000, 320_000, 0],
  ['شکر ۹۰۰ گرمی', 'خواربار', 'گلستان', 'بسته', 1000, 79_000, 0],
  ['آب معدنی ۱٫۵ لیتری', 'نوشیدنی', 'دماوند', 'عدد', 1000, 14_000, 0],
  ['نوشابه خانواده', 'نوشیدنی', 'زمزم', 'عدد', 1000, 42_000, 0],
  ['آبمیوه پرتقال ۱ لیتری', 'نوشیدنی', 'سن‌ایچ', 'عدد', 1000, 86_000, 95_000],
  ['چیپس ساده', 'تنقلات', 'مزمز', 'عدد', 1000, 35_000, 0],
  ['بیسکویت پتی‌بور', 'تنقلات', 'گرجی', 'بسته', 1000, 28_000, 0],
  ['شکلات تلخ ۷۰٪', 'تنقلات', 'پارمیدا', 'عدد', 1000, 75_000, 0],
  ['پسته اکبری ۲۵۰ گرمی', 'تنقلات', null, 'بسته', 1000, 640_000, 690_000],
  ['مایع ظرفشویی ۱ لیتری', 'شوینده', 'پریل', 'عدد', 1000, 79_000, 0],
  ['پودر لباسشویی ۵۰۰ گرمی', 'شوینده', 'سافتلن', 'عدد', 1000, 115_000, 129_000],
  ['دستمال کاغذی ۱۰۰ برگ', 'شوینده', 'تنو', 'بسته', 1000, 39_000, 0],
  ['مرغ کامل', 'گوشت و مرغ', null, 'کیلوگرم', 500, 280_000, 0],
  ['سینه مرغ', 'گوشت و مرغ', null, 'کیلوگرم', 500, 390_000, 0],
  ['گوشت چرخ‌کرده', 'گوشت و مرغ', null, 'کیلوگرم', 500, 950_000, 1_020_000],
];

const listingsFor = (index: number): MarketListing[] =>
  SHELF.filter((_, i) => (i + index) % (index === 3 ? 1 : 4) !== 0 || index === 0).map(
    ([name, category, brand, unit, step, price, list], i) => ({
      ref: String(100 + i),
      name,
      category,
      brand,
      description: null,
      unit,
      step,
      price: (price + index * 1000) * 10,
      listPrice: list ? list * 10 : null,
      stock: i % 11 === 7 ? 0 : (unit === 'کیلوگرم' ? 30 : 40) * 1000,
      barcode: null,
      photo: null,
    }),
  );

/** Fills an empty marketplace; returns a stop function for the shops' keep-alive. */
export async function seedMarketDemo(market: Market): Promise<() => void> {
  if ((await market.operatorStores()).length === 0)
    for (const [i, s] of STORES.entries()) {
      const { id, code } = await market.registerStore({ name: s.name, city: s.city });
      const conn = await market.connect({ code });
      const store = await market.storeOfKey(conn.key);
      await market.setProfile(store, {
        name: s.name,
        city: s.city,
        open: true,
        hours: [],
        payOnline: true,
        payOnDelivery: true,
        gateway: { provider: 'simulator', merchantId: '', sandbox: true },
        ...s.profile,
      });
      await market.syncListings(store, { upsert: listingsFor(i) });
      if (i === 0)
        await market.setCoupons(store, {
          coupons: [
            { code: 'SALAM', kind: 'percent', value: 10, maxDiscount: 300_000, firstOrderOnly: true },
          ],
        });
      if (s.featured) await market.setFeatured(id, true);
    }
  // Demo shops have no server behind them: keep them reachable as if theirs called in.
  await market.demoKeepAlive();
  const timer = setInterval(() => void market.demoKeepAlive().catch(() => undefined), 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
