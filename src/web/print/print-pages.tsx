// Print views. Each loads its document, prints itself once (the browser's print dialog), and can be
// printed again from the bar on top, which is hidden on paper. Checkout receipts follow the thermal
// paper width in settings (58 or 80 mm); invoices, purchases and vouchers are A4 with the store's
// legal details; labels come from the label page (barcode stickers or shelf labels).

import { Printer } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import type { Voucher } from '#contracts/accounting.ts';
import type { SaleTaxInfo } from '#contracts/moadian.ts';
import type { OnlineOrder } from '#contracts/online.ts';
import type { Party } from '#contracts/parties.ts';
import type { Purchase } from '#contracts/purchasing.ts';
import { PAYMENT_METHODS, type Quote, type SaleDetail, type ShiftSummary } from '#contracts/sales.ts';
import type { PrintTemplate, Settings } from '#contracts/settings.ts';
import type { TreasuryDoc } from '#contracts/treasury.ts';
import { formatJalali, formatJalaliDateTime } from '#iran/jalali.ts';
import { formatMoney, lineAmount } from '#iran/money.ts';
import { formatQty } from '#iran/quantity.ts';
import { amountToWords } from '#iran/words.ts';
import { Barcode, Button, cx, fa } from '#ui/index.ts';
import { printNow } from '../lib/desktop.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { LABEL_SIZES, type LabelItem, readLabelJob, TEST_BARCODE } from '../lib/labels.ts';
import { readTableJob } from '../lib/print-job.ts';
import { useSession } from '../lib/session.tsx';
import {
  accentStyle,
  documentPage,
  documentStyle,
  PRODUCT_CODE,
  PrintLayoutProvider,
  sheetStyle,
  usePrintLayout,
  useStorePrintLayout,
} from './layout.tsx';
import { sampleQuote, sampleSale } from './sample.ts';

const money = (rial: number) => formatMoney(rial, { label: false });

/** Prints once when `ready` turns true, after fonts and pictures load (no clipped text, no blank logo). */
function usePrintOnce(ready: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const pictures = () =>
      Promise.all([...document.images].map((i) => (i.complete ? null : i.decode().catch(() => null))));
    void document.fonts.ready.then(pictures).then(() => setTimeout(printNow, 150));
  }, [ready]);
}

function PrintShell({
  ready,
  page,
  numbered,
  children,
}: {
  ready: boolean;
  /** A named page («document» is the paper chosen in قالب چاپ), or the exact size of a label on a roll. */
  page: 'a4' | 'document' | 'receipt58' | 'receipt80' | 'labels' | { size: string; margin: string };
  /** «صفحه ۲ از ۵» under every page (where the browser prints page margins: Chrome, Edge). */
  numbered?: boolean;
  children: ReactNode;
}) {
  const layout = useStorePrintLayout();
  usePrintOnce(ready && !!layout);
  const size =
    typeof page === 'object'
      ? page.size
      : page === 'document'
        ? layout
          ? documentPage(layout)
          : 'A4'
        : { a4: 'A4', receipt58: '58mm auto', receipt80: '80mm auto', labels: 'A4' }[page];
  const margin = typeof page === 'object' ? page.margin : page.startsWith('receipt') ? '0' : '10mm';
  const numbers = numbered
    ? '@bottom-center { content: "صفحه " counter(page, persian) " از " counter(pages, persian); font-size: 8pt; color: #444; }'
    : '';
  return (
    <div className="min-h-dvh bg-surface-2 print:bg-white">
      <style>{`@page { size: ${size}; margin: ${margin}; ${numbers} } @media print { html, body { background: #fff !important; color: #000 !important; } }`}</style>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-4 py-2">
        <span className="text-sm text-ink-2">پیش‌نمایش چاپ</span>
        <Button size="sm" icon={<Printer className="size-4" />} onClick={printNow}>
          چاپ
        </Button>
      </div>
      {!ready || !layout ? (
        <p className="p-10 text-center text-ink-3">در حال آماده‌سازی…</p>
      ) : (
        <PrintLayoutProvider layout={layout}>{children}</PrintLayoutProvider>
      )}
    </div>
  );
}

// ———————————————————————————————— Sales: thermal receipt or A4 invoice

export function SalePrint() {
  const { id } = useParams();
  const sale = useApi<SaleDetail>(`/sales/${id}`).data;
  const settings = useSettings();
  const { can } = useSession();
  const customer = useApi<Party>(
    sale?.channel === 'invoice' && sale.customerId && can('parties.read')
      ? `/parties/${sale.customerId}`
      : null,
  ).data;
  const tax = useApi<SaleTaxInfo | null>(`/sales/${id}/tax`);
  const taxid = tax.data && !tax.data.taxid.startsWith('LOCAL') ? tax.data.taxid : null;
  const needsCustomer = sale?.channel === 'invoice' && !!sale.customerId && can('parties.read');
  const ready = !!sale && !!settings && !tax.isLoading && (!needsCustomer || !!customer);
  if (sale?.channel === 'pos' || !sale) {
    const width = settings?.pos.receiptWidthMm ?? 80;
    return (
      <PrintShell ready={ready} page={width === 58 ? 'receipt58' : 'receipt80'}>
        {sale && settings && <Receipt sale={sale} settings={settings} width={width} taxid={taxid} />}
      </PrintShell>
    );
  }
  return (
    <PrintShell ready={ready} page="document">
      {settings && <InvoiceA4 sale={sale} settings={settings} customer={customer ?? null} taxid={taxid} />}
    </PrintShell>
  );
}

export function Receipt({
  sale,
  settings,
  width,
  taxid,
}: {
  sale: SaleDetail;
  settings: Settings;
  width: 58 | 80;
  taxid: string | null;
}) {
  const s = settings.store;
  const layout = usePrintLayout();
  const isReturn = sale.kind === 'return';
  return (
    <article
      className={cx(
        'mx-auto w-(--sheet) bg-white p-2 font-sans text-black print:w-auto print:p-0',
        width === 58 ? 'text-[10px]' : 'text-[11.5px]',
      )}
      style={{ lineHeight: 1.6, ...sheetStyle(layout, width) }}
    >
      <header className="border-b border-dashed border-black pb-1 text-center">
        {layout.logoUrl && (
          <img
            src={layout.logoUrl}
            alt=""
            className="mx-auto mb-1 max-h-[16mm] max-w-[60%] object-contain grayscale"
          />
        )}
        <div className="text-[1.35em] font-black">{s.name}</div>
        {layout.receiptHeader && <div>{fa(layout.receiptHeader)}</div>}
        {s.address && !layout.receiptCompact && <div>{s.address}</div>}
        {s.phone && <div className="num">تلفن: {fa(s.phone)}</div>}
        {s.economicCode && <div className="num">کد اقتصادی: {fa(s.economicCode)}</div>}
      </header>
      <div className="my-1 flex justify-between">
        <span className="font-bold">
          {isReturn ? 'رسید مرجوعی' : 'رسید فروش'} {fa(sale.number)}
        </span>
        <span className="num">{formatJalaliDateTime(sale.at)}</span>
      </div>
      <div className="flex justify-between">
        <span>{sale.registerName}</span>
        <span>صندوقدار: {sale.cashierName}</span>
      </div>
      {sale.customerName && <div>مشتری: {sale.customerName}</div>}
      {taxid && (
        <div className="flex justify-between">
          <span>شماره مالیاتی</span>
          <span dir="ltr" className="num">
            {taxid}
          </span>
        </div>
      )}
      {layout.receiptCompact ? (
        <CompactLines lines={sale.lines} codes={layout.receiptProductCode} />
      ) : (
        <table className="mt-1 w-full border-y border-dashed border-black">
          <thead>
            <tr className="border-b border-dashed border-black">
              <th className="text-start font-bold">کالا</th>
              <th className="text-end font-bold">مبلغ</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((l) => (
              <tr key={l.id} className="align-top">
                <td className="py-0.5">
                  <div>
                    {layout.receiptProductCode && <span className="num">{fa(l.code)} · </span>}
                    {l.name}
                  </div>
                  <div className="num text-[0.9em]">
                    {fa(formatQty(l.qty))} {l.unitName} × {money(l.unitPrice)}
                    {l.discount > 0 && ` − تخفیف ${money(l.discount)}`}
                  </div>
                </td>
                <td className="num py-0.5 text-end">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="mt-1 flex flex-col">
        <Line label="جمع کل" value={money(sale.gross)} />
        {sale.discount > 0 && <Line label="تخفیف" value={money(sale.discount)} />}
        <Line
          label={sale.vatInclusive ? 'مالیات بر ارزش افزوده (در قیمت)' : 'مالیات بر ارزش افزوده'}
          value={money(sale.vat)}
        />
        {sale.rounding !== 0 && <Line label="گرد کردن" value={money(sale.rounding)} />}
        <div className="my-0.5 flex justify-between border-y border-black py-0.5 text-[1.3em] font-black">
          <dt>{isReturn ? 'مبلغ برگشتی' : 'قابل پرداخت'}</dt>
          <dd className="num">{money(sale.total)} تومان</dd>
        </div>
        {layout.receiptPayments &&
          sale.payments.map((p, i) => (
            <Line key={i} label={PAYMENT_METHODS[p.method]} value={money(p.amount)} />
          ))}
        {layout.receiptPayments && sale.change > 0 && <Line label="باقی پول" value={money(sale.change)} />}
      </dl>
      {layout.receiptSavings && sale.savings > 0 && (
        <p className="mt-1 border border-black px-1 text-center font-bold">
          سود شما از این خرید: {money(sale.savings)} تومان
        </p>
      )}
      {layout.receiptBarcode && (
        <div className="mt-2 flex justify-center">
          <Barcode code={String(sale.number)} height={30} moduleWidth={width === 58 ? 1 : 1.2} />
        </div>
      )}
      {s.receiptFooter && <p className="mt-1 text-center">{s.receiptFooter}</p>}
    </article>
  );
}

/** The compact receipt's lines: one row each, with the quantity in its own column. */
function CompactLines({ lines, codes }: { lines: SaleDetail['lines']; codes: boolean }) {
  return (
    <table className="mt-1 w-full border-y border-dashed border-black">
      <thead>
        <tr className="border-b border-dashed border-black">
          <th className="text-start font-bold">کالا</th>
          <th className="px-1 text-center font-bold">تعداد</th>
          <th className="text-end font-bold">مبلغ</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id} className="align-top">
            <td>
              {codes && <span className="num">{fa(l.code)} · </span>}
              {l.name}
            </td>
            <td className="num px-1 text-center whitespace-nowrap">{fa(formatQty(l.qty))}</td>
            <td className="num text-end">{money(l.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

/** Official A4 sales invoice (صورتحساب فروش کالا و خدمات) with seller and buyer details. */
export function InvoiceA4({
  sale,
  settings,
  customer,
  taxid,
}: {
  sale: SaleDetail;
  settings: Settings;
  customer: Party | null;
  taxid: string | null;
}) {
  const s = settings.store;
  const layout = usePrintLayout();
  const title = sale.kind === 'return' ? 'صورتحساب برگشت از فروش' : 'صورتحساب فروش کالا و خدمات';
  const buyer = !!customer || !!sale.customerName || layout.buyerBox === 'always';
  return (
    <A4 title={title} number={sale.number} date={sale.date} storeName={s.name} taxid={taxid}>
      <PartyBox
        title="مشخصات فروشنده"
        rows={[
          ['نام', s.legalName || s.name],
          ['کد اقتصادی', s.economicCode],
          ['شناسه ملی', s.nationalId],
          ['شماره ثبت', s.registrationNo],
          ['کد پستی', s.postalCode],
          ['تلفن', s.phone],
          ['نشانی', s.address],
        ]}
      />
      {buyer && (
        <PartyBox
          title="مشخصات خریدار"
          rows={[
            ['نام', customer?.name ?? sale.customerName ?? ''],
            ['کد / شناسه ملی', customer?.nationalId ?? ''],
            ['کد اقتصادی', customer?.economicCode ?? ''],
            ['کد پستی', customer?.postalCode ?? ''],
            ['تلفن', customer?.mobile ?? customer?.phone ?? ''],
            ['نشانی', customer?.address ?? ''],
          ]}
        />
      )}
      <DocTable
        head={[
          'ردیف',
          'کد کالا',
          'شرح کالا',
          'مقدار',
          'واحد',
          'مبلغ واحد',
          'مبلغ کل',
          'تخفیف',
          'مالیات و عوارض',
          'مبلغ کل پس از تخفیف و مالیات',
        ]}
        rows={sale.lines.map((l) => [
          fa(l.lineNo),
          fa(l.code),
          l.name,
          fa(formatQty(l.qty)),
          l.unitName,
          money(l.unitPrice),
          money(l.gross),
          money(l.discount),
          money(l.vat),
          money(l.total),
        ])}
        foot={[
          '',
          '',
          'جمع',
          '',
          '',
          '',
          money(sale.gross),
          money(sale.discount),
          money(sale.vat),
          money(sale.total),
        ]}
      />
      <Totals total={sale.total} note={sale.note} />
      <Terms />
      <Signatures labels={['مهر و امضای فروشنده', 'مهر و امضای خریدار']} stamp={0} />
    </A4>
  );
}

/** A quote for the customer (پیش‌فاکتور): the invoice's layout, its validity, and no tax id. */
export function QuotePrint() {
  const { id } = useParams();
  const q = useApi<Quote>(`/quotes/${id}`).data;
  const settings = useSettings();
  const { can } = useSession();
  const customer = useApi<Party>(q && can('parties.read') ? `/parties/${q.customerId}` : null).data;
  const ready = !!q && !!settings && (!can('parties.read') || !!customer);
  return (
    <PrintShell ready={ready} page="document">
      {q && settings && <QuoteA4 q={q} settings={settings} customer={customer ?? null} />}
    </PrintShell>
  );
}

export function QuoteA4({ q, settings, customer }: { q: Quote; settings: Settings; customer: Party | null }) {
  const s = settings.store;
  const lines = q.lines.map((l) => {
    const gross = lineAmount(l.unitPrice, l.qty);
    // The line's own discount plus its share of the quote's discount, so every row adds up.
    return { ...l, gross, discount: gross - (l.total - l.vat) };
  });
  const sum = (k: 'gross' | 'discount' | 'vat' | 'total') => lines.reduce((a, l) => a + l[k], 0);
  return (
    <A4 title="پیش‌فاکتور" number={q.number} date={q.date} storeName={s.name}>
      <PartyBox
        title="فروشنده"
        rows={[
          ['نام', s.legalName || s.name],
          ['کد اقتصادی', s.economicCode],
          ['شناسه ملی', s.nationalId],
          ['تلفن', s.phone],
          ['نشانی', s.address],
        ]}
      />
      <PartyBox
        title="خریدار"
        rows={[
          ['نام', customer?.name ?? q.customerName],
          ['کد / شناسه ملی', customer?.nationalId ?? ''],
          ['کد اقتصادی', customer?.economicCode ?? ''],
          ['تلفن', customer?.mobile ?? customer?.phone ?? ''],
          ['نشانی', customer?.address ?? ''],
        ]}
      />
      <DocTable
        head={[
          'ردیف',
          'کد کالا',
          'شرح کالا',
          'مقدار',
          'واحد',
          'مبلغ واحد',
          'مبلغ کل',
          'تخفیف',
          'مالیات و عوارض',
          'مبلغ کل پس از تخفیف و مالیات',
        ]}
        rows={lines.map((l, i) => [
          fa(i + 1),
          fa(l.productCode),
          l.productName,
          fa(formatQty(l.qty)),
          l.unitName,
          money(l.unitPrice),
          money(l.gross),
          money(l.discount),
          money(l.vat),
          money(l.total),
        ])}
        foot={[
          '',
          '',
          'جمع',
          '',
          '',
          '',
          money(sum('gross')),
          money(sum('discount')),
          money(sum('vat')),
          money(q.total),
        ]}
      />
      <Totals total={q.total} note={q.note} />
      <p>
        {q.validUntil
          ? `این پیش‌فاکتور تا ${formatJalali(q.validUntil)} معتبر است.`
          : 'قیمت‌های این پیش‌فاکتور تا اطلاع بعدی معتبر است.'}{' '}
        پیش‌فاکتور سند فروش نیست و پس از پذیرش خریدار، فاکتور فروش صادر می‌شود.
      </p>
      <Terms />
      <Signatures labels={['مهر و امضای فروشنده', 'تأیید خریدار']} stamp={0} />
    </A4>
  );
}

function A4({
  title,
  number,
  date,
  storeName,
  taxid,
  widthMm,
  children,
}: {
  title: string;
  number: number;
  date: string;
  storeName: string;
  /** شماره منحصربه‌فرد مالیاتی, when the invoice has one. */
  taxid?: string | null;
  /** A paper of its own width in mm (a payment receipt is always half an A4), not the documents' paper. */
  widthMm?: number;
  children: ReactNode;
}) {
  const layout = usePrintLayout();
  const modern = layout.template === 'modern';
  const centered = layout.headerAlign === 'center';
  const store = (
    <div className={cx('flex items-center gap-2 font-bold', centered && 'flex-col gap-1 text-sm')}>
      {layout.logoUrl && (
        <img src={layout.logoUrl} alt="" className="max-h-[16mm] max-w-[30mm] object-contain" />
      )}
      <span>{storeName}</span>
    </div>
  );
  const facts = (
    <div className={cx(centered ? 'flex flex-wrap justify-center gap-x-6' : 'text-end')}>
      <div>
        شماره: <span className="num font-bold">{fa(number)}</span>
      </div>
      <div>
        تاریخ: <span className="num">{formatJalali(date)}</span>
      </div>
      {taxid && (
        <div>
          شماره مالیاتی:{' '}
          <span dir="ltr" className="num">
            {taxid}
          </span>
        </div>
      )}
    </div>
  );
  const heading = (
    <h1
      className={cx(
        'text-center text-base font-black',
        modern ? 'rounded bg-(--accent) px-3 py-1 text-white' : 'text-(--accent)',
      )}
    >
      {title}
    </h1>
  );
  return (
    <article
      data-template={layout.template}
      style={{ ...(widthMm ? sheetStyle(layout, widthMm) : documentStyle(layout)), ...accentStyle(layout) }}
      className="mx-auto my-4 flex w-(--sheet) flex-col gap-3 bg-white p-[10mm] text-[11px] text-black shadow-pop print:my-0 print:w-auto print:p-0 print:shadow-none"
    >
      {centered ? (
        <header
          className={cx(
            'flex flex-col items-center gap-1.5 pb-2',
            layout.template === 'minimal' ? 'border-b border-(--accent)' : 'border-b-2 border-(--accent)',
          )}
        >
          {store}
          {heading}
          {facts}
        </header>
      ) : (
        <header
          className={cx(
            'grid grid-cols-3 items-center pb-2',
            layout.template === 'minimal' ? 'border-b border-(--accent)' : 'border-b-2 border-(--accent)',
          )}
        >
          {store}
          {heading}
          {facts}
        </header>
      )}
      {children}
    </article>
  );
}

function PartyBox({ title, rows }: { title: string; rows: [string, string | null | undefined][] }) {
  const { template } = usePrintLayout();
  return (
    <section
      className={cx(
        template === 'classic' && 'rounded border border-black',
        template === 'modern' && 'overflow-hidden rounded-md border border-(--accent)/40',
      )}
    >
      <h2
        className={cx(
          'px-2 py-0.5 font-bold',
          template === 'classic' && 'border-b border-black bg-neutral-100',
          template === 'modern' && 'bg-(--accent)/10 text-(--accent)',
          template === 'minimal' && 'border-b border-neutral-300 px-0 text-(--accent)',
        )}
      >
        {title}
      </h2>
      <dl className={cx('grid grid-cols-3 gap-x-4 gap-y-0.5 py-1', template === 'minimal' ? 'px-0' : 'px-2')}>
        {rows.map(([k, v]) => (
          <div key={k} className={cx('flex gap-1', k === 'نشانی' && 'col-span-3')}>
            <dt className="text-neutral-600">{k}:</dt>
            <dd className="num">{v ? fa(v) : '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * A document's lines. The totals row is the table's last row, not a <tfoot>, which browsers repeat at
 * the foot of every printed page. The product code column goes when the store prints without it.
 */
function DocTable(props: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[] }) {
  const layout = usePrintLayout();
  const drop = layout.productCode ? -1 : props.head.indexOf(PRODUCT_CODE);
  const keep = <T,>(cells: T[]) => (drop < 0 ? cells : cells.filter((_, j) => j !== drop));
  const head = keep(props.head);
  const rows = props.rows.map(keep);
  const foot = props.foot && keep(props.foot);
  const t = TABLE_LOOK[layout.template];
  return (
    <table className="w-full border-collapse text-[10.5px]">
      <thead>
        <tr className={t.headRow}>
          {head.map((h) => (
            <th key={h} className={cx('px-1 py-0.5 font-bold', t.head)}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={cx(t.row, i % 2 === 1 && t.stripe)}>
            {r.map((c, j) => (
              <td
                key={j}
                className={cx(
                  'num px-1 py-0.5',
                  t.cell,
                  typeof c === 'string' && /^[\d۰-۹,−().\s-]+$/.test(c) ? 'text-end' : 'text-start',
                )}
              >
                {c}
              </td>
            ))}
          </tr>
        ))}
        {foot && (
          <tr className={cx('break-inside-avoid font-bold', t.footRow)}>
            {foot.map((c, j) => (
              <td key={j} className={cx('num px-1 py-0.5 text-end', t.foot)}>
                {c}
              </td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** How each document look draws a table: every cell boxed, a coloured head with stripes, or rules only. */
const TABLE_LOOK: Record<
  PrintTemplate,
  { headRow: string; head: string; row: string; stripe: string; cell: string; footRow: string; foot: string }
> = {
  classic: {
    headRow: 'bg-neutral-100',
    head: 'border border-black',
    row: '',
    stripe: '',
    cell: 'border border-black',
    footRow: 'bg-neutral-100',
    foot: 'border border-black',
  },
  modern: {
    headRow: 'bg-(--accent) text-white',
    head: 'border-x border-white/40',
    row: 'border-b border-neutral-300',
    stripe: 'bg-(--accent)/5',
    cell: '',
    footRow: 'border-t-2 border-(--accent) bg-(--accent)/10',
    foot: '',
  },
  minimal: {
    headRow: 'border-b-[1.5px] border-(--accent) text-(--accent)',
    head: '',
    row: 'border-b border-neutral-200',
    stripe: '',
    cell: '',
    footRow: 'border-t-[1.5px] border-black',
    foot: '',
  },
};

function Totals({ total, note }: { total: number; note?: string | null }) {
  const layout = usePrintLayout();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        {layout.amountInWords && <div>مبلغ به حروف: {amountToWords(total)}</div>}
        {note && <div className="mt-1">توضیحات: {note}</div>}
      </div>
      <div
        className={cx(
          'shrink-0 rounded px-3 py-1 text-sm font-black',
          layout.template === 'modern'
            ? 'bg-(--accent) text-white'
            : layout.template === 'minimal'
              ? 'border border-(--accent) text-(--accent)'
              : 'border-2 border-black',
        )}
      >
        <span className="num">{money(total)}</span> تومان
      </div>
    </div>
  );
}

function WordsLine({ label, amount }: { label: string; amount: number }) {
  return usePrintLayout().amountInWords ? (
    <p>
      {label}: {amountToWords(amount)}
    </p>
  ) : null;
}

/** The store's own terms under an invoice or a quote (قالب چاپ). */
function Terms() {
  const { terms } = usePrintLayout();
  return terms ? (
    <p className="whitespace-pre-line border-t border-neutral-400 pt-1 text-neutral-800">{fa(terms)}</p>
  ) : null;
}

/** Signature boxes; `stamp` is the box of the store's side, where its stamp picture goes. */
function Signatures({ labels, stamp }: { labels: string[]; stamp?: number }) {
  const layout = usePrintLayout();
  if (!layout.signatures) return null;
  return (
    <div
      className="mt-6 grid gap-6 break-inside-avoid"
      style={{ gridTemplateColumns: `repeat(${labels.length}, 1fr)` }}
    >
      {labels.map((l, i) => (
        <div key={l} className="relative h-20 border-t border-black pt-1 text-center">
          {l}
          {i === stamp && layout.stampUrl && (
            <img
              src={layout.stampUrl}
              alt=""
              className="absolute inset-x-0 top-5 mx-auto max-h-[24mm] max-w-[40mm] object-contain opacity-90"
            />
          )}
        </div>
      ))}
    </div>
  );
}

// ———————————————————————————————— Purchases and vouchers

export function PurchasePrint() {
  const { id } = useParams();
  const p = useApi<Purchase>(`/purchases/${id}`).data;
  const settings = useSettings();
  return (
    <PrintShell ready={!!p && !!settings} page="document">
      {p && settings && (
        <A4
          title={p.kind === 'return' ? 'برگشت از خرید' : 'فاکتور خرید کالا'}
          number={p.number}
          date={p.date}
          storeName={settings.store.name}
        >
          <PartyBox
            title="فروشنده (تأمین‌کننده)"
            rows={[
              ['نام', p.supplierName],
              ['شماره فاکتور فروشنده', p.supplierRef],
              ['انبار', p.warehouseName],
            ]}
          />
          <DocTable
            head={[
              'ردیف',
              'کد کالا',
              'شرح کالا',
              'مقدار',
              'واحد',
              'فی خرید',
              'مبلغ',
              'تخفیف',
              'مالیات',
              'جمع',
            ]}
            rows={p.lines.map((l) => [
              fa(l.lineNo),
              fa(l.code),
              l.name,
              fa(formatQty(l.qty)),
              l.unitName,
              money(l.unitCost),
              money(l.gross),
              money(l.discount),
              money(l.vat),
              money(l.total),
            ])}
            foot={[
              '',
              '',
              'جمع',
              '',
              '',
              '',
              money(p.gross),
              money(p.discount),
              money(p.vat),
              money(p.total),
            ]}
          />
          <Totals total={p.total} note={p.note} />
          <Signatures labels={['تحویل‌گیرنده (انباردار)', 'کارپرداز خرید', 'مدیر']} />
        </A4>
      )}
    </PrintShell>
  );
}

export function VoucherPrint() {
  const { id } = useParams();
  const v = useApi<Voucher>(`/vouchers/${id}`).data;
  const settings = useSettings();
  const debit = v?.lines.reduce((a, l) => a + l.debit, 0) ?? 0;
  const credit = v?.lines.reduce((a, l) => a + l.credit, 0) ?? 0;
  return (
    <PrintShell ready={!!v && !!settings} page="document">
      {v && settings && (
        <A4
          title={v.status === 'draft' ? 'سند حسابداری (موقت)' : 'سند حسابداری'}
          number={v.number}
          date={v.date}
          storeName={settings.store.name}
        >
          <p>شرح سند: {fa(v.description)}</p>
          <DocTable
            head={['ردیف', 'کد حساب', 'نام حساب', 'تفصیلی', 'شرح', 'بدهکار', 'بستانکار']}
            rows={v.lines.map((l) => [
              fa(l.lineNo),
              fa(l.accountCode),
              l.accountName,
              l.detailName ?? '',
              fa(l.description),
              l.debit ? money(l.debit) : '',
              l.credit ? money(l.credit) : '',
            ])}
            foot={['', '', '', '', 'جمع', money(debit), money(credit)]}
          />
          <WordsLine label="مبلغ سند به حروف" amount={debit} />
          <Signatures
            labels={[
              'تنظیم‌کننده',
              v.createdByName ? `ثبت: ${v.createdByName}` : 'رسیدگی‌کننده',
              'تأییدکننده',
              'مدیر مالی',
            ]}
          />
        </A4>
      )}
    </PrintShell>
  );
}

// ———————————————————————————————— Labels

/**
 * «رسید دریافت وجه» / «رسید پرداخت وجه» on half an A4 sheet: what was paid, by whom, how, and
 * the amount in words, with room for both signatures.
 */
export function TreasuryPrint() {
  const { id } = useParams();
  const d = useApi<TreasuryDoc>(`/treasury-docs/${id}`).data;
  const settings = useSettings();
  const receipt = d?.kind === 'receipt';
  const who = d?.partyName ?? d?.accountName ?? '';
  return (
    <PrintShell ready={!!d && !!settings} page={{ size: 'A5 landscape', margin: '8mm' }}>
      {d && settings && (
        <A4
          title={receipt ? 'رسید دریافت وجه' : 'رسید پرداخت وجه'}
          widthMm={210}
          number={d.number}
          date={d.date}
          storeName={settings.store.name}
        >
          <p className="text-[12px] leading-7">
            {receipt ? 'بدین‌وسیله مبلغ ' : 'مبلغ '}
            <b className="num">{money(d.amount)}</b> تومان (به حروف: {amountToWords(d.amount)})
            {receipt ? ` از ${who} دریافت شد` : ` به ${who} پرداخت شد`}
            {d.description ? `، بابت ${fa(d.description)}` : ''}.
          </p>
          <DocTable
            head={['ردیف', 'روش', 'صندوق / بانک / چک', 'پیگیری یا شناسه صیادی', 'مبلغ (تومان)']}
            rows={d.items.map((i, n) => [
              fa(n + 1),
              TREASURY_METHOD[i.method] ?? i.method,
              i.title,
              i.reference ? fa(i.reference) : '',
              money(i.amount),
            ])}
            foot={['', '', '', 'جمع', money(d.amount)]}
          />
          <Signatures
            labels={
              receipt
                ? ['امضای دریافت‌کننده', 'امضای پرداخت‌کننده']
                : ['امضای پرداخت‌کننده', 'امضای دریافت‌کننده']
            }
            stamp={0}
          />
        </A4>
      )}
    </PrintShell>
  );
}

const TREASURY_METHOD: Record<string, string> = {
  cash: 'نقد',
  bank: 'بانکی',
  cheque: 'چک',
  endorse: 'خرج چک',
};

export function LabelsPrint() {
  const job = readLabelJob();
  const copies = job
    ? job.items.flatMap((item) => Array.from({ length: Math.max(0, Math.min(item.copies, 500)) }, () => item))
    : [];
  const today = formatJalali(new Date());
  const roll = job && job.size !== 'a4' ? LABEL_SIZES[job.size] : null;
  // A product without a manufacturer barcode gets its product code as a barcode: the register finds
  // products by code too, so every label scans.
  const scan = (l: LabelItem) => l.barcode ?? l.code;
  return (
    <PrintShell ready={!!job} page={roll ? { size: `${roll.w}mm ${roll.h}mm`, margin: '0' } : 'labels'}>
      {!job || copies.length === 0 ? (
        <p className="p-10 text-center">
          برچسبی برای چاپ انتخاب نشده است؛ از صفحه «برچسب و بارکد» کالاها را انتخاب کنید.
        </p>
      ) : roll ? (
        // Label printer: one label per page, exactly the size of the label.
        <div className="flex flex-col items-center gap-2 py-2 print:block print:gap-0 print:py-0">
          {copies.map((l, i) => (
            <div
              key={i}
              style={{ width: `${roll.w}mm`, height: `${roll.h}mm` }}
              className="flex flex-col items-center justify-between overflow-hidden bg-white p-[1.5mm] text-center text-black outline outline-1 outline-neutral-300 break-after-page print:outline-0"
            >
              <div
                className={cx(
                  'w-full font-bold leading-tight',
                  job.kind === 'shelf' ? 'line-clamp-2 text-[10px]' : 'line-clamp-1 text-[8px]',
                )}
              >
                {l.name}
              </div>
              {job.kind === 'shelf' && (
                <div className="num text-[16px] font-black leading-none">
                  {money(l.price)} <span className="text-[7px] font-medium">تومان / {l.unit}</span>
                </div>
              )}
              <Barcode
                code={scan(l)}
                height={job.kind === 'shelf' ? Math.max(14, roll.h * 0.6) : Math.max(22, roll.h * 1.1)}
                // 1px = 0.26 mm a bar: the smallest EAN-13 a scanner still reads (80% size).
                moduleWidth={1}
                showText={job.kind === 'barcode'}
              />
              {job.kind === 'barcode' && (
                <div className="num text-[8px] font-bold">{money(l.price)} تومان</div>
              )}
            </div>
          ))}
        </div>
      ) : job.kind === 'barcode' ? (
        <div className="mx-auto grid w-[190mm] grid-cols-5 gap-[2mm] bg-white p-2 text-black print:p-0">
          {copies.map((l, i) => (
            <div
              key={i}
              className="flex h-[25mm] flex-col items-center justify-between overflow-hidden rounded-sm border border-dashed border-neutral-400 p-[1mm] text-center text-[8px] break-inside-avoid print:border-neutral-300"
            >
              <div className="line-clamp-1 w-full font-bold">{l.name}</div>
              <Barcode code={scan(l)} height={34} moduleWidth={1} />
              <div className="num font-bold">{money(l.price)} تومان</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mx-auto grid w-[190mm] grid-cols-3 gap-[3mm] bg-white p-2 text-black print:p-0">
          {copies.map((l, i) => (
            <div
              key={i}
              className="flex h-[38mm] flex-col justify-between rounded border border-black p-[2mm] break-inside-avoid"
            >
              <div className="line-clamp-2 text-[11px] font-bold leading-tight">{l.name}</div>
              <div className="flex items-end justify-between">
                <div>
                  {l.consumerPrice > l.price && (
                    <div className="num text-[9px]">
                      مصرف‌کننده: <s>{money(l.consumerPrice)}</s>
                    </div>
                  )}
                  <div className="num text-[20px] font-black leading-none">{money(l.price)}</div>
                  <div className="text-[8px]">تومان / {l.unit}</div>
                </div>
                {l.consumerPrice > l.price && (
                  <div className="rounded bg-black px-1 py-0.5 text-[9px] font-bold text-white">
                    سود شما {money(l.consumerPrice - l.price)}
                  </div>
                )}
              </div>
              <div className="flex items-end justify-between text-[7px]">
                <span className="num">{fa(l.code)}</span>
                <Barcode code={scan(l)} height={16} moduleWidth={0.7} showText={false} />
                <span className="num">{today}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </PrintShell>
  );
}

// ———————————————————————————————— Shift close (Z report)

export function ShiftPrint() {
  const { id } = useParams();
  const shift = useApi<ShiftSummary>(`/shifts/${id}`).data;
  const settings = useSettings();
  const width = settings?.pos.receiptWidthMm ?? 80;
  const rows: [string, number | null][] = shift
    ? [
        ['موجودی اول شیفت', shift.openingCash],
        ...Object.entries(shift.byMethod)
          // Cash always; other methods only when the shift used them.
          .filter(([m, v]) => m === 'cash' || v !== 0)
          .map(
            ([m, v]) =>
              [`دریافت ${PAYMENT_METHODS[m as keyof typeof PAYMENT_METHODS]}`, v] as [string, number],
          ),
        ['جمع فروش', shift.salesTotal],
        ['جمع مرجوعی', shift.returnsTotal],
        ['نقد مورد انتظار', shift.expectedCash],
        ['نقد شمارش‌شده', shift.countedCash],
        ['اختلاف صندوق', shift.variance],
      ]
    : [];
  return (
    <PrintShell ready={!!shift && !!settings} page={width === 58 ? 'receipt58' : 'receipt80'}>
      {shift && settings && (
        <article
          className={cx(
            'mx-auto bg-white p-2 text-black print:p-0',
            width === 58 ? 'w-[58mm] text-[10px]' : 'w-[80mm] text-[11.5px]',
          )}
          style={{ lineHeight: 1.7 }}
        >
          <header className="border-b border-dashed border-black pb-1 text-center">
            <div className="text-[1.3em] font-black">{settings.store.name}</div>
            <div className="font-bold">گزارش پایان شیفت (Z)</div>
          </header>
          <div className="my-1">
            <div>صندوق: {shift.registerName}</div>
            <div>صندوقدار: {shift.userName}</div>
            <div className="num">شروع: {formatJalaliDateTime(shift.openedAt)}</div>
            {shift.closedAt && <div className="num">پایان: {formatJalaliDateTime(shift.closedAt)}</div>}
            <div className="num">
              تعداد فروش {fa(shift.salesCount)} · مرجوعی {fa(shift.returnsCount)}
            </div>
          </div>
          <dl className="border-t border-dashed border-black pt-1">
            {rows.map(([label, v]) => (
              <Line key={label} label={label} value={v === null ? '—' : money(v)} />
            ))}
          </dl>
        </article>
      )}
    </PrintShell>
  );
}

// ———————————————————————————————— An order from the marketplace

/**
 * The slip of an online order, on the receipt printer: a picking list with a box per item for whoever
 * fills the bag, then the address and what to collect at the door, for the courier.
 */
export function OnlineOrderPrint() {
  const { id } = useParams();
  const order = useApi<OnlineOrder>(`/online/orders/${encodeURIComponent(id ?? '')}`).data;
  const settings = useSettings();
  const width = settings?.pos.receiptWidthMm ?? 80;
  const o = order;
  return (
    <PrintShell ready={!!o && !!settings} page={width === 58 ? 'receipt58' : 'receipt80'}>
      {o && settings && (
        <article
          className={cx(
            'mx-auto bg-white p-2 text-black print:p-0',
            width === 58 ? 'w-[58mm] text-[10px]' : 'w-[80mm] text-[11.5px]',
          )}
          style={{ lineHeight: 1.7 }}
        >
          <header className="border-b border-dashed border-black pb-1 text-center">
            <div className="text-[1.3em] font-black">{settings.store.name}</div>
            <div className="font-bold">سفارش اینترنتی {fa(o.number)}</div>
            <div className="num">{formatJalaliDateTime(o.placedAt)}</div>
          </header>
          <ul className="my-1">
            {o.items.map((l) => (
              <li
                key={l.ref}
                className="flex items-start gap-1.5 border-b border-dotted border-black/40 py-0.5"
              >
                <span
                  aria-hidden
                  className="mt-[0.3em] inline-block size-[1.1em] shrink-0 border border-black"
                />
                <span className="grow">{l.name}</span>
                <span className="num shrink-0 font-bold">
                  {formatQty(l.qty)} {l.unit}
                </span>
              </li>
            ))}
          </ul>
          <dl className="border-t border-dashed border-black pt-1">
            <Line label="جمع کالاها" value={money(o.subtotal)} />
            {o.discount > 0 && (
              <Line label={`تخفیف${o.coupon ? ` ${o.coupon}` : ''}`} value={`−${money(o.discount)}`} />
            )}
            <Line label="هزینه ارسال" value={o.deliveryFee ? money(o.deliveryFee) : 'رایگان'} />
            <Line label="مبلغ کل" value={money(o.total)} />
          </dl>
          <p className="my-1 border-y border-black py-1 text-center text-[1.15em] font-black">
            {o.payment.paid ? 'پرداخت شده؛ چیزی دریافت نکنید' : `دریافت در محل: ${money(o.total)} تومان`}
          </p>
          <section>
            <div className="font-bold">
              {o.customer.name}، <span className="num">{fa(o.customer.phone)}</span>
            </div>
            <div>
              {o.address.area}، {o.address.line}
              {o.address.plaque ? `، پلاک ${fa(o.address.plaque)}` : ''}
              {o.address.unit ? `، واحد ${fa(o.address.unit)}` : ''}
            </div>
            {o.address.note && <div>{o.address.note}</div>}
            {o.note && <div className="mt-1 border border-black p-1">یادداشت مشتری: {o.note}</div>}
          </section>
        </article>
      )}
    </PrintShell>
  );
}

// ———————————————————————————————— Any table: lists, reports and sheets of the file viewer

/**
 * A list as its «خروجی» dialog or the file viewer sent it: its title and the store's name, the table
 * with its header on every page, the totals once at the end, and page numbers.
 */
export function TablePrint() {
  const [job] = useState(readTableJob);
  const settings = useSettings();
  const landscape = job?.orientation === 'landscape';
  const align = (j: number) => (job?.columns[j]?.numeric ? 'num text-end' : 'text-start');
  return (
    <PrintShell
      ready={!!job && !!settings}
      page={{ size: `A4 ${landscape ? 'landscape' : 'portrait'}`, margin: '10mm 10mm 14mm' }}
      numbered
    >
      {!job ? (
        <p className="p-10 text-center">چیزی برای چاپ نیست؛ در فهرست، «خروجی» و سپس «چاپ» را بزنید.</p>
      ) : (
        <article
          className={cx(
            'mx-auto my-4 bg-white p-[10mm] text-[10px] text-black shadow-pop print:my-0 print:w-auto print:p-0 print:shadow-none',
            landscape ? 'w-[297mm]' : 'w-[210mm]',
          )}
        >
          <header className="mb-2 flex items-end justify-between gap-4 border-b-2 border-black pb-1.5">
            <div>
              <h1 className="text-[15px] font-black">{job.title}</h1>
              {job.subtitle && <div className="text-neutral-700">{job.subtitle}</div>}
            </div>
            <div className="shrink-0 text-end text-neutral-700">
              <div className="font-bold text-black">{settings?.store.name}</div>
              <div className="num">چاپ: {formatJalaliDateTime(new Date())}</div>
            </div>
          </header>
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-neutral-100">
                {job.columns.map((c, j) => (
                  <th key={j} className={cx('border border-neutral-500 px-1 py-0.5 font-bold', align(j))}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {job.rows.map((r, i) => (
                <tr key={i} className="break-inside-avoid">
                  {r.map((cell, j) => (
                    <td key={j} className={cx('border border-neutral-300 px-1 py-0.5 align-top', align(j))}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
              {job.totals && (
                <tr className="break-inside-avoid bg-neutral-100 font-bold">
                  {job.totals.map((cell, j) => (
                    <td key={j} className={cx('border border-neutral-500 px-1 py-0.5', align(j))}>
                      {cell}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </article>
      )}
    </PrintShell>
  );
}

// ———————————————————————————————— A sample sale in the store's layout (قالب چاپ)

/** The print settings' «چاپ نمونه»: a made-up sale as a receipt or an invoice, as the store prints them. */
export function SamplePrint() {
  const { kind } = useParams();
  const settings = useSettings();
  const width = settings?.pos.receiptWidthMm ?? 80;
  if (kind === 'quote')
    return (
      <PrintShell ready={!!settings} page="document">
        {settings && <QuoteA4 q={sampleQuote()} settings={settings} customer={null} />}
      </PrintShell>
    );
  if (kind === 'invoice')
    return (
      <PrintShell ready={!!settings} page="document">
        {settings && (
          <InvoiceA4 sale={sampleSale('invoice')} settings={settings} customer={null} taxid={null} />
        )}
      </PrintShell>
    );
  return (
    <PrintShell ready={!!settings} page={width === 58 ? 'receipt58' : 'receipt80'}>
      {settings && <Receipt sale={sampleSale('pos')} settings={settings} width={width} taxid={null} />}
    </PrintShell>
  );
}

// ———————————————————————————————— Test pages (device check)

/**
 * A test receipt or A4 page: the paper width ruler, every Persian letter and digit, an amount and
 * a barcode, so one print shows whether the printer, its paper and its font are right.
 */
export function TestPrint() {
  const { kind } = useParams();
  const settings = useSettings();
  const a4 = kind === 'a4';
  const width = settings?.pos.receiptWidthMm ?? 80;
  const s = settings?.store;
  return (
    <PrintShell ready={!!settings} page={a4 ? 'a4' : width === 58 ? 'receipt58' : 'receipt80'}>
      <article
        className={cx(
          'mx-auto flex flex-col gap-2 bg-white font-sans text-black',
          a4
            ? 'w-[190mm] p-4 text-[13px] print:p-0'
            : width === 58
              ? 'w-[58mm] p-2 text-[10px] print:p-0'
              : 'w-[80mm] p-2 text-[11.5px] print:p-0',
        )}
        style={{ lineHeight: 1.6 }}
      >
        <header className="border-b border-dashed border-black pb-1 text-center">
          <div className="text-[1.35em] font-black">{s?.name}</div>
          <div className="font-bold">{a4 ? 'برگه آزمایشی چاپگر A4' : 'رسید آزمایشی چاپگر'}</div>
          <div className="num">{formatJalaliDateTime(new Date().toISOString())}</div>
        </header>
        <div className="border-x-2 border-black text-center">
          ← این خط باید از لبه تا لبه {a4 ? 'برگه' : `کاغذ ${fa(width)} میلی‌متری`} باشد →
        </div>
        <div>آ ا ب پ ت ث ج چ ح خ د ذ ر ز ژ س ش ص ض ط ظ ع غ ف ق ک گ ل م ن و ه ی</div>
        <div className="num">۰ ۱ ۲ ۳ ۴ ۵ ۶ ۷ ۸ ۹ — 0 1 2 3 4 5 6 7 8 9</div>
        <div className="flex justify-between border-t border-dashed border-black pt-1 font-bold">
          <span>مبلغ نمونه</span>
          <span className="num">{money(1_234_560)} تومان</span>
        </div>
        <div className="flex flex-col items-center">
          <Barcode code={TEST_BARCODE} height={a4 ? 48 : 36} />
          <span className="text-[0.85em]">این بارکد را در صفحه «آزمایش دستگاه‌ها» با بارکدخوان بخوانید.</span>
        </div>
        <footer className="border-t border-dashed border-black pt-1 text-center">
          اگر همه نوشته‌ها خوانا و کامل است، چاپگر آماده است.
        </footer>
      </article>
    </PrintShell>
  );
}
