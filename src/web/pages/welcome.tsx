// The first start of a new store, one step at a time: its name, who works in it, the parts of the
// program it needs, the money it starts with, how the register sells, where its products and people
// come from, and a check of its devices. Each step saves as it goes and the step is in the address,
// so leaving for an import and coming back resumes it; «بعداً» leaves the rest to the dashboard's
// «شروع کار» list.

import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileSpreadsheet,
  MonitorCheck,
  Plus,
  ShoppingBasket,
  Trash2,
  Users,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Role, User } from '#contracts/auth.ts';
import {
  DEFAULT_SETTINGS,
  FEATURES,
  type Feature,
  type Settings,
  type SetupProgress,
} from '#contracts/settings.ts';
import type { BankAccount, CashBox } from '#contracts/treasury.ts';
import { BANK_NAMES, bankOfIban, isValidIban } from '#iran/validators.ts';
import {
  Amount,
  Button,
  ChoiceCards,
  Field,
  fa,
  IconButton,
  MoneyInput,
  PageSkeleton,
  PercentInput,
  Segmented,
  Select,
  Stepper,
  Switch,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { api, RequestError } from '../lib/api.ts';
import { useApi } from '../lib/hooks.ts';
import { TOUR_SEEN, WELCOME_LATER } from './welcome-state.ts';

const STEPS = ['فروشگاه', 'کارکنان', 'امکانات', 'پول', 'صندوق', 'کالاها', 'دستگاه‌ها'];

export function WelcomePage() {
  const settings = useApi<Settings>('/settings');
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const step = Math.min(Math.max(Number(params.get('step')) || 0, 0), STEPS.length);
  const go = (n: number) => {
    setParams({ step: String(n) });
    window.scrollTo({ top: 0 });
  };
  const later = () => {
    localStorage.setItem(WELCOME_LATER, '1');
    nav('/dashboard');
  };
  const s = settings.data;
  if (!s) return <PageSkeleton />;
  const save = async (patch: Partial<Settings>) => {
    await api.put<Settings>('/settings', { ...s, ...patch });
    await settings.refetch();
  };
  const props = { settings: s, save, next: () => go(step + 1), back: () => go(step - 1) };
  return (
    <div className="min-h-dvh bg-page">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-ink">
              <ShoppingBasket className="size-5" aria-hidden />
            </span>
            <span className="font-semibold">راه‌اندازی فروشگاه</span>
          </div>
          {step < STEPS.length && (
            <Button variant="ghost" onClick={later}>
              بعداً
            </Button>
          )}
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 sm:py-8">
        <h1 className="sr-only">راه‌اندازی فروشگاه</h1>
        {step < STEPS.length && <Stepper steps={STEPS} current={step} />}
        {step === 0 && <StoreStep {...props} />}
        {step === 1 && <StaffStep {...props} />}
        {step === 2 && <FeaturesStep {...props} />}
        {step === 3 && <MoneyStep {...props} />}
        {step === 4 && <RegisterStep {...props} />}
        {step === 5 && <DataStep {...props} />}
        {step === 6 && <DevicesStep {...props} />}
        {step === STEPS.length && <Ready />}
      </main>
    </div>
  );
}

type StepProps = {
  settings: Settings;
  save: (patch: Partial<Settings>) => Promise<void>;
  next: () => void;
  back: () => void;
};

/** One step: its question, its fields, and the way on (which saves first) and back. */
function Step({
  title,
  description,
  children,
  onNext,
  back,
  nextLabel = 'ادامه',
  busy,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
  onNext: () => void;
  back?: () => void;
  nextLabel?: string;
  busy?: boolean;
}) {
  return (
    <section className="animate-rise-in rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:px-6">
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm leading-6 text-ink-2">{description}</p>
      </div>
      <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">{children}</div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
        {back ? (
          <Button variant="ghost" icon={<ArrowRight className="size-4" />} onClick={back}>
            قبلی
          </Button>
        ) : (
          <span />
        )}
        <Button loading={busy} onClick={onNext}>
          {nextLabel}
          <ArrowLeft className="size-4" aria-hidden />
        </Button>
      </div>
    </section>
  );
}

/** Runs a step's saving, keeps the button busy meanwhile, and says what went wrong in Persian. */
function useSaving() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>, then: () => void) => {
    setBusy(true);
    try {
      await work();
      then();
    } catch (e) {
      toast(e instanceof RequestError ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function StoreStep({ settings, save, next }: StepProps) {
  const [store, setStore] = useState(settings.store);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useSaving();
  const field = (key: 'phone' | 'address' | 'economicCode', label: string, hint?: string, ltr = false) => (
    <Field label={label} hint={hint}>
      {(id) => (
        <TextInput
          id={id}
          dir={ltr ? 'ltr' : undefined}
          value={store[key]}
          onChange={(e) => setStore({ ...store, [key]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <Step
      title="به برنامه فروشگاه خوش آمدید"
      description="چند پرسش کوتاه تا فروشگاه آماده فروش شود. هر مرحله همان‌جا ذخیره می‌شود و هر وقت خواستید از تنظیمات عوضش می‌کنید."
      busy={busy}
      onNext={() => {
        if (!store.name.trim() || store.name.trim() === DEFAULT_SETTINGS.store.name) {
          setError('نام فروشگاه را بنویسید؛ روی رسید و فاکتور چاپ می‌شود');
          return;
        }
        run(() => save({ store }), next);
      }}
    >
      <Field label="نام فروشگاه" required error={error ?? undefined} hint="روی رسید و فاکتور چاپ می‌شود">
        {(id) => (
          <TextInput
            id={id}
            autoFocus
            value={store.name === DEFAULT_SETTINGS.store.name ? '' : store.name}
            placeholder="مثلاً سوپرمارکت آفتاب"
            invalid={!!error}
            onChange={(e) => {
              setError(null);
              setStore({ ...store, name: e.target.value });
            }}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('phone', 'تلفن', undefined, true)}
        {field(
          'economicCode',
          'کد اقتصادی',
          'برای فاکتور رسمی و سامانه مؤدیان؛ اگر ندارید خالی بگذارید',
          true,
        )}
      </div>
      {field('address', 'نشانی')}
    </Step>
  );
}

type StaffRow = { key: number; fullName: string; username: string; roleId: number | null; password: string };
let rowKey = 0;
const STAFF_ROLES = ['cashier', 'manager', 'accountant', 'warehouse', 'purchaser', 'visitor'];

function StaffStep({ settings, save, next, back }: StepProps) {
  const [team, setTeam] = useState<'solo' | 'team'>(settings.features.staff ? 'team' : 'solo');
  const roles = (useApi<Role[]>('/roles').data ?? []).filter((r) => STAFF_ROLES.includes(r.code));
  const users = useApi<User[]>('/users').data ?? [];
  const [rows, setRows] = useState<StaffRow[]>([]);
  const { busy, run } = useSaving();
  const cashier = roles.find((r) => r.code === 'cashier')?.id ?? null;
  const add = () =>
    setRows((r) => [...r, { key: ++rowKey, fullName: '', username: '', roleId: cashier, password: '' }]);
  const patch = (key: number, p: Partial<StaffRow>) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const filled = rows.filter((r) => r.fullName.trim() || r.username.trim());
  return (
    <Step
      title="چه کسانی با برنامه کار می‌کنند؟"
      description="اگر کس دیگری هم فروش یا انبار یا حساب‌ها را انجام می‌دهد، برای هر نفر کاربری بسازید تا فقط به کار خودش دسترسی داشته باشد."
      back={back}
      busy={busy}
      onNext={() =>
        run(async () => {
          for (const r of team === 'team' ? filled : []) {
            try {
              await api.post('/users', {
                fullName: r.fullName,
                username: r.username,
                roleId: r.roleId,
                password: r.password,
              });
            } catch (e) {
              throw new Error(`${r.fullName || r.username}: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
          setRows([]);
          await save({ features: { ...settings.features, staff: team === 'team' } });
        }, next)
      }
    >
      <ChoiceCards
        label="چند نفر با برنامه کار می‌کنند"
        value={team}
        onChange={setTeam}
        options={[
          {
            value: 'solo',
            label: 'فقط خودم',
            description: 'یک نفر فروش و خرید و حساب‌ها را انجام می‌دهد؛ منوی کاربران و رویدادنگاری کنار می‌رود.',
          },
          {
            value: 'team',
            label: 'چند نفر',
            description: 'صندوقدار، انباردار یا حسابدار هم دارید؛ هر کدام با نام کاربری خودش وارد می‌شود.',
          },
        ]}
      />
      {team === 'team' && (
        <div className="flex flex-col gap-3">
          {users.length > 1 && (
            <p className="text-sm text-ink-2">کاربران فعلی: {users.map((u) => u.fullName).join('، ')}</p>
          )}
          {rows.map((r) => (
            <div key={r.key} className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
              <Field label="نام و نام خانوادگی">
                {(id) => (
                  <TextInput
                    id={id}
                    value={r.fullName}
                    onChange={(e) => patch(r.key, { fullName: e.target.value })}
                  />
                )}
              </Field>
              <Field label="نقش">
                {(id) => (
                  <Select
                    id={id}
                    value={r.roleId ?? ''}
                    onChange={(e) => patch(r.key, { roleId: Number(e.target.value) || null })}
                  >
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="نام کاربری" hint="حروف انگلیسی و عدد">
                {(id) => (
                  <TextInput
                    id={id}
                    dir="ltr"
                    autoComplete="off"
                    value={r.username}
                    onChange={(e) => patch(r.key, { username: e.target.value })}
                  />
                )}
              </Field>
              <div className="flex items-end gap-2">
                <Field label="رمز عبور" hint="دست‌کم ۶ نویسه" className="flex-1">
                  {(id) => (
                    <TextInput
                      id={id}
                      dir="ltr"
                      type="password"
                      autoComplete="new-password"
                      value={r.password}
                      onChange={(e) => patch(r.key, { password: e.target.value })}
                    />
                  )}
                </Field>
                <IconButton
                  label={`حذف ${r.fullName || 'این ردیف'}`}
                  onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </div>
          ))}
          <div>
            <Button variant="soft" icon={<Plus className="size-4" />} onClick={add}>
              {rows.length ? 'یک نفر دیگر' : 'افزودن همکار'}
            </Button>
          </div>
          <p className="text-xs text-ink-3">بعداً هم از «کاربران و نقش‌ها» همکار تازه اضافه می‌کنید.</p>
        </div>
      )}
    </Step>
  );
}

function FeaturesStep({ settings, save, next, back }: StepProps) {
  const [features, setFeatures] = useState(settings.features);
  const { busy, run } = useSaving();
  const shown = (Object.keys(FEATURES) as Feature[]).filter((f) => f !== 'staff');
  return (
    <Step
      title="به کدام بخش‌ها نیاز دارید؟"
      description="بخشی را که به کارتان نمی‌آید خاموش کنید تا منوها و فرم‌ها ساده بمانند. هر وقت لازم شد از تنظیمات روشنش می‌کنید."
      back={back}
      busy={busy}
      onNext={() => run(() => save({ features }), next)}
    >
      <div className="flex flex-col divide-y divide-line">
        {shown.map((f) => (
          <Switch
            key={f}
            className="py-3 first:pt-0 last:pb-0"
            label={FEATURES[f].label}
            hint={FEATURES[f].hint}
            checked={features[f]}
            onChange={(c) => setFeatures({ ...features, [f]: c })}
          />
        ))}
      </div>
    </Step>
  );
}

type BankRow = { key: number; name: string; bankName: string; iban: string; amount: number | null };

function MoneyStep({ next, back }: StepProps) {
  const boxes = useApi<CashBox[]>('/cash-boxes');
  const banks = useApi<BankAccount[]>('/bank-accounts');
  const [cash, setCash] = useState<Record<number, number | null>>({});
  const [bankAmounts, setBankAmounts] = useState<Record<number, number | null>>({});
  const [rows, setRows] = useState<BankRow[]>(() => [
    { key: ++rowKey, name: 'حساب جاری', bankName: '', iban: '', amount: null },
  ]);
  const { busy, run } = useSaving();
  const { toast } = useFeedback();
  const patch = (key: number, p: Partial<BankRow>) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));
  // A fund that already has money moving through it has its opening said; only empty ones ask.
  const freshBoxes = (boxes.data ?? []).filter((b) => b.isActive && b.balance === 0);
  const freshBanks = (banks.data ?? []).filter((b) => b.isActive && b.balance === 0);
  const used = (banks.data ?? []).filter((b) => b.balance !== 0);
  return (
    <Step
      title="پول فروشگاه الان کجاست؟"
      description="نقدی که در صندوق دارید و موجودی حساب‌های بانکی فروشگاه را بنویسید؛ به‌عنوان سرمایه اول کار در حساب‌ها ثبت می‌شود."
      back={back}
      busy={busy}
      onNext={() =>
        run(async () => {
          const funds: { kind: 'cash' | 'bank'; id: number; amount: number }[] = [];
          for (const b of freshBoxes)
            if (cash[b.id]) funds.push({ kind: 'cash', id: b.id, amount: cash[b.id]! });
          for (const b of freshBanks)
            if (bankAmounts[b.id]) funds.push({ kind: 'bank', id: b.id, amount: bankAmounts[b.id]! });
          for (const r of rows.filter((x) => x.bankName.trim())) {
            const made = await api.post<{ id: number }>('/bank-accounts', {
              name: r.name.trim() || r.bankName,
              bankName: r.bankName,
              iban: r.iban.trim() || null,
            });
            if (r.amount) funds.push({ kind: 'bank', id: made.id, amount: r.amount });
          }
          setRows([]);
          if (funds.length) {
            await api.post('/opening-balances', { funds });
            toast('موجودی اول دوره ثبت شد');
          }
          await Promise.all([boxes.refetch(), banks.refetch()]);
        }, next)
      }
    >
      {freshBoxes.map((b) => (
        <Field key={b.id} label={`نقد در ${b.name}`} hint="پولی که همین حالا در صندوق یا گاوصندوق دارید">
          {(id) => (
            <MoneyInput
              id={id}
              value={cash[b.id] ?? null}
              onChange={(v) => setCash({ ...cash, [b.id]: v })}
            />
          )}
        </Field>
      ))}
      {freshBanks.map((b) => (
        <Field key={b.id} label={`موجودی ${b.name} (${b.bankName})`}>
          {(id) => (
            <MoneyInput
              id={id}
              value={bankAmounts[b.id] ?? null}
              onChange={(v) => setBankAmounts({ ...bankAmounts, [b.id]: v })}
            />
          )}
        </Field>
      ))}
      {used.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-ink-2">
          {used.map((b) => (
            <li key={b.id}>
              {b.name}: <Amount rial={b.balance} label /> (ثبت شده)
            </li>
          ))}
        </ul>
      )}
      {rows.map((r) => {
        const ibanBad = r.iban.trim() !== '' && !isValidIban(r.iban);
        return (
          <div key={r.key} className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
            <Field label="بانک">
              {(id) => (
                <Select
                  id={id}
                  value={r.bankName}
                  onChange={(e) => patch(r.key, { bankName: e.target.value })}
                >
                  <option value="">انتخاب بانک…</option>
                  {BANK_NAMES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="عنوان حساب">
              {(id) => (
                <TextInput id={id} value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} />
              )}
            </Field>
            <Field label="شماره شبا" hint="اختیاری" error={ibanBad ? 'شماره شبا درست نیست' : undefined}>
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  placeholder="IR"
                  value={r.iban}
                  invalid={ibanBad}
                  onChange={(e) => {
                    const iban = e.target.value;
                    const bank = isValidIban(iban) ? bankOfIban(iban) : null;
                    patch(r.key, { iban, ...(bank && !r.bankName ? { bankName: bank } : {}) });
                  }}
                />
              )}
            </Field>
            <Field label="موجودی الان">
              {(id) => <MoneyInput id={id} value={r.amount} onChange={(v) => patch(r.key, { amount: v })} />}
            </Field>
          </div>
        );
      })}
      <div>
        <Button
          variant="soft"
          icon={<Plus className="size-4" />}
          onClick={() =>
            setRows((r) => [...r, { key: ++rowKey, name: 'حساب جاری', bankName: '', iban: '', amount: null }])
          }
        >
          حساب بانکی دیگر
        </Button>
      </div>
    </Step>
  );
}

function RegisterStep({ settings, save, next, back }: StepProps) {
  const [tax, setTax] = useState(settings.tax);
  const [pos, setPos] = useState(settings.pos);
  const { busy, run } = useSaving();
  return (
    <Step
      title="صندوق فروش چطور بفروشد؟"
      description="مالیات، گرد کردن مبلغ رسید و چاپگر رسید. بیشتر فروشگاه‌ها همین پیش‌فرض‌ها را نگه می‌دارند."
      back={back}
      busy={busy}
      onNext={() => run(() => save({ tax, pos }), next)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="نرخ مالیات بر ارزش افزوده (٪)" hint="برای کالایی که نرخ جداگانه ندارد">
          {(id) => (
            <PercentInput id={id} value={tax.vatRateBp} onChange={(bp) => setTax({ vatRateBp: bp ?? 0 })} />
          )}
        </Field>
        <Field label="گرد کردن مبلغ رسید" hint="مبلغ پایه به تومان؛ مثلاً ۱۰۰">
          {(id) => (
            <MoneyInput
              id={id}
              value={pos.roundingStep}
              onChange={(r) => setPos({ ...pos, roundingStep: r ?? 10 })}
            />
          )}
        </Field>
        <Field label="روش گرد کردن">
          {(id) => (
            <Select
              id={id}
              value={pos.roundingMode}
              onChange={(e) =>
                setPos({ ...pos, roundingMode: e.target.value as Settings['pos']['roundingMode'] })
              }
            >
              <option value="none">بدون گرد کردن</option>
              <option value="down">به پایین (به نفع مشتری)</option>
              <option value="nearest">نزدیک‌ترین</option>
              <option value="up">به بالا</option>
            </Select>
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink-2">عرض کاغذ رسید</span>
          <Segmented
            label="عرض کاغذ رسید"
            fill
            value={String(pos.receiptWidthMm)}
            onChange={(w) => setPos({ ...pos, receiptWidthMm: Number(w) as 58 | 80 })}
            options={[
              { value: '80', label: '۸۰ میلی‌متر' },
              { value: '58', label: '۵۸ میلی‌متر' },
            ]}
          />
        </div>
      </div>
      <Switch
        label="چاپ خودکار رسید پس از هر فروش"
        checked={pos.printReceipt}
        onChange={(c) => setPos({ ...pos, printReceipt: c })}
      />
      <Switch
        label="فروش با موجودی منفی مجاز است"
        hint="در سوپرمارکت معمولاً روشن است تا اگر موجودی کالایی درست ثبت نشده، صف صندوق نایستد"
        checked={pos.allowNegativeStock}
        onChange={(c) => setPos({ ...pos, allowNegativeStock: c })}
      />
    </Step>
  );
}

function DataStep({ next, back }: StepProps) {
  const progress = useApi<SetupProgress>('/system/setup').data;
  const here = encodeURIComponent('/welcome?step=5');
  return (
    <Step
      title="کالاها و مشتریان را بیاورید"
      description="فهرست کالاها و مشتریان و تأمین‌کنندگان را از فایل اکسل برنامه قبلی وارد کنید، یا یکی‌یکی تعریف کنید. هر وقت خواستید از همین‌جا ادامه می‌دهید."
      back={back}
      onNext={next}
    >
      <DataCard
        icon={<FileSpreadsheet className="size-5" aria-hidden />}
        title="کالاها"
        done={progress?.products}
        text="نام، بارکد، قیمت و موجودی اول دوره هر کالا، از یک فایل اکسل یا CSV."
        actions={
          <>
            <Link className={LINK_PRIMARY} to={`/products/import?next=${here}`}>
              ورود از اکسل
            </Link>
            <Link className={LINK_SOFT} to="/products/new">
              کالای جدید
            </Link>
          </>
        }
      />
      <DataCard
        icon={<Users className="size-5" aria-hidden />}
        title="مشتریان و تأمین‌کنندگان"
        done={progress?.parties}
        text="با مانده حساب هر نفر، تا بدهی و طلب‌ها از روز اول درست باشد."
        actions={
          <>
            <Link className={LINK_PRIMARY} to={`/parties/import?next=${here}`}>
              ورود از اکسل
            </Link>
            <Link className={LINK_SOFT} to="/parties/new">
              شخص جدید
            </Link>
          </>
        }
      />
    </Step>
  );
}

const LINK_PRIMARY =
  'inline-flex min-h-10 items-center rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-ink hover:bg-primary-hover';
const LINK_SOFT =
  'inline-flex min-h-10 items-center rounded-lg bg-primary-soft px-3.5 text-sm font-medium text-primary-soft-ink hover:bg-primary-soft/70';

function DataCard({
  icon,
  title,
  text,
  done,
  actions,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  done?: boolean;
  actions: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line p-4 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-ink">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-semibold">
          {title}
          {done && (
            <span className="inline-flex items-center gap-1 rounded-full bg-good-soft px-2 py-0.5 text-xs text-good-ink">
              <Check className="size-3.5" aria-hidden /> دارد
            </span>
          )}
        </p>
        <p className="text-sm text-ink-2">{text}</p>
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

function DevicesStep({ next, back }: StepProps) {
  return (
    <Step
      title="دستگاه‌ها را امتحان کنید"
      description="چاپگر رسید، بارکدخوان، کارتخوان و نمایشگر مشتری را یک بار امتحان کنید تا روز اول فروش غافلگیر نشوید."
      back={back}
      onNext={next}
      nextLabel="تمام"
    >
      <div className="flex flex-col gap-3 rounded-xl border border-line p-4 sm:flex-row sm:items-center">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-ink">
          <MonitorCheck className="size-5" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-sm text-ink-2">
          صفحه «آزمایش دستگاه‌ها» برای هر دستگاه یک دکمه دارد: یک رسید آزمایشی چاپ می‌کند، بارکدی را که اسکن
          می‌کنید نشان می‌دهد و اتصال کارتخوان را می‌سنجد.
        </p>
        <Link className={LINK_PRIMARY} to="/devices">
          آزمایش دستگاه‌ها
        </Link>
      </div>
    </Step>
  );
}

function Ready() {
  const progress = useApi<SetupProgress>('/system/setup').data;
  // The wizard was the introduction: the program's short tour does not follow it.
  useEffect(() => localStorage.setItem(TOUR_SEEN, '1'), []);
  const left = progress ? Object.values(progress).filter((v) => !v).length : 0;
  return (
    <section className="animate-rise-in flex flex-col items-center gap-4 rounded-2xl border border-line bg-surface px-6 py-10 text-center shadow-card">
      <span className="grid size-14 place-items-center rounded-full bg-good-soft text-good-ink">
        <Check className="size-7" strokeWidth={3} aria-hidden />
      </span>
      <h2 className="text-xl font-bold">فروشگاه آماده است</h2>
      <p className="max-w-md text-sm leading-6 text-ink-2">
        {left > 0
          ? `${fa(left)} کار دیگر در فهرست «شروع کار» داشبورد مانده است؛ هر کدام پس از انجام شدن خودکار تیک می‌خورد.`
          : 'همه مرحله‌های شروع کار انجام شده است.'}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link className={LINK_PRIMARY} to="/pos">
          باز کردن صندوق فروش
        </Link>
        <Link className={LINK_SOFT} to="/dashboard">
          رفتن به داشبورد
        </Link>
      </div>
    </section>
  );
}
