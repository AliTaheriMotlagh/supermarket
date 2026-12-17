// Recurring expenses (هزینه‌های تکراری): rent, bills and salaries on a schedule. Each one, when its day
// comes, is paid with one click (this period's amount when a bill varies) or skipped; the due day then
// moves on by its period, on the same day of the Jalali month.

import { Plus, Repeat, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { type BankAccount, type CashBox, EVERY_MONTHS, type RecurringExpense } from '#contracts/treasury.ts';
import { monthKey, monthLabel, todayIso } from '#iran/jalali.ts';
import {
  Alert,
  Amount,
  Badge,
  Button,
  Card,
  type Column,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  fa,
  JDate,
  MoneyInput,
  PageHeader,
  Segmented,
  Select,
  Switch,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { ExportButton } from '../components/export.tsx';
import { AccountPicker, FundSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

const PERIODS = Object.entries(EVERY_MONTHS).map(([months, label]) => ({ months: Number(months), label }));
const periodLabel = (months: number) =>
  EVERY_MONTHS[months as keyof typeof EVERY_MONTHS] ?? `هر ${fa(months)} ماه`;

export function RecurringExpensesPage() {
  const { can } = useSession();
  const list = useApi<RecurringExpense[]>('/recurring-expenses');
  const [editing, setEditing] = useState<RecurringExpense | 'new' | null>(null);
  const [paying, setPaying] = useState<RecurringExpense | null>(null);
  const write = can('treasury.write');
  const due = list.data?.filter((r) => r.due) ?? [];
  const columns: Column<RecurringExpense>[] = [
    {
      key: 'n',
      header: 'هزینه',
      cell: (r) => (
        <div className={r.isActive ? undefined : 'text-ink-3'}>
          <div className="font-medium">{r.name}</div>
          <div className="text-xs text-ink-3">{r.accountName}</div>
        </div>
      ),
    },
    { key: 'a', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={r.amount} /> },
    { key: 'f', header: 'پرداخت از', cell: (r) => r.fundName },
    { key: 'p', header: 'دوره', cell: (r) => periodLabel(r.everyMonths) },
    {
      key: 'd',
      header: 'سررسید بعدی',
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <JDate iso={r.nextDate} />
          {!r.isActive ? (
            <Badge>غیرفعال</Badge>
          ) : r.due ? (
            <Badge tone="warn" dot>
              سررسیده
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      key: 'l',
      header: 'آخرین پرداخت',
      cell: (r) =>
        r.lastDocId ? (
          <Link className="num text-primary" to={`/treasury/${r.lastDocId}`}>
            پرداخت {fa(r.lastDocNumber ?? 0)}
          </Link>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    ...(write
      ? [
          {
            key: 'x',
            header: '',
            align: 'end' as const,
            cell: (r: RecurringExpense) => (
              <span className="flex justify-end gap-1">
                {r.isActive && (
                  <Button size="sm" variant={r.due ? 'primary' : 'ghost'} onClick={() => setPaying(r)}>
                    پرداخت
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                  ویرایش
                </Button>
              </span>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <PageHeader
        title="هزینه‌های تکراری"
        subtitle="اجاره، قبض‌ها، حقوق و هر پرداختی که هر ماه یا هر چند ماه تکرار می‌شود"
        actions={
          <>
            <ExportButton<RecurringExpense>
              name="هزینه‌های تکراری"
              rows={list.data ?? []}
              columns={[
                { key: 'name', header: 'هزینه', value: (r) => r.name },
                { key: 'account', header: 'حساب', value: (r) => r.accountName },
                { key: 'amount', header: 'مبلغ', kind: 'money', value: (r) => r.amount },
                { key: 'fund', header: 'پرداخت از', value: (r) => r.fundName },
                { key: 'period', header: 'دوره', value: (r) => periodLabel(r.everyMonths) },
                { key: 'next', header: 'سررسید بعدی', kind: 'date', value: (r) => r.nextDate },
                { key: 'active', header: 'فعال', value: (r) => (r.isActive ? 'بله' : 'خیر') },
                { key: 'note', header: 'توضیحات', optional: true, value: (r) => r.note },
              ]}
            />
            {write && (
              <Button icon={<Plus className="size-4.5" />} onClick={() => setEditing('new')}>
                هزینه تکراری جدید
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {due.length > 0 && (
          <Alert tone="warn" title={`${fa(due.length)} هزینه سررسیده است`}>
            «پرداخت» را بزنید تا پرداخت ثبت و سررسید به دوره بعد برود.
          </Alert>
        )}
        <Card padded={false}>
          {list.data && list.data.length === 0 ? (
            <EmptyState
              icon={<Repeat className="size-6" />}
              title="هنوز هزینه تکراری تعریف نشده"
              action={
                write && (
                  <Button icon={<Plus className="size-4.5" />} onClick={() => setEditing('new')}>
                    هزینه تکراری جدید
                  </Button>
                )
              }
            >
              اجاره، قبض‌ها یا حقوق را یک بار تعریف کنید؛ هر دوره با یک کلیک پرداخت می‌شوند.
            </EmptyState>
          ) : (
            <DataTable
              columns={columns}
              rows={list.data}
              rowKey={(r) => r.id}
              loading={list.isFetching}
              rowClassName={(r) => (r.due ? 'bg-warn-soft/40' : undefined)}
            />
          )}
        </Card>
      </div>
      {editing && (
        <RecurringDialog expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {paying && <PayDialog expense={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

function RecurringDialog({ expense, onClose }: { expense: RecurringExpense | null; onClose: () => void }) {
  const { confirm } = useFeedback();
  const [name, setName] = useState(expense?.name ?? '');
  const [accountId, setAccountId] = useState<number | null>(expense?.accountId ?? null);
  const [amount, setAmount] = useState<number | null>(expense?.amount ?? null);
  const [method, setMethod] = useState<'cash' | 'bank'>(expense?.method ?? 'bank');
  const [cashBoxId, setCashBoxId] = useState<number | null>(expense?.cashBoxId ?? null);
  const [bankAccountId, setBankAccountId] = useState<number | null>(expense?.bankAccountId ?? null);
  const [everyMonths, setEveryMonths] = useState(expense?.everyMonths ?? 1);
  const [nextDate, setNextDate] = useState<string | null>(expense?.nextDate ?? todayIso());
  const [isActive, setIsActive] = useState(expense?.isActive ?? true);
  const [note, setNote] = useState(expense?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A new expense starts with the first bank account and cash box, the usual case in one click less.
  const banks = useApi<BankAccount[]>('/bank-accounts').data;
  const boxes = useApi<CashBox[]>('/cash-boxes').data;
  useEffect(() => {
    if (bankAccountId === null) setBankAccountId(banks?.find((b) => b.isActive)?.id ?? null);
  }, [banks, bankAccountId]);
  useEffect(() => {
    if (cashBoxId === null) setCashBoxId(boxes?.find((b) => b.isActive)?.id ?? null);
  }, [boxes, cashBoxId]);
  const input = {
    name,
    accountId,
    amount,
    method,
    cashBoxId: method === 'cash' ? cashBoxId : null,
    bankAccountId: method === 'bank' ? bankAccountId : null,
    everyMonths,
    nextDate,
    isActive,
    note: note || null,
  };
  const save = useAction(
    () =>
      expense ? api.put(`/recurring-expenses/${expense.id}`, input) : api.post('/recurring-expenses', input),
    { success: 'هزینه تکراری ذخیره شد', onSuccess: onClose, onError: (e) => setErrors(e.fields) },
  );
  const remove = useAction(() => api.del(`/recurring-expenses/${expense!.id}`), {
    success: 'هزینه تکراری حذف شد',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onClose={onClose}
      busy={save.isPending}
      title={expense ? `ویرایش «${expense.name}»` : 'هزینه تکراری جدید'}
      footer={
        <>
          {expense && (
            <Button
              variant="ghost"
              className="me-auto text-bad-ink"
              icon={<Trash2 className="size-4" />}
              loading={remove.isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: 'حذف هزینه تکراری',
                    message: 'فقط تعریف این هزینه حذف می‌شود؛ پرداخت‌های ثبت‌شده می‌مانند.',
                    confirmLabel: 'حذف',
                    danger: true,
                  })
                )
                  remove.mutate(undefined);
              }}
            >
              حذف
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
            ذخیره
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="عنوان" required error={errors.name} hint="مثلاً «اجاره مغازه» یا «قبض برق»">
          {(id) => (
            <TextInput
              id={id}
              value={name}
              invalid={!!errors.name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="حساب هزینه" required error={errors.accountId}>
          {(id) => (
            <AccountPicker
              id={id}
              value={accountId}
              invalid={!!errors.accountId}
              onPick={(a) => setAccountId(a?.id ?? null)}
            />
          )}
        </Field>
        <Field label="مبلغ هر دوره" required error={errors.amount}>
          {(id) => <MoneyInput id={id} value={amount} invalid={!!errors.amount} onChange={setAmount} />}
        </Field>
        <Field label="دوره تکرار">
          {(id) => (
            <Select id={id} value={everyMonths} onChange={(e) => setEveryMonths(Number(e.target.value))}>
              {PERIODS.map((p) => (
                <option key={p.months} value={p.months}>
                  {p.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="پرداخت از">
          {() => (
            <Segmented
              label="پرداخت از"
              fill
              value={method}
              onChange={setMethod}
              options={[
                { value: 'bank', label: 'حساب بانکی' },
                { value: 'cash', label: 'صندوق' },
              ]}
            />
          )}
        </Field>
        <Field label={method === 'cash' ? 'صندوق' : 'حساب بانکی'} required error={errors.fund}>
          {(id) =>
            method === 'cash' ? (
              <FundSelect id={id} kind="cash" value={cashBoxId} onChange={setCashBoxId} />
            ) : (
              <FundSelect id={id} kind="bank" value={bankAccountId} onChange={setBankAccountId} />
            )
          }
        </Field>
        <Field
          label="سررسید بعدی"
          required
          error={errors.nextDate}
          hint="روزی از ماه که هر دوره سررسید می‌شود"
        >
          {(id) => <DateInput id={id} value={nextDate} onChange={setNextDate} invalid={!!errors.nextDate} />}
        </Field>
        <Field label="توضیحات">
          {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
      {expense && (
        <Switch
          className="mt-4"
          label="فعال"
          hint="هزینه غیرفعال سررسید نمی‌شود و در کارهای داشبورد نمی‌آید"
          checked={isActive}
          onChange={setIsActive}
        />
      )}
    </Dialog>
  );
}

function PayDialog({ expense, onClose }: { expense: RecurringExpense; onClose: () => void }) {
  const { confirm, toast } = useFeedback();
  const [date, setDate] = useState<string | null>(todayIso());
  const [amount, setAmount] = useState<number | null>(expense.amount);
  const period = monthLabel(monthKey(expense.nextDate));
  const pay = useAction(
    () =>
      api.post<{ docId: number; number: number; nextDate: string }>(
        `/recurring-expenses/${expense.id}/record`,
        { date: date ?? undefined, amount: amount ?? undefined },
      ),
    { success: (r) => `پرداخت ${fa(r.number)} ثبت شد`, onSuccess: onClose },
  );
  const skip = useAction(() => api.post<{ nextDate: string }>(`/recurring-expenses/${expense.id}/skip`), {
    onSuccess: (r) => {
      toast(`دوره ${period} رد شد؛ سررسید بعدی ${monthLabel(monthKey(r.nextDate))}`);
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      busy={pay.isPending}
      title={`پرداخت ${expense.name}`}
      description={`دوره ${period} · از ${expense.fundName} به حساب ${expense.accountName}`}
      footer={
        <>
          <Button
            variant="ghost"
            className="me-auto"
            loading={skip.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: 'رد کردن این دوره',
                  message: `برای دوره ${period} پرداختی ثبت نمی‌شود و سررسید به دوره بعد می‌رود.`,
                  confirmLabel: 'رد کردن دوره',
                })
              )
                skip.mutate(undefined);
            }}
          >
            رد کردن این دوره
          </Button>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={pay.isPending} disabled={!amount} onClick={() => pay.mutate(undefined)}>
            ثبت پرداخت
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="تاریخ پرداخت">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
        <Field label="مبلغ این دوره" required hint="برای قبضی که هر بار فرق دارد، مبلغ همین دوره">
          {(id) => <MoneyInput id={id} value={amount} onChange={setAmount} />}
        </Field>
      </div>
    </Dialog>
  );
}
