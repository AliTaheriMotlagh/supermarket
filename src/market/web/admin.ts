/** The operator's pages: register stores and hand out connect codes, feature or suspend, see orders. */
import { MARKET_ORDER_STATUS } from '#contracts/market.ts';
import type { Market, OrderView } from '../market.ts';
import { dateTime, type Frame, fa, field, type Html, h, money, notice, page, raw, timeAgo } from './html.ts';

type OperatorStore = Awaited<ReturnType<Market['operatorStores']>>[number];

export function adminLoginPage(frame: Frame, error: string | null): Html {
  return page(
    { ...frame, focused: true },
    { title: 'ورود گرداننده بازار', description: 'ورود گرداننده', noindex: true },
    h`<div class="wrap narrow">
  <h1 class="page-title">ورود گرداننده بازار</h1>
  ${error ? notice('bad', error) : ''}
  <form class="panel login" method="post" action="/admin/login">
    ${field({ name: 'password', label: 'گذرواژه', type: 'password', attrs: raw('autocomplete="current-password" required autofocus') })}
    <button class="btn btn-big">ورود</button>
  </form>
</div>`,
  );
}

export function adminPage(
  frame: Frame,
  data: {
    stores: OperatorStore[];
    orders: OrderView[];
    issued: { name: string; code: string } | null;
    error: string | null;
  },
): Html {
  const today = new Date().toISOString().slice(0, 10);
  const todays = data.orders.filter((o) => o.placedAt.startsWith(today));
  const delivered = data.orders.filter((o) => o.state === 'delivered');
  return page(
    { ...frame, focused: true },
    { title: 'گرداننده بازار', description: 'مدیریت بازار', noindex: true },
    h`<div class="wrap">
  <h1 class="page-title">گرداننده ${frame.market}</h1>
  ${data.error ? notice('bad', data.error) : ''}
  ${
    data.issued
      ? h`<section class="panel" aria-labelledby="code-title">
    <h2 id="code-title" class="panel-title">کد اتصال ${data.issued.name}</h2>
    <p class="code">${data.issued.code.replace(/(\d{5})(\d{5})/, '$1 $2')}</p>
    <p class="muted">این کد را به صاحب فروشگاه بدهید تا در نرم‌افزار فروشگاه، بخش «فروشگاه اینترنتی» وارد کند. کد یک بار مصرف است و تا هفت روز اعتبار دارد؛ دوباره نمایش داده نمی‌شود.</p>
  </section>`
      : ''
  }
  <section class="admin-stats" aria-label="خلاصه">
    <div><span class="muted">فروشگاه‌ها</span><b>${fa(data.stores.length)}</b></div>
    <div><span class="muted">باز همین حالا</span><b>${fa(data.stores.filter((s) => s.open).length)}</b></div>
    <div><span class="muted">سفارش‌های امروز</span><b>${fa(todays.length)}</b></div>
    <div><span class="muted">تحویل‌شده (۱۰۰ سفارش آخر)</span><b>${money(delivered.reduce((t, o) => t + o.total, 0))}</b></div>
  </section>
  <section class="block">
    <h2 class="block-title">ثبت فروشگاه تازه</h2>
    <form class="panel row" method="post" action="/admin/stores">
      ${field({ name: 'name', label: 'نام فروشگاه', attrs: raw('required') })}
      ${field({ name: 'city', label: 'شهر', attrs: raw('required') })}
      <button class="btn">ثبت و گرفتن کد اتصال</button>
    </form>
  </section>
  <section class="block">
    <h2 class="block-title">فروشگاه‌ها</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>فروشگاه</th><th>شهر</th><th>وضعیت</th><th>آخرین تماس</th><th>کالا</th><th>سفارش</th><th>فروش تحویل‌شده</th><th></th></tr></thead>
      <tbody>${data.stores.map(
        (s) => h`<tr>
        <td><a href="/s/${s.slug}">${s.name}</a>${s.featured ? ' ★' : ''}</td>
        <td>${s.city}</td>
        <td>${s.status === 'pending' ? 'منتظر اتصال' : s.status === 'suspended' ? 'معلق' : s.open ? 'باز' : (s.closedReason ?? '')}</td>
        <td>${s.seenAt ? timeAgo(s.seenAt) : '—'}</td>
        <td>${fa(s.products)}</td>
        <td>${fa(s.orders)}</td>
        <td>${money(s.sales)}</td>
        <td>
          <form method="post" action="/admin/stores/${s.id}/code"><button class="btn btn-quiet btn-sm">کد اتصال تازه</button></form>
          <form method="post" action="/admin/stores/${s.id}/feature"><input type="hidden" name="on" value="${s.featured ? '0' : '1'}"><button class="btn btn-quiet btn-sm">${s.featured ? 'برداشتن از برگزیده' : 'برگزیده'}</button></form>
          ${
            s.status === 'suspended'
              ? h`<form method="post" action="/admin/stores/${s.id}/status"><input type="hidden" name="status" value="active"><button class="btn btn-quiet btn-sm">فعال کردن</button></form>`
              : s.status === 'active'
                ? h`<form method="post" action="/admin/stores/${s.id}/status"><input type="hidden" name="status" value="suspended"><button class="btn btn-quiet btn-sm">تعلیق</button></form>`
                : ''
          }
        </td>
      </tr>`,
      )}</tbody>
    </table></div>
  </section>
  <section class="block">
    <h2 class="block-title">آخرین سفارش‌ها</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>شماره</th><th>فروشگاه</th><th>مشتری</th><th>زمان</th><th>وضعیت</th><th>مبلغ</th></tr></thead>
      <tbody>${data.orders.map(
        (o) =>
          h`<tr><td>${fa(o.number)}</td><td>${o.storeName}</td><td>${o.customer.name}</td><td>${dateTime(o.placedAt)}</td><td><span class="state state-${o.state}">${o.state === 'unpaid' ? 'پرداخت نشده' : MARKET_ORDER_STATUS[o.state]}</span></td><td>${money(o.total)}</td></tr>`,
      )}</tbody>
    </table></div>
  </section>
  <form method="post" action="/admin/logout"><button class="btn btn-quiet">خروج</button></form>
</div>`,
  );
}
