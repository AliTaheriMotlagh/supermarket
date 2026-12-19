// Administration: store settings (tax, rounding, scale labels, receipt), checkout registers, users and
// roles with grouped permissions, the audit log, backup download, and the not-found page.

import {
  Barcode,
  Compass,
  DatabaseBackup,
  FolderInput,
  Landmark,
  Lock,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Server,
  ShoppingCart,
  Store,
  ToggleRight,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Role, User } from '#contracts/auth.ts';
import { GATEWAY_PROVIDERS } from '#contracts/gateway.ts';
import type { Warehouse } from '#contracts/inventory.ts';
import { PERMISSION_GROUPS, PERMISSIONS, type Permission } from '#contracts/permissions.ts';
import { CARD_READER_DRIVERS, type Register } from '#contracts/sales.ts';
import { FEATURES, type Feature, type Settings } from '#contracts/settings.ts';
import type { BankAccount, CashBox } from '#contracts/treasury.ts';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  fa,
  JDateTime,
  MoneyInput,
  PageHeader,
  PercentInput,
  Segmented,
  Select,
  Switch,
  Tabs,
  TextArea,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { EntityDialog, EntityPage } from '../components/crud.tsx';
import { FormSection, SectionedForm, Toolbar } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { desktop, isDesktop } from '../lib/desktop.ts';
import { saveUrl } from '../lib/downloads.ts';
import { useAction, useApi, useForm } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

// ———————————————————————————————— Settings

export function SettingsPage() {
  const data = useApi<Settings>('/settings').data;
  if (!data) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return <SettingsForm initial={data} />;
}

const ROUNDING_HINT: Record<Settings['pos']['roundingMode'], string> = {
  none: 'مبلغ رسید همان جمع کالاهاست.',
  down: 'کسر مبلغ کم می‌شود؛ به نفع مشتری.',
  nearest: 'به نزدیک‌ترین مضرب، بالا یا پایین.',
  up: 'کسر مبلغ تا مضرب بعدی بالا می‌رود.',
};

function SettingsForm({ initial }: { initial: Settings }) {
  const form = useForm<Settings>(initial);
  const v = form.values;
  // What the server has: the save bar shows while the form differs from it.
  const [saved, setSaved] = useState(initial);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const set = <K extends Exclude<keyof Settings, 'demo'>>(section: K, patch: Partial<Settings[K]>) =>
    form.set(section, { ...v[section], ...patch } as Settings[K]);
  const save = useAction(() => api.put<Settings>('/settings', v), {
    success: 'تنظیمات ذخیره شد',
    onSuccess: (s) => {
      form.reset(s);
      setSaved(s);
    },
    onError: form.fail,
  });
  const err = (path: string) => form.errors[path];
  const failed = (prefix: string) => Object.keys(form.errors).some((k) => k.startsWith(prefix));
  return (
    <>
      <PageHeader
        title="تنظیمات فروشگاه"
        actions={
          <>
            <Button
              variant="secondary"
              icon={<DatabaseBackup className="size-4" />}
              onClick={() => void saveUrl('/api/system/backup', 'backup.tar.gz')}
            >
              دریافت نسخه پشتیبان
            </Button>
            <Button
              icon={<Save className="size-4" />}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              ذخیره
            </Button>
          </>
        }
      />
      <div className="pb-20">
        <SectionedForm
          label="بخش‌های تنظیمات"
          parts={[
            {
              id: 'store',
              label: 'فروشگاه',
              icon: <Store />,
              description: 'نام، نشانی و شناسه‌هایی که روی رسید و فاکتور می‌آید.',
              error: failed('store.'),
              content: (
                <>
                  <FormSection title="مشخصات فروشگاه" description="در سربرگ رسید و فاکتورها چاپ می‌شود.">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Field label="نام فروشگاه" error={err('store.name')}>
                        {(id) => (
                          <TextInput
                            id={id}
                            value={v.store.name}
                            onChange={(e) => set('store', { name: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="نام حقوقی">
                        {(id) => (
                          <TextInput
                            id={id}
                            value={v.store.legalName}
                            onChange={(e) => set('store', { legalName: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="تلفن">
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.store.phone}
                            onChange={(e) => set('store', { phone: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="کد اقتصادی">
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.store.economicCode}
                            onChange={(e) => set('store', { economicCode: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="شناسه ملی">
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.store.nationalId}
                            onChange={(e) => set('store', { nationalId: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="شماره ثبت">
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.store.registrationNo}
                            onChange={(e) => set('store', { registrationNo: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="کد پستی">
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.store.postalCode}
                            onChange={(e) => set('store', { postalCode: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="نشانی" className="md:col-span-2">
                        {(id) => (
                          <TextInput
                            id={id}
                            value={v.store.address}
                            onChange={(e) => set('store', { address: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field label="متن پایین رسید" className="md:col-span-3">
                        {(id) => (
                          <TextArea
                            id={id}
                            rows={2}
                            value={v.store.receiptFooter}
                            onChange={(e) => set('store', { receiptFooter: e.target.value })}
                          />
                        )}
                      </Field>
                    </div>
                  </FormSection>
                </>
              ),
            },
            {
              id: 'features',
              label: 'امکانات',
              icon: <ToggleRight />,
              description: 'بخش‌هایی از برنامه که روشن یا خاموش است.',
              content: (
                <>
                  <FormSection
                    title="امکانات برنامه"
                    description="بخشی را که به کارتان نمی‌آید خاموش کنید تا از منوها و فرم‌ها کنار برود؛ داده‌هایش می‌ماند و با روشن کردن دوباره برمی‌گردد."
                  >
                    <div className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
                      {(Object.keys(FEATURES) as Feature[]).map((f) => (
                        <Switch
                          key={f}
                          label={FEATURES[f].label}
                          hint={FEATURES[f].hint}
                          checked={v.features[f]}
                          onChange={(c) => set('features', { [f]: c })}
                        />
                      ))}
                      <Switch
                        label="فروشگاه نمونه (آموزش)"
                        hint="صفحه ورود، ورود یک‌لمسی کاربران نمونه را نشان می‌دهد و همه صفحه‌ها برچسب «نسخه نمایشی» دارند"
                        checked={v.demo}
                        onChange={(c) => form.set('demo', c)}
                      />
                    </div>
                  </FormSection>
                </>
              ),
            },
            {
              id: 'pos',
              label: 'صندوق فروش',
              icon: <ShoppingCart />,
              description: 'آنچه در صندوق فروش و روی رسید اثر دارد.',
              error: failed('pos.'),
              content: (
                <>
                  <FormSection
                    title="گرد کردن مبلغ رسید"
                    description="مبلغ قابل پرداخت هر رسید به مضربی از این مبلغ گرد می‌شود."
                  >
                    <div className="flex flex-col gap-4">
                      <Field label="روش گرد کردن" hint={ROUNDING_HINT[v.pos.roundingMode]}>
                        {() => (
                          <Segmented
                            label="روش گرد کردن"
                            fill
                            value={v.pos.roundingMode}
                            onChange={(roundingMode) => set('pos', { roundingMode })}
                            options={[
                              { value: 'none', label: 'گرد نکن' },
                              { value: 'down', label: 'به پایین' },
                              { value: 'nearest', label: 'نزدیک‌ترین' },
                              { value: 'up', label: 'به بالا' },
                            ]}
                          />
                        )}
                      </Field>
                      {v.pos.roundingMode !== 'none' && (
                        <Field
                          label="گرد کردن به مضرب"
                          hint="حداکثر ۱۰,۰۰۰ تومان"
                          error={err('pos.roundingStep')}
                          className="md:max-w-xs"
                        >
                          {(id) => (
                            <MoneyInput
                              id={id}
                              value={v.pos.roundingStep}
                              onChange={(r) => set('pos', { roundingStep: r ?? 10 })}
                            />
                          )}
                        </Field>
                      )}
                    </div>
                  </FormSection>
                  <FormSection title="رسید">
                    <div className="flex flex-col gap-4">
                      <Field label="عرض کاغذ رسید">
                        {() => (
                          <Segmented
                            label="عرض کاغذ رسید"
                            fill
                            value={String(v.pos.receiptWidthMm) as '80' | '58'}
                            onChange={(w) => set('pos', { receiptWidthMm: Number(w) as 58 | 80 })}
                            options={[
                              { value: '80', label: '۸۰ میلی‌متر' },
                              { value: '58', label: '۵۸ میلی‌متر' },
                            ]}
                            className="md:max-w-sm"
                          />
                        )}
                      </Field>
                      <Switch
                        label="چاپ خودکار رسید پس از هر فروش"
                        checked={v.pos.printReceipt}
                        onChange={(c) => set('pos', { printReceipt: c })}
                      />
                    </div>
                  </FormSection>
                  <FormSection title="فروش در صندوق">
                    <div className="flex flex-col gap-4">
                      <Field
                        label="سقف تخفیف صندوق"
                        hint="تخفیف ردیف‌ها و فاکتور روی هم؛ ۱۰۰ یعنی بدون سقف"
                        error={err('pos.maxDiscountBp')}
                        className="md:max-w-xs"
                      >
                        {(id) => (
                          <PercentInput
                            id={id}
                            value={v.pos.maxDiscountBp}
                            onChange={(bp) => set('pos', { maxDiscountBp: bp ?? 10_000 })}
                          />
                        )}
                      </Field>
                      <Switch
                        label="فروش با موجودی منفی مجاز است"
                        hint="در سوپرمارکت معمولاً روشن است تا صف صندوق نایستد"
                        checked={v.pos.allowNegativeStock}
                        onChange={(c) => set('pos', { allowNegativeStock: c })}
                      />
                    </div>
                  </FormSection>
                </>
              ),
            },
            {
              id: 'gateway',
              label: 'پرداخت با QR',
              icon: <QrCode />,
              description: 'درگاه پرداخت اینترنتی برای پرداخت با گوشی در صندوق.',
              error: failed('gateway.'),
              content: (
                <>
                  <GatewaySection value={v.gateway} onChange={(patch) => set('gateway', patch)} err={err} />
                </>
              ),
            },
            {
              id: 'tax',
              label: 'مالیات و مؤدیان',
              icon: <Landmark />,
              description: 'نرخ مالیات و ارسال صورتحساب‌ها به سامانه مؤدیان.',
              error: failed('tax.') || failed('moadian.'),
              content: (
                <>
                  <FormSection
                    title="مالیات بر ارزش افزوده"
                    description="نرخی که برای هر کالای بدون نرخ جداگانه حساب می‌شود."
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Field
                        label="نرخ پیش‌فرض مالیات بر ارزش افزوده (٪)"
                        hint="برای کالایی که نرخ جداگانه ندارد"
                        error={err('tax.vatRateBp')}
                      >
                        {(id) => (
                          <PercentInput
                            id={id}
                            value={v.tax.vatRateBp}
                            onChange={(bp) => set('tax', { vatRateBp: bp ?? 0 })}
                          />
                        )}
                      </Field>
                    </div>
                  </FormSection>
                  <MoadianSettings
                    v={v.moadian}
                    set={(patch) => set('moadian', patch)}
                    err={err}
                    economicCode={v.store.economicCode}
                  />
                </>
              ),
            },
            {
              id: 'scale',
              label: 'ترازو و بارکد',
              icon: <Barcode />,
              description: 'بارکد برچسب ترازو و کدینگ کالاهای بدون بارکد.',
              error: failed('scale.') || failed('barcode.'),
              content: (
                <>
                  <FormSection
                    title="بارکد ترازو و کدینگ داخلی"
                    description="برچسب‌هایی که ترازو چاپ می‌کند و بارکدی که برنامه به کالای بدون بارکد می‌دهد."
                  >
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Field
                        label="پیشوند بارکد ترازو"
                        hint="با ویرگول جدا کنید؛ مثلاً ۲۱، ۲۲"
                        error={err('scale.prefixes')}
                      >
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.scale.prefixes.join(',')}
                            onChange={(e) =>
                              set('scale', {
                                prefixes: e.target.value
                                  .split(/[,،\s]+/)
                                  .map((x) => x.trim())
                                  .filter(Boolean),
                              })
                            }
                          />
                        )}
                      </Field>
                      <Field label="ارقام کد کالا روی برچسب">
                        {(id) => (
                          <Select
                            id={id}
                            value={v.scale.itemDigits}
                            onChange={(e) => set('scale', { itemDigits: Number(e.target.value) })}
                          >
                            {[3, 4, 5, 6].map((n) => (
                              <option key={n} value={n}>
                                {fa(n)} رقم
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="ارقام مقدار روی برچسب">
                        {(id) => (
                          <Select
                            id={id}
                            value={v.scale.valueDigits}
                            onChange={(e) => set('scale', { valueDigits: Number(e.target.value) })}
                          >
                            {[4, 5, 6].map((n) => (
                              <option key={n} value={n}>
                                {fa(n)} رقم
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="مقدار برچسب">
                        {() => (
                          <Segmented
                            label="مقدار برچسب"
                            fill
                            value={v.scale.valueKind}
                            onChange={(valueKind) => set('scale', { valueKind })}
                            options={[
                              { value: 'weight', label: 'وزن (گرم)' },
                              { value: 'price', label: 'قیمت' },
                            ]}
                          />
                        )}
                      </Field>
                      {v.scale.valueKind === 'price' && (
                        <Field label="واحد قیمت برچسب">
                          {() => (
                            <Segmented
                              label="واحد قیمت برچسب"
                              fill
                              value={v.scale.priceUnit}
                              onChange={(priceUnit) => set('scale', { priceUnit })}
                              options={[
                                { value: 'toman', label: 'تومان' },
                                { value: 'rial', label: 'ریال' },
                              ]}
                            />
                          )}
                        </Field>
                      )}
                      <Field
                        label="پیشوند بارکد داخلی"
                        hint="برای کالای بدون بارکد کارخانه"
                        error={err('barcode.internalPrefix')}
                      >
                        {(id) => (
                          <TextInput
                            id={id}
                            dir="ltr"
                            value={v.barcode.internalPrefix}
                            onChange={(e) => set('barcode', { internalPrefix: e.target.value })}
                          />
                        )}
                      </Field>
                    </div>
                  </FormSection>
                </>
              ),
            },
            {
              id: 'server',
              label: 'سرور و پشتیبان',
              icon: <Server />,
              description: 'نشانی این سرور در شبکه و پشتیبان‌گیری.',
              content: (
                <>
                  <ServerAddresses />
                  <DesktopBackups />
                </>
              ),
            },
          ]}
        />
      </div>
      {dirty && (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur lg:right-64">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <p className="text-sm text-ink-2">تغییرهای ذخیره‌نشده دارید.</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => form.reset(saved)}>
                لغو تغییرها
              </Button>
              <Button
                icon={<Save className="size-4" />}
                loading={save.isPending}
                onClick={() => save.mutate(undefined)}
              >
                ذخیره
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ———————————————————————————————— Registers

export function RegistersPage() {
  const warehouses = useApi<Warehouse[]>('/warehouses').data ?? [];
  const cash = useApi<CashBox[]>('/cash-boxes').data ?? [];
  const banks = useApi<BankAccount[]>('/bank-accounts').data ?? [];
  const { can } = useSession();
  return (
    <EntityPage<Register>
      title="صندوق‌های فروش (POS)"
      subtitle="هر صندوق از یک انبار کالا برمی‌دارد، نقد را در یک صندوق وجه نگه می‌دارد و کارتخوانش به یک حساب بانکی واریز می‌شود"
      path="/registers"
      noun="صندوق فروش"
      canWrite={can('settings.manage')}
      columns={[
        { key: 'n', header: 'نام', cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'w', header: 'انبار', cell: (r) => r.warehouseName },
        { key: 'c', header: 'صندوق وجه نقد', cell: (r) => r.cashBoxName },
        {
          key: 'b',
          header: 'حساب کارتخوان',
          cell: (r) => r.bankAccountName ?? <span className="text-ink-3">—</span>,
        },
        {
          key: 'cr',
          header: 'کارتخوان متصل',
          cell: (r) =>
            r.cardReader ? (
              <Badge tone="primary">{CARD_READER_DRIVERS[r.cardReader.driver]}</Badge>
            ) : (
              <span className="text-ink-3">دستی</span>
            ),
        },
      ]}
      fields={[
        { name: 'name', label: 'نام صندوق', required: true },
        {
          name: 'warehouseId',
          label: 'انبار',
          type: 'select',
          required: true,
          options: warehouses.filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.name })),
        },
        {
          name: 'cashBoxId',
          label: 'صندوق وجه نقد',
          type: 'select',
          required: true,
          options: cash.filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.name })),
        },
        {
          name: 'bankAccountId',
          label: 'حساب بانکی کارتخوان',
          type: 'select',
          options: banks.filter((b) => b.isActive).map((b) => ({ value: b.id, label: b.name })),
        },
        {
          name: 'crDriver',
          label: 'کارتخوان متصل',
          type: 'select',
          hint: 'خالی: مبلغ کارتخوان دستی ثبت می‌شود',
          options: Object.entries(CARD_READER_DRIVERS).map(([value, label]) => ({ value, label })),
        },
        { name: 'crUrl', label: 'نشانی رابط کارتخوان', type: 'ltr', hint: 'مثلاً http://192.168.1.50:8085' },
        { name: 'crTerminal', label: 'شماره پایانه', type: 'ltr' },
        { name: 'crTimeout', label: 'مهلت کشیدن کارت (ثانیه)', type: 'number' },
        { name: 'isActive', label: 'فعال', type: 'checkbox' },
      ]}
      blank={{
        name: '',
        warehouseId: warehouses[0]?.id ?? null,
        cashBoxId: cash[0]?.id ?? null,
        bankAccountId: banks[0]?.id ?? null,
        crTimeout: 90,
        isActive: true,
      }}
      toInput={({ crDriver, crUrl, crTerminal, crTimeout, ...v }) => ({
        ...v,
        cardReader: crDriver
          ? {
              driver: crDriver,
              url: crUrl || undefined,
              terminalId: crTerminal || undefined,
              timeoutSec: crTimeout || 90,
            }
          : null,
      })}
      toForm={(r) => ({
        crDriver: r.cardReader?.driver ?? null,
        crUrl: r.cardReader?.url ?? '',
        crTerminal: r.cardReader?.terminalId ?? '',
        crTimeout: r.cardReader?.timeoutSec ?? 90,
        name: r.name,
        warehouseId: r.warehouseId,
        cashBoxId: r.cashBoxId,
        bankAccountId: r.bankAccountId,
        isActive: r.isActive,
      })}
    />
  );
}

// ———————————————————————————————— Users and roles

export function UsersPage() {
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  return (
    <>
      <PageHeader
        title="کاربران و نقش‌ها"
        subtitle="هر کاربر یک نقش دارد؛ نقش تعیین می‌کند چه صفحه‌ها و کارهایی در دسترس اوست"
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'users', label: 'کاربران' },
          { value: 'roles', label: 'نقش‌ها و دسترسی‌ها' },
        ]}
      />
      {tab === 'users' ? <Users /> : <Roles />}
    </>
  );
}

function Users() {
  const users = useApi<User[]>('/users');
  const roles = useApi<Role[]>('/roles').data ?? [];
  const visitors = useApi<{ id: number; name: string }[]>('/parties/options', { role: 'visitor' }).data ?? [];
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  return (
    <Card padded={false}>
      <Toolbar>
        <span className="grow" />
        <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
          کاربر جدید
        </Button>
      </Toolbar>
      <DataTable
        rows={users.data}
        rowKey={(u) => u.id}
        loading={users.isFetching}
        columns={[
          { key: 'n', header: 'نام', cell: (u) => <span className="font-medium">{u.fullName}</span> },
          {
            key: 'u',
            header: 'نام کاربری',
            cell: (u) => (
              <span dir="ltr" className="num text-ink-2">
                {u.username}
              </span>
            ),
          },
          { key: 'r', header: 'نقش', cell: (u) => <Badge tone="primary">{u.roleName}</Badge> },
          { key: 'l', header: 'آخرین ورود', cell: (u) => <JDateTime at={u.lastLoginAt} /> },
          {
            key: 's',
            header: 'وضعیت',
            cell: (u) => (u.isActive ? <Badge tone="good">فعال</Badge> : <Badge>غیرفعال</Badge>),
          },
          {
            key: 'x',
            header: '',
            align: 'end',
            cell: (u) => (
              <Button
                size="sm"
                variant="ghost"
                icon={<Pencil className="size-3.5" />}
                onClick={() => setEditing(u)}
              >
                ویرایش
              </Button>
            ),
          },
        ]}
      />
      {editing && (
        <EntityDialog
          open
          onClose={() => setEditing(null)}
          editing={editing !== 'new'}
          title={editing === 'new' ? 'کاربر جدید' : `ویرایش ${editing.fullName}`}
          fields={[
            { name: 'fullName', label: 'نام و نام خانوادگی', required: true },
            {
              name: 'username',
              label: 'نام کاربری',
              type: 'ltr',
              required: true,
              hint: 'حروف انگلیسی و عدد',
            },
            {
              name: 'roleId',
              label: 'نقش',
              type: 'select',
              required: true,
              options: roles.map((r) => ({ value: r.id, label: r.name })),
            },
            {
              name: 'partyId',
              label: 'شخص ویزیتور',
              type: 'select',
              hint: 'فقط برای کاربرِ ویزیتور: سفارش‌ها به نام این شخص ثبت می‌شود',
              options: visitors.map((p) => ({ value: p.id, label: p.name })),
            },
            {
              name: 'password',
              label: editing === 'new' ? 'رمز عبور' : 'رمز عبور جدید',
              type: 'ltr',
              required: editing === 'new',
              hint: editing === 'new' ? 'حداقل ۶ نویسه' : 'خالی بگذارید تا تغییر نکند',
            },
            {
              name: 'isActive',
              label: 'فعال (غیرفعال کردن، کاربر را از همه دستگاه‌ها خارج می‌کند)',
              type: 'checkbox',
            },
          ]}
          initial={
            editing === 'new'
              ? {
                  fullName: '',
                  username: '',
                  roleId: roles.find((r) => r.code === 'cashier')?.id ?? roles[0]?.id ?? null,
                  partyId: null,
                  password: '',
                  isActive: true,
                }
              : {
                  fullName: editing.fullName,
                  username: editing.username,
                  roleId: editing.roleId,
                  partyId: editing.partyId,
                  password: '',
                  isActive: editing.isActive,
                }
          }
          submit={(v) => {
            const body = { ...v, password: v.password ? v.password : undefined };
            return editing === 'new' ? api.post('/users', body) : api.put(`/users/${editing.id}`, body);
          }}
        />
      )}
    </Card>
  );
}

function Roles() {
  const roles = useApi<Role[]>('/roles');
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  return (
    <Card padded={false}>
      <Toolbar>
        <span className="grow" />
        <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
          نقش جدید
        </Button>
      </Toolbar>
      <DataTable
        rows={roles.data}
        rowKey={(r) => r.id}
        loading={roles.isFetching}
        onRowClick={(r) => setEditing(r)}
        columns={[
          { key: 'n', header: 'نقش', cell: (r) => <span className="font-medium">{r.name}</span> },
          {
            key: 'c',
            header: 'کد',
            cell: (r) => (
              <span dir="ltr" className="text-ink-3">
                {r.code}
              </span>
            ),
          },
          {
            key: 'p',
            header: 'دسترسی‌ها',
            align: 'end',
            cell: (r) => <span className="num">{fa(r.permissions.length)}</span>,
          },
          { key: 's', header: '', cell: (r) => r.isSystem && <Badge>پیش‌فرض</Badge> },
        ]}
      />
      {editing && <RoleDialog role={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function RoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const form = useForm({
    code: role?.code ?? '',
    name: role?.name ?? '',
    permissions: role?.permissions ?? ([] as Permission[]),
  });
  const save = useAction(
    () => (role ? api.put(`/roles/${role.id}`, form.values) : api.post('/roles', form.values)),
    { success: 'نقش ذخیره شد', onSuccess: onClose, onError: form.fail },
  );
  const has = new Set(form.values.permissions);
  const toggle = (p: Permission, on: boolean) =>
    form.set(
      'permissions',
      on ? [...form.values.permissions, p] : form.values.permissions.filter((x) => x !== p),
    );
  const all = Object.keys(PERMISSIONS) as Permission[];
  const grouped = PERMISSION_GROUPS.map((g) => ({
    ...g,
    items: all.filter((p) =>
      g.prefix ? p.startsWith(g.prefix) : !PERMISSION_GROUPS.some((o) => o.prefix && p.startsWith(o.prefix)),
    ),
  }));
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={role ? `نقش ${role.name}` : 'نقش جدید'}
      footer={
        <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
          ذخیره
        </Button>
      }
    >
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="نام نقش" required error={form.errors.name}>
          {(id) => (
            <TextInput id={id} value={form.values.name} onChange={(e) => form.set('name', e.target.value)} />
          )}
        </Field>
        <Field label="کد" required error={form.errors.code} hint="حروف کوچک انگلیسی؛ مثلاً stock_keeper">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              value={form.values.code}
              disabled={role?.isSystem}
              onChange={(e) => form.set('code', e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {grouped.map((g) => (
          <fieldset key={g.title} className="rounded-lg border border-line p-3">
            <legend className="flex items-center gap-2 px-1 text-sm font-semibold">
              {g.title}
              <button
                type="button"
                className="text-xs font-normal text-primary"
                onClick={() => {
                  const allOn = g.items.every((p) => has.has(p));
                  form.set(
                    'permissions',
                    allOn
                      ? form.values.permissions.filter((p) => !g.items.includes(p))
                      : [...new Set([...form.values.permissions, ...g.items])],
                  );
                }}
              >
                {g.items.every((p) => has.has(p)) ? 'هیچ‌کدام' : 'همه'}
              </button>
            </legend>
            <div className="flex flex-col gap-2">
              {g.items.map((p) => (
                <Checkbox
                  key={p}
                  label={PERMISSIONS[p]}
                  checked={has.has(p)}
                  onChange={(on) => toggle(p, on)}
                />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </Dialog>
  );
}

// ———————————————————————————————— Not found

/** Home of a user whose roles give no screen yet. */
export function NoAccessPage() {
  return (
    <>
      <PageHeader title="هنوز دسترسی ندارید" />
      <EmptyState icon={<Lock />} title="نقش شما هنوز به هیچ بخشی دسترسی نمی‌دهد">
        از مدیر فروشگاه بخواهید در «کاربران و نقش‌ها» دسترسی لازم را به شما بدهد، سپس دوباره وارد شوید.
      </EmptyState>
    </>
  );
}

export function NotFoundPage() {
  return (
    <EmptyState icon={<Compass />} title="این صفحه پیدا نشد">
      <Link className="text-primary" to="/">
        بازگشت به صفحه اصلی
      </Link>
    </EmptyState>
  );
}

function MoadianSettings({
  v,
  set,
  err,
  economicCode,
}: {
  v: Settings['moadian'];
  set: (p: Partial<Settings['moadian']>) => void;
  err: (path: string) => string | undefined;
  economicCode: string;
}) {
  const { toast } = useFeedback();
  const check = useAction(
    () => api.post<{ nameTrade?: string; fiscalStatus?: string; economicCode?: string }>('/moadian/check'),
    {
      onSuccess: (r) =>
        toast(
          `اتصال برقرار است: ${r.nameTrade ?? ''} — وضعیت حافظه ${r.fiscalStatus ?? 'نامشخص'}${r.economicCode ? ` — شماره اقتصادی ${r.economicCode}` : ''}`,
        ),
    },
  );
  return (
    <FormSection
      id="settings-moadian"
      title="سامانه مؤدیان (صورتحساب الکترونیکی)"
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={check.isPending}
          onClick={() => check.mutate(undefined)}
        >
          بررسی اتصال
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="md:col-span-3">
          <Checkbox
            label="ارسال خودکار صورتحساب‌ها به سامانه مؤدیان"
            hint="هر فروش و برگشت از فروش از تاریخ شروع، در پس‌زمینه ارسال و پیگیری می‌شود"
            checked={v.enabled}
            onChange={(c) => set({ enabled: c })}
          />
        </div>
        <Field
          label="شناسه یکتای حافظه مالیاتی"
          hint="۶ حرف و رقم، از کارپوشه سامانه مؤدیان"
          error={err('moadian.memoryId')}
        >
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              maxLength={6}
              value={v.memoryId}
              onChange={(e) => set({ memoryId: e.target.value.toUpperCase() })}
            />
          )}
        </Field>
        <Field label="ارسال فروش‌ها از تاریخ" hint="فروش‌های پیش از این تاریخ ارسال نمی‌شوند">
          {(id) => <DateInput id={id} value={v.startDate} onChange={(d) => set({ startDate: d })} />}
        </Field>
        <Field label="شماره اقتصادی فروشنده" hint="در بخش مشخصات فروشگاه وارد می‌شود">
          {(id) => <TextInput id={id} dir="ltr" value={economicCode} disabled />}
        </Field>
      </div>
      <p className="mt-3 text-xs text-ink-3">
        کلید خصوصی و گواهی امضا روی سرور نگه داشته می‌شوند و هرگز در پایگاه داده ذخیره نمی‌شوند. شناسه ۱۳ رقمی
        هر کالا را در صفحه کالا و کد واحد اندازه‌گیری را در «برندها و واحدها» وارد کنید. وضعیت ارسال‌ها در منوی
        حسابداری ← سامانه مؤدیان است.
      </p>
    </FormSection>
  );
}

/** Where registers and other PCs on the store network reach this server. */
function ServerAddresses() {
  const urls = useApi<{ urls: string[] }>('/system/addresses').data?.urls ?? [];
  if (urls.length === 0) return null;
  return (
    <FormSection title="نشانی این سرور در شبکه فروشگاه">
      <p className="mb-2 text-sm text-ink-2">
        این نشانی را در مرورگر یا برنامه دسکتاپ صندوق‌ها و رایانه‌های دیگر وارد کنید:
      </p>
      <ul className="flex flex-wrap gap-2">
        {urls.map((u) => (
          <li
            key={u}
            dir="ltr"
            className="num rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm"
          >
            {u}
          </li>
        ))}
      </ul>
    </FormSection>
  );
}

type DesktopInfo = { config: { mode?: string | null; backupCopyDir?: string | null } };

/**
 * In the desktop app on the store server: a second folder for the daily backups (another drive or a
 * flash disk, so a failed disk or a reinstalled Windows does not take them too) and restoring one.
 */
function DesktopBackups() {
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const { toast } = useFeedback();
  useEffect(() => {
    if (isDesktop())
      desktop<DesktopInfo>('desktop_info')
        .then(setInfo)
        .catch(() => setInfo(null));
  }, []);
  if (info?.config.mode !== 'server') return null;
  const dir = info.config.backupCopyDir ?? null;
  const run = (cmd: string, args?: Record<string, unknown>) =>
    desktop(cmd, args).catch((e: unknown) => toast(String(e), 'error'));
  return (
    <FormSection title="پشتیبان روی این رایانه">
      <p className="mb-3 text-sm text-ink-2">
        هر روز خودکار از داده‌ها پشتیبان گرفته می‌شود. یک پوشه دوم روی درایو دیگر یا فلش انتخاب کنید تا هر روز
        یک نسخه هم آنجا ذخیره شود؛ اگر دیسک یا ویندوز این رایانه خراب شود، داده‌ها با «بازگردانی از پشتیبان»
        روی رایانه جدید برمی‌گردند.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span
          dir={dir ? 'ltr' : undefined}
          className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm text-ink-2"
        >
          {dir ?? 'پوشه دوم انتخاب نشده است'}
        </span>
        <Button
          variant="secondary"
          icon={<FolderInput className="size-4" />}
          onClick={() => run('choose_backup_copy_dir')}
        >
          {dir ? 'تغییر پوشه دوم' : 'انتخاب پوشه دوم'}
        </Button>
        {dir && (
          <Button variant="ghost" onClick={() => run('choose_backup_copy_dir', { clear: true })}>
            حذف پوشه دوم
          </Button>
        )}
        <Button
          variant="secondary"
          icon={<RotateCcw className="size-4" />}
          onClick={() => run('restore_backup')}
        >
          بازگردانی از پشتیبان
        </Button>
      </div>
      <p className="mt-2 text-xs text-ink-3">
        تغییر پوشه و بازگردانی، سرور را دوباره راه‌اندازی می‌کند و صندوق‌ها چند ثانیه منتظر می‌مانند.
      </p>
    </FormSection>
  );
}

/**
 * «پرداخت با QR»: the store's internet payment gateway. The customer scans a code at the register and
 * pays on their phone; the money settles into the chosen bank account.
 */
function GatewaySection({
  value,
  onChange,
  err,
}: {
  value: Settings['gateway'];
  onChange: (patch: Partial<Settings['gateway']>) => void;
  err: (path: string) => string | undefined;
}) {
  const banks = (useApi<BankAccount[]>('/bank-accounts').data ?? []).filter((b) => b.isActive);
  const on = value.provider !== 'none';
  return (
    <FormSection id="settings-gateway" title="پرداخت با QR (درگاه پرداخت اینترنتی)">
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-7 text-ink-2">
          مشتری کدی را که صندوق نشان می‌دهد با دوربین گوشی اسکن می‌کند و مبلغ را در درگاه بانکی (شاپرک)
          می‌پردازد؛ فروش پس از تأیید پرداخت خودش ثبت می‌شود. برای درگاه واقعی، از زرین‌پال مرچنت کد بگیرید.
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="درگاه">
            {(id) => (
              <Select
                id={id}
                value={value.provider}
                onChange={(e) => onChange({ provider: e.target.value as Settings['gateway']['provider'] })}
              >
                {Object.entries(GATEWAY_PROVIDERS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {on && (
            <Field
              label="حساب بانکی درگاه"
              error={err('gateway.bankAccountId')}
              hint="پول پرداخت‌های QR به این حساب واریز می‌شود."
            >
              {(id) => (
                <Select
                  id={id}
                  value={value.bankAccountId ?? ''}
                  onChange={(e) =>
                    onChange({ bankAccountId: e.target.value ? Number(e.target.value) : null })
                  }
                >
                  <option value="">انتخاب کنید…</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.bankName})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {value.provider === 'zarinpal' && (
            <Field label="مرچنت کد" error={err('gateway.merchantId')}>
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  value={value.merchantId}
                  onChange={(e) => onChange({ merchantId: e.target.value })}
                />
              )}
            </Field>
          )}
          {value.provider === 'zarinpal' && (
            <Field
              label="نشانی بازگشت پس از پرداخت"
              className="md:col-span-2"
              error={err('gateway.returnUrl')}
              hint="صفحه‌ای روی دامنه‌ای که در زرین‌پال ثبت کرده‌اید (مثلاً https://shop.ir/pay). خالی: صفحه همین برنامه، که فقط با دامنه ثبت‌شده کار می‌کند."
            >
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  placeholder="https://"
                  value={value.returnUrl}
                  onChange={(e) => onChange({ returnUrl: e.target.value })}
                />
              )}
            </Field>
          )}
        </div>
        {value.provider === 'zarinpal' && (
          <Switch
            label="محیط آزمایشی زرین‌پال (sandbox)"
            hint="پولی جابه‌جا نمی‌شود؛ برای آزمودن پیش از راه‌اندازی."
            checked={value.sandbox}
            onChange={(sandbox) => onChange({ sandbox })}
          />
        )}
        {value.provider === 'simulator' && (
          <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn-soft-ink">
            شبیه‌ساز برای آموزش است: صفحه پرداخت روی همین سرور باز می‌شود و پولی جابه‌جا نمی‌شود. گوشی باید به
            شبکه فروشگاه وصل باشد.
          </p>
        )}
      </div>
    </FormSection>
  );
}
