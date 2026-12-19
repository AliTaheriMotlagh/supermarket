// راه‌اندازی فروشگاه اینترنتی: how the shop appears on the marketplace and how it sells there:
// its words and cover, where it delivers and for how much, when it is open, how customers pay, which
// stock it sells from, and its discount codes. One form, one «ذخیره»; the marketplace follows in seconds.

import { useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  CreditCard,
  ExternalLink,
  Plug,
  Plus,
  RefreshCw,
  Store,
  TicketPercent,
  Trash2,
  Truck,
  Unplug,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Warehouse } from '#contracts/inventory.ts';
import { type MarketCoupon, WEEK_DAYS } from '#contracts/market.ts';
import type { OnlineConfig, OnlineStatus } from '#contracts/online.ts';
import type { CashBox } from '#contracts/treasury.ts';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  CountInput,
  DateInput,
  Field,
  fa,
  IconButton,
  JDateTime,
  MoneyInput,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Switch,
  TextArea,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { FormSection, SectionedForm } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useSettings } from '../lib/hooks.ts';
import { shrinkImage } from '../lib/store-images.ts';
import { ConnectCard, useOnlineStatus } from './online.tsx';

export function OnlineSettingsPage() {
  const status = useOnlineStatus().data;
  if (!status) return <Skeleton className="h-64" />;
  return (
    <>
      <PageHeader
        title="راه‌اندازی فروشگاه اینترنتی"
        subtitle="فروشگاه شما در بازار اینترنتی محله: سفارش با ارسال به خانه، پرداخت آنلاین یا در محل"
      />
      {status.connected ? <ShopForm status={status} /> : <ConnectCard />}
    </>
  );
}

const newCoupon = (): MarketCoupon => ({
  code: '',
  kind: 'percent',
  value: 10,
  maxDiscount: null,
  minOrder: 0,
  firstOrderOnly: false,
  perCustomer: 1,
  endsOn: null,
  active: true,
});

function ShopForm({ status }: { status: OnlineStatus }) {
  const settings = useSettings();
  const warehouses = useApi<Warehouse[]>('/warehouses').data ?? [];
  const cashBoxes = useApi<CashBox[]>('/cash-boxes').data ?? [];
  const [c, setC] = useState<OnlineConfig>(status.config);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A save elsewhere (the «سفارش می‌گیریم» switch) shows here too, unless this form has unsaved changes.
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setC(status.config);
  }, [status.config, dirty]);
  const set = <K extends keyof OnlineConfig>(k: K, v: OnlineConfig[K]) => {
    setDirty(true);
    setC((x) => ({ ...x, [k]: v }));
  };
  const err = (path: string) => errors[path];
  const failed = (prefix: string) =>
    Object.keys(errors).some((k) => k === prefix || k.startsWith(`${prefix}.`));
  const save = useAction(() => api.put<OnlineStatus>('/online/config', c), {
    success: 'ذخیره شد؛ بازار تا چند ثانیه به‌روز می‌شود',
    onSuccess: () => {
      setDirty(false);
      setErrors({});
    },
    onError: (e) => setErrors(Object.fromEntries((e.details ?? []).map((d) => [d.path, d.message]))),
  });
  const gatewayReady = !!settings && settings.gateway.provider !== 'none' && !!settings.gateway.bankAccountId;

  return (
    <form
      className="pb-24"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <SectionedForm
        label="بخش‌های فروشگاه اینترنتی"
        parts={[
          {
            id: 'connection',
            label: 'اتصال به بازار',
            icon: <Plug />,
            description: 'وضعیت اتصال فروشگاه به بازار اینترنتی و هماهنگی کالاها.',
            content: (
              <>
                <ConnectionSection status={status} />
              </>
            ),
          },
          {
            id: 'intro',
            label: 'معرفی فروشگاه',
            icon: <Store />,
            description: 'آنچه مشتری در صفحه فروشگاه می‌بیند: شعار، توضیح و تصویر.',
            error:
              failed('tagline') || failed('about') || failed('phone') || failed('city') || failed('address'),
            content: (
              <>
                <FormSection title="معرفی فروشگاه">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field
                      label="شعار کوتاه"
                      hint="زیر نام فروشگاه می‌آید؛ مثل «میوه تازه هر صبح»."
                      error={err('tagline')}
                    >
                      {(id) => (
                        <TextInput
                          id={id}
                          maxLength={80}
                          value={c.tagline}
                          onChange={(e) => set('tagline', e.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="تلفن سفارش‌ها" hint="خالی: تلفن فروشگاه در تنظیمات." error={err('phone')}>
                      {(id) => (
                        <TextInput
                          id={id}
                          dir="ltr"
                          inputMode="tel"
                          value={c.phone}
                          onChange={(e) => set('phone', e.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="شهر" required error={err('city')}>
                      {(id) => (
                        <TextInput id={id} value={c.city} onChange={(e) => set('city', e.target.value)} />
                      )}
                    </Field>
                    <Field
                      label="نشانی فروشگاه"
                      hint="خالی: نشانی فروشگاه در تنظیمات."
                      error={err('address')}
                    >
                      {(id) => (
                        <TextInput
                          id={id}
                          value={c.address}
                          onChange={(e) => set('address', e.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="درباره فروشگاه" className="md:col-span-2" error={err('about')}>
                      {(id) => (
                        <TextArea
                          id={id}
                          rows={3}
                          maxLength={1000}
                          value={c.about}
                          onChange={(e) => set('about', e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                  <CoverPicker hasCover={status.hasCover} />
                  <p className="mt-3 text-sm text-ink-3">
                    نام و لوگوی فروشگاه همان‌هایی است که در{' '}
                    <Link to="/settings" className="text-primary hover:underline">
                      تنظیمات
                    </Link>{' '}
                    و{' '}
                    <Link to="/print-settings" className="text-primary hover:underline">
                      قالب چاپ
                    </Link>{' '}
                    آمده است.
                  </p>
                </FormSection>
              </>
            ),
          },
          {
            id: 'delivery',
            label: 'ارسال',
            icon: <Truck />,
            description: 'محله‌هایی که به آن‌ها ارسال دارید، با هزینه و زمان رسیدن.',
            error: failed('areas') || failed('minOrder') || failed('freeDeliveryFrom'),
            content: (
              <>
                <FormSection
                  title="ارسال"
                  actions={
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<Plus className="size-4" />}
                      onClick={() => set('areas', [...c.areas, { name: '', fee: 0, minutes: 45 }])}
                    >
                      محله
                    </Button>
                  }
                >
                  <p className="mb-3 text-sm text-ink-2">
                    محله‌هایی که به آن‌ها می‌فرستید، با هزینه ارسال و زمان تقریبی رسیدن. مشتری فقط این محله‌ها را
                    می‌بیند.
                  </p>
                  {c.areas.length === 0 && (
                    <Alert tone="warn">هنوز محله‌ای تعیین نشده است؛ بدون آن سفارشی نمی‌رسد.</Alert>
                  )}
                  <div className="flex flex-col gap-2">
                    {c.areas.map((a, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
                      >
                        <Field label="محله" error={err(`areas.${i}.name`)} className="max-sm:col-span-2">
                          {(id) => (
                            <TextInput
                              id={id}
                              value={a.name}
                              onChange={(e) =>
                                set(
                                  'areas',
                                  c.areas.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                                )
                              }
                            />
                          )}
                        </Field>
                        <Field label="هزینه ارسال" error={err(`areas.${i}.fee`)}>
                          {(id) => (
                            <MoneyInput
                              id={id}
                              value={a.fee}
                              onChange={(fee) =>
                                set(
                                  'areas',
                                  c.areas.map((x, j) => (j === i ? { ...x, fee: fee ?? 0 } : x)),
                                )
                              }
                            />
                          )}
                        </Field>
                        <Field label="زمان رسیدن (دقیقه)" error={err(`areas.${i}.minutes`)}>
                          {(id) => (
                            <CountInput
                              id={id}
                              unit="دقیقه"
                              value={a.minutes}
                              onChange={(minutes) =>
                                set(
                                  'areas',
                                  c.areas.map((x, j) => (j === i ? { ...x, minutes: minutes ?? 0 } : x)),
                                )
                              }
                            />
                          )}
                        </Field>
                        <IconButton
                          label={`حذف محله ${a.name}`}
                          onClick={() =>
                            set(
                              'areas',
                              c.areas.filter((_, j) => j !== i),
                            )
                          }
                        >
                          <Trash2 className="size-4" />
                        </IconButton>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <Field label="کمترین مبلغ سفارش" hint="صفر: هر مبلغی." error={err('minOrder')}>
                      {(id) => (
                        <MoneyInput id={id} value={c.minOrder} onChange={(v) => set('minOrder', v ?? 0)} />
                      )}
                    </Field>
                    <Field
                      label="ارسال رایگان از"
                      hint="خالی: ارسال هیچ‌وقت رایگان نیست."
                      error={err('freeDeliveryFrom')}
                    >
                      {(id) => (
                        <MoneyInput
                          id={id}
                          value={c.freeDeliveryFrom}
                          onChange={(v) => set('freeDeliveryFrom', v)}
                        />
                      )}
                    </Field>
                  </div>
                </FormSection>
              </>
            ),
          },
          {
            id: 'hours',
            label: 'ساعت کاری',
            icon: <Clock />,
            description: 'روزها و ساعت‌هایی که سفارش می‌گیرید.',
            error: failed('hours'),
            content: (
              <>
                <FormSection
                  title="ساعت کاری"
                  actions={
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<Plus className="size-4" />}
                      onClick={() => set('hours', [...c.hours, { day: 0, from: '08:00', to: '22:00' }])}
                    >
                      ساعت
                    </Button>
                  }
                >
                  <p className="mb-3 text-sm text-ink-2">
                    {c.hours.length === 0
                      ? 'ساعتی تعیین نشده: هر وقت «سفارش می‌گیریم» روشن باشد سفارش می‌رسد.'
                      : 'بیرون از این ساعت‌ها فروشگاه در بازار بسته دیده می‌شود. ساعت پایان کمتر از شروع یعنی تا بامداد روز بعد.'}
                  </p>
                  <div className="flex flex-col gap-2">
                    {c.hours.map((h, i) => (
                      <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                        <Field label="روز">
                          {(id) => (
                            <Select
                              id={id}
                              value={h.day}
                              onChange={(e) =>
                                set(
                                  'hours',
                                  c.hours.map((x, j) =>
                                    j === i ? { ...x, day: Number(e.target.value) } : x,
                                  ),
                                )
                              }
                            >
                              {WEEK_DAYS.map((d, n) => (
                                <option key={d} value={n}>
                                  {d}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <Field label="از" error={err(`hours.${i}.from`)}>
                          {(id) => (
                            <TextInput
                              id={id}
                              type="time"
                              value={h.from}
                              onChange={(e) =>
                                set(
                                  'hours',
                                  c.hours.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)),
                                )
                              }
                            />
                          )}
                        </Field>
                        <Field label="تا" error={err(`hours.${i}.to`)}>
                          {(id) => (
                            <TextInput
                              id={id}
                              type="time"
                              value={h.to}
                              onChange={(e) =>
                                set(
                                  'hours',
                                  c.hours.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)),
                                )
                              }
                            />
                          )}
                        </Field>
                        <IconButton
                          label={`حذف ساعت ${WEEK_DAYS[h.day]}`}
                          onClick={() =>
                            set(
                              'hours',
                              c.hours.filter((_, j) => j !== i),
                            )
                          }
                        >
                          <Trash2 className="size-4" />
                        </IconButton>
                      </div>
                    ))}
                  </div>
                  {c.hours.length > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-2"
                      onClick={() => {
                        const first = c.hours[0]!;
                        set(
                          'hours',
                          WEEK_DAYS.map((_, day) => ({ day, from: first.from, to: first.to })),
                        );
                      }}
                    >
                      همین ساعت برای همه روزها
                    </Button>
                  )}
                </FormSection>
              </>
            ),
          },
          {
            id: 'payment',
            label: 'پرداخت',
            icon: <CreditCard />,
            description: 'روش‌هایی که مشتری می‌تواند با آن بپردازد.',
            error: failed('payOnDelivery') || failed('payOnline'),
            content: (
              <>
                <FormSection title="پرداخت">
                  <div className="flex flex-col gap-3">
                    <Switch
                      label="پرداخت در محل"
                      hint="مشتری هنگام تحویل نقد یا با کارتخوان پیک می‌پردازد."
                      checked={c.payOnDelivery}
                      onChange={(v) => set('payOnDelivery', v)}
                    />
                    <Switch
                      label="پرداخت آنلاین با درگاه فروشگاه"
                      hint="پول مستقیم به حساب بانکی درگاه شما می‌رود، نه به بازار."
                      checked={c.payOnline}
                      onChange={(v) => set('payOnline', v)}
                    />
                    {c.payOnline && !gatewayReady && (
                      <Alert
                        tone="warn"
                        action={
                          <Link to="/settings#settings-gateway" className="font-semibold underline">
                            راه‌اندازی درگاه
                          </Link>
                        }
                      >
                        برای پرداخت آنلاین، درگاه و حساب بانکی آن را در تنظیمات «پرداخت با QR» تعیین کنید.
                      </Alert>
                    )}
                    {err('payOnline') && <p className="text-sm text-bad">{err('payOnline')}</p>}
                  </div>
                </FormSection>
              </>
            ),
          },
          {
            id: 'stock',
            label: 'موجودی و صندوق',
            icon: <WarehouseIcon />,
            description: 'انبار و صندوقی که فروش اینترنتی از آن‌ها حساب می‌شود.',
            error: failed('warehouseId') || failed('cashBoxId') || failed('reserve'),
            content: (
              <>
                <FormSection title="موجودی و صندوق">
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="انبار فروش اینترنتی" hint="موجودی از این انبار نشان داده و کم می‌شود.">
                      {(id) => (
                        <Select
                          id={id}
                          value={c.warehouseId ?? ''}
                          onChange={(e) => set('warehouseId', e.target.value ? Number(e.target.value) : null)}
                        >
                          <option value="">انبار اصلی</option>
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="صندوق پول پرداخت در محل" hint="پولی که پیک می‌آورد به این صندوق می‌رود.">
                      {(id) => (
                        <Select
                          id={id}
                          value={c.cashBoxId ?? ''}
                          onChange={(e) => set('cashBoxId', e.target.value ? Number(e.target.value) : null)}
                        >
                          <option value="">صندوق اصلی</option>
                          {cashBoxes.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field
                      label="ذخیره قفسه"
                      hint="این تعداد از هر کالا آنلاین فروخته نمی‌شود تا دو بار فروش نرود."
                    >
                      {(id) => (
                        <CountInput
                          id={id}
                          unit="عدد"
                          value={c.reserve}
                          onChange={(n) => set('reserve', n ?? 0)}
                        />
                      )}
                    </Field>
                  </div>
                </FormSection>
              </>
            ),
          },
          {
            id: 'coupons',
            label: 'کد تخفیف',
            icon: <TicketPercent />,
            description: 'کدهایی که مشتری هنگام خرید وارد می‌کند.',
            error: failed('coupons'),
            content: (
              <>
                <CouponsSection coupons={c.coupons} onChange={(v) => set('coupons', v)} err={err} />
              </>
            ),
          },
        ]}
      />

      <div className="no-print fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:right-64">
        <div className="mx-auto flex max-w-[1400px] items-center justify-end gap-3">
          {dirty && <span className="text-sm text-ink-3">تغییرات ذخیره نشده</span>}
          <Button type="submit" loading={save.isPending} disabled={!dirty}>
            ذخیره
          </Button>
        </div>
      </div>
    </form>
  );
}

function ConnectionSection({ status }: { status: OnlineStatus }) {
  const { confirm } = useFeedback();
  const sync = useAction(() => api.post<OnlineStatus>('/online/sync'), { success: 'با بازار هماهنگ شد' });
  const disconnect = useAction(() => api.post('/online/disconnect'), { success: 'اتصال به بازار قطع شد' });
  return (
    <FormSection
      title="اتصال به بازار"
      actions={
        status.lastError ? (
          <Badge tone="bad" dot>
            ارتباط برقرار نیست
          </Badge>
        ) : (
          <Badge tone="good" dot>
            وصل
          </Badge>
        )
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-ink-2">
          <span>
            بازار: <bdi dir="ltr">{status.marketUrl}</bdi>
          </span>
          <span>
            آخرین هماهنگی: <JDateTime at={status.lastSyncAt} />
          </span>
          <span>کالای در فروش: {fa(status.published)}</span>
        </div>
        {status.lastError && (
          <p className="rounded-lg bg-bad-soft px-2 py-1 text-bad-soft-ink">{status.lastError}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {status.storeUrl && (
            <a
              href={status.storeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium hover:bg-surface-2"
            >
              <ExternalLink className="size-4" />
              صفحه فروشگاه در بازار
            </a>
          )}
          <Button
            size="sm"
            variant="secondary"
            icon={<RefreshCw className="size-4" />}
            loading={sync.isPending}
            onClick={() => sync.mutate(undefined)}
          >
            هماهنگی اکنون
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Unplug className="size-4" />}
            loading={disconnect.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: 'قطع اتصال از بازار',
                  message:
                    'فروشگاه دیگر سفارش تازه نمی‌گیرد و قیمت‌ها به‌روز نمی‌شود. سفارش‌های تمام‌شده و فاکتورها می‌مانند. برای اتصال دوباره کد تازه لازم است.',
                  confirmLabel: 'قطع اتصال',
                  danger: true,
                })
              )
                disconnect.mutate(undefined);
            }}
          >
            قطع اتصال
          </Button>
        </div>
      </div>
    </FormSection>
  );
}

/** The wide picture at the top of the shop's page; the browser shrinks it before sending. */
function CoverPicker({ hasCover }: { hasCover: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      setVersion((v) => v + 1);
      await qc.invalidateQueries({ queryKey: ['/online/status'] });
      toast(done);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label="انتخاب عکس سربرگ"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            void run(async () => api.upload('/online/cover', await shrinkImage(f)), 'عکس سربرگ ذخیره شد');
        }}
      />
      {hasCover ? (
        <img
          src={`/api/online/cover?v=${version}`}
          alt="عکس سربرگ فروشگاه"
          className="h-20 w-48 rounded-xl border border-line object-cover"
        />
      ) : (
        <span className="grid h-20 w-48 place-items-center rounded-xl border border-dashed border-line text-xs text-ink-3">
          بدون عکس سربرگ
        </span>
      )}
      <div className="flex flex-col gap-1.5">
        <Button size="sm" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
          {hasCover ? 'عوض کردن عکس سربرگ' : 'افزودن عکس سربرگ'}
        </Button>
        {hasCover && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => api.del('/online/cover'), 'عکس سربرگ برداشته شد')}
          >
            حذف عکس
          </Button>
        )}
      </div>
    </div>
  );
}

const COUPON_KINDS: { value: MarketCoupon['kind']; label: string }[] = [
  { value: 'percent', label: 'درصد' },
  { value: 'amount', label: 'مبلغ' },
  { value: 'delivery', label: 'ارسال رایگان' },
];

function CouponsSection({
  coupons,
  onChange,
  err,
}: {
  coupons: MarketCoupon[];
  onChange: (v: MarketCoupon[]) => void;
  err: (path: string) => string | undefined;
}) {
  const edit = (i: number, patch: Partial<MarketCoupon>) =>
    onChange(coupons.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <FormSection
      title="کد تخفیف"
      actions={
        <Button
          size="sm"
          variant="soft"
          icon={<Plus className="size-4" />}
          onClick={() => onChange([...coupons, newCoupon()])}
        >
          کد تازه
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-2">
        کدی که در پیامک، اینستاگرام یا روی کیسه خرید می‌دهید؛ مشتری هنگام خرید آن را وارد می‌کند.
      </p>
      {coupons.length === 0 && <p className="text-sm text-ink-3">کد تخفیفی ندارید.</p>}
      <div className="flex flex-col gap-3">
        {coupons.map((k, i) => (
          <div key={i} className="rounded-xl border border-line p-3">
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="کد" error={err(`coupons.${i}.code`)}>
                {(id) => (
                  <TextInput
                    id={id}
                    dir="ltr"
                    placeholder="SALAM"
                    value={k.code}
                    onChange={(e) => edit(i, { code: e.target.value.toUpperCase() })}
                  />
                )}
              </Field>
              <div className="flex flex-col gap-1.5 md:col-span-2">
                <span className="text-sm font-medium text-ink-2">نوع</span>
                <Segmented<MarketCoupon['kind']>
                  label={`نوع تخفیف ${k.code}`}
                  value={k.kind}
                  onChange={(kind) => edit(i, { kind, value: kind === 'percent' ? 10 : 0 })}
                  options={COUPON_KINDS}
                />
              </div>
              {k.kind === 'percent' && (
                <Field label="درصد" error={err(`coupons.${i}.value`)}>
                  {(id) => (
                    <CountInput
                      id={id}
                      unit="٪"
                      value={k.value}
                      onChange={(n) => edit(i, { value: n ?? 0 })}
                    />
                  )}
                </Field>
              )}
              {k.kind === 'amount' && (
                <Field label="مبلغ تخفیف" error={err(`coupons.${i}.value`)}>
                  {(id) => (
                    <MoneyInput id={id} value={k.value} onChange={(v) => edit(i, { value: v ?? 0 })} />
                  )}
                </Field>
              )}
              {k.kind === 'percent' && (
                <Field label="سقف تخفیف" hint="خالی: بی‌سقف.">
                  {(id) => (
                    <MoneyInput id={id} value={k.maxDiscount} onChange={(v) => edit(i, { maxDiscount: v })} />
                  )}
                </Field>
              )}
              <Field label="کمترین خرید">
                {(id) => (
                  <MoneyInput id={id} value={k.minOrder} onChange={(v) => edit(i, { minOrder: v ?? 0 })} />
                )}
              </Field>
              <Field label="بار استفاده هر مشتری">
                {(id) => (
                  <CountInput
                    id={id}
                    unit="بار"
                    value={k.perCustomer}
                    onChange={(n) => edit(i, { perCustomer: n ?? 1 })}
                  />
                )}
              </Field>
              <Field label="تا تاریخ" hint="خالی: همیشه.">
                {(id) => <DateInput id={id} value={k.endsOn} onChange={(endsOn) => edit(i, { endsOn })} />}
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <Checkbox
                label="فقط خرید اول"
                checked={k.firstOrderOnly}
                onChange={(firstOrderOnly) => edit(i, { firstOrderOnly })}
              />
              <Switch label="فعال" checked={k.active} onChange={(active) => edit(i, { active })} />
              <Button
                size="sm"
                variant="ghost"
                className="ms-auto"
                icon={<Trash2 className="size-4" />}
                onClick={() => onChange(coupons.filter((_, j) => j !== i))}
              >
                حذف کد
              </Button>
            </div>
          </div>
        ))}
      </div>
    </FormSection>
  );
}
