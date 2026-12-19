// باشگاه مشتریان: who the members are and how they buy (/club), one member's points (/club/:id), the
// rules (/club/settings) and texts to a group of members (/club/campaigns). Members join at the
// register in seconds; here the store looks after them.

import {
  Coins,
  Gift,
  Medal,
  MessageSquareText,
  Plus,
  Send,
  Settings2,
  Star,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  type Campaign,
  CLUB_SEGMENTS,
  type ClubCard,
  type ClubMember,
  type ClubMemberDetail,
  type ClubRules,
  type ClubSegment,
  type ClubSummary,
  NAME_TOKEN,
  OPT_OUT,
  POINT_KINDS,
  type PointsEntry,
  SMS_PROVIDERS,
  type SmsPanel,
  smsParts,
} from '#contracts/loyalty.ts';
import { JALALI_MONTHS } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Alert,
  Amount,
  Badge,
  BarList,
  Button,
  ChartCard,
  type Column,
  CountInput,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  fa,
  IconButton,
  JDate,
  JDateTime,
  MoneyInput,
  PageHeader,
  Pagination,
  SearchBox,
  Select,
  Skeleton,
  StatTile,
  Switch,
  Tabs,
  TextArea,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { ExportButton } from '../components/export.tsx';
import { BackLink, FormSection, SectionedForm } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

const SEGMENTS = Object.keys(CLUB_SEGMENTS) as ClubSegment[];
/** Short names for the segment tabs; the long ones explain them. */
const SEGMENT_TAB: Record<ClubSegment, string> = {
  all: 'همه',
  new: 'تازه‌واردها',
  loyal: 'وفادارها',
  slipping: 'در خطر رفتن',
  asleep: 'خواب',
  birthday: 'تولد این ماه',
  top: 'بالاترین سطح',
};

/** «MM-DD» as a Jalali month and day, or none. */
function BirthdayInput({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [m, d] = value ? value.split('-') : ['', ''];
  const set = (month: string, day: string) => onChange(month && day ? `${month}-${day}` : null);
  return (
    <div className="grid grid-cols-2 gap-2">
      <Select aria-label="ماه تولد" value={m ?? ''} onChange={(e) => set(e.target.value, d || '01')}>
        <option value="">ماه</option>
        {JALALI_MONTHS.map((name, i) => (
          <option key={name} value={String(i + 1).padStart(2, '0')}>
            {name}
          </option>
        ))}
      </Select>
      <Select aria-label="روز تولد" value={d ?? ''} onChange={(e) => set(m || '01', e.target.value)}>
        <option value="">روز</option>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((day) => (
          <option key={day} value={day}>
            {fa(Number(day))}
          </option>
        ))}
      </Select>
    </div>
  );
}

function ClubOff() {
  const { can } = useSession();
  return (
    <EmptyState icon={<Star />} title="باشگاه مشتریان خاموش است">
      با باشگاه، مشتری با هر خرید امتیاز می‌گیرد و در خریدهای بعد خرجش می‌کند.{' '}
      {can('club.manage') && (
        <Link className="text-primary" to="/club/settings">
          قواعد را بچینید و روشنش کنید
        </Link>
      )}
    </EmptyState>
  );
}

// ─── /club ───────────────────────────────────────────────────────────────────────────────────────

export function ClubPage() {
  const { can } = useSession();
  const settings = useSettings();
  const navigate = useNavigate();
  const summary = useApi<ClubSummary>('/club/summary').data;
  const list = useListState({ segment: 'all' as ClubSegment });
  const members = useApi<{ rows: ClubMember[]; total: number; page: number; pageSize: number }>(
    '/club/members',
    list.query,
  );
  const [joining, setJoining] = useState(false);
  const on = settings?.club.enabled;
  const columns: Column<ClubMember>[] = [
    {
      key: 'n',
      header: 'عضو',
      cell: (m) => (
        <div>
          <div className="font-medium">{m.name}</div>
          <div className="num text-xs text-ink-3" dir="ltr">
            {m.mobile ? fa(m.mobile) : '—'}
          </div>
        </div>
      ),
    },
    { key: 't', header: 'سطح', cell: (m) => <Badge tone="warn">{m.tier}</Badge> },
    { key: 'p', header: 'امتیاز', align: 'end', cell: (m) => <span className="num">{fa(m.points)}</span> },
    { key: 's', header: 'خرید ۱۲ ماه', align: 'end', cell: (m) => <Amount rial={m.spend12m} /> },
    { key: 'c', header: 'دفعات خرید', align: 'end', mobile: 'hide', cell: (m) => fa(m.purchases12m) },
    {
      key: 'l',
      header: 'آخرین خرید',
      cell: (m) =>
        m.lastPurchaseAt ? <JDateTime at={m.lastPurchaseAt} /> : <span className="text-ink-3">—</span>,
    },
  ];
  return (
    <>
      <PageHeader
        title="باشگاه مشتریان"
        subtitle="امتیاز برای هر خرید، سطح‌بندی مشتریان و پیامک به گروه‌ها"
        actions={
          <>
            <ExportButton<ClubMember>
              name="اعضای باشگاه"
              rows={members.data?.rows ?? []}
              columns={[
                { key: 'name', header: 'نام', value: (m) => m.name },
                { key: 'code', header: 'کد', value: (m) => m.code },
                { key: 'mobile', header: 'موبایل', value: (m) => m.mobile },
                { key: 'tier', header: 'سطح', value: (m) => m.tier },
                { key: 'points', header: 'امتیاز', kind: 'number', value: (m) => m.points },
                { key: 'spend', header: 'خرید ۱۲ ماه', kind: 'money', value: (m) => m.spend12m },
                { key: 'count', header: 'دفعات خرید', kind: 'number', value: (m) => m.purchases12m },
                { key: 'joined', header: 'عضویت', kind: 'date', value: (m) => m.joinedAt.slice(0, 10) },
              ]}
            />
            {can('club.manage') && (
              <>
                <Button
                  variant="secondary"
                  icon={<MessageSquareText />}
                  onClick={() => navigate('/club/campaigns')}
                >
                  پیامک به مشتریان
                </Button>
                <Button variant="secondary" icon={<Settings2 />} onClick={() => navigate('/club/settings')}>
                  قواعد باشگاه
                </Button>
              </>
            )}
            {on && (
              <Button icon={<Plus />} onClick={() => setJoining(true)}>
                عضو جدید
              </Button>
            )}
          </>
        }
      />
      {settings && !on ? (
        <ClubOff />
      ) : (
        <div className="flex flex-col gap-4">
          {summary ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile hero label="اعضا" value={fa(summary.members)} />
              <StatTile label="خرید کرده در ۳۰ روز" value={fa(summary.active30)} />
              <StatTile label="سهم اعضا از فروش ۳۰ روز" value={`${fa(summary.memberShare30)}٪`} />
              <StatTile label="ارزش امتیازهای خرج‌نشده" value={<Amount rial={summary.pointsValue} label />} />
            </div>
          ) : (
            <Skeleton className="h-24" />
          )}
          {summary && summary.members > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard
                title="اعضا در هر سطح"
                table={{
                  columns: [
                    { key: 'n', header: 'سطح', cell: (r) => r.name },
                    { key: 'm', header: 'اعضا', align: 'end', cell: (r) => fa(r.members) },
                  ],
                  rows: summary.byTier,
                  rowKey: (r) => r.name,
                }}
              >
                <BarList
                  rows={summary.byTier.map((t) => ({ key: t.name, label: t.name, value: t.members }))}
                  value={(v) => fa(v)}
                />
              </ChartCard>
              <ChartCard
                title="امتیاز در ۳۰ روز اخیر"
                table={{
                  columns: [
                    { key: 'n', header: 'گردش', cell: (r) => r.label },
                    { key: 'v', header: 'امتیاز', align: 'end', cell: (r) => fa(r.value) },
                  ],
                  rows: [
                    { label: 'داده‌شده برای خرید', value: summary.earned30 },
                    { label: 'خرج‌شده در خرید', value: summary.redeemed30 },
                  ],
                  rowKey: (r) => r.label,
                }}
              >
                <BarList
                  rows={[
                    { key: 'e', label: 'داده‌شده برای خرید', value: summary.earned30 },
                    { key: 'r', label: 'خرج‌شده در خرید', value: summary.redeemed30 },
                  ]}
                  value={(v) => fa(v)}
                />
                <p className="mt-3 text-xs text-ink-3">
                  امتیازهای خرج‌شده در این ۳۰ روز {formatMoney(summary.redeemedValue30)} از هزینه باشگاه بوده
                  است.
                </p>
              </ChartCard>
            </div>
          )}
          <Tabs
            variant="pill"
            value={list.filters.segment}
            onChange={(v) => list.setFilter('segment', v)}
            items={SEGMENTS.map((k) => ({ value: k, label: SEGMENT_TAB[k], count: summary?.segments[k] }))}
          />
          <p className="-mt-2 text-xs text-ink-3">{CLUB_SEGMENTS[list.filters.segment]}</p>
          <SearchBox value={list.q} onChange={list.setQ} placeholder="نام، کد یا شماره موبایل" />
          <DataTable
            columns={columns}
            rows={members.data?.rows}
            loading={members.isLoading}
            rowKey={(m) => m.partyId}
            onRowClick={(m) => navigate(`/club/${m.partyId}`)}
            empty="عضوی در این گروه نیست"
          />
          {members.data && (
            <Pagination
              page={members.data.page}
              pageSize={members.data.pageSize}
              total={members.data.total}
              onPage={list.setPage}
            />
          )}
        </div>
      )}
      {joining && (
        <JoinDialog onClose={() => setJoining(false)} onJoined={(c) => navigate(`/club/${c.partyId}`)} />
      )}
    </>
  );
}

function JoinDialog({ onClose, onJoined }: { onClose: () => void; onJoined: (c: ClubCard) => void }) {
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState<string | null>(null);
  const join = useAction((body: object) => api.post<ClubCard>('/club/join', body), {
    success: (c) => `${c.name} عضو باشگاه شد`,
    onSuccess: onJoined,
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title="عضو جدید باشگاه"
      description="مشتری‌ای که با این موبایل هست عضو می‌شود؛ نبود، ساخته می‌شود"
      footer={
        <Button loading={join.isPending} onClick={() => join.mutate({ mobile, name, birthday })}>
          عضویت
        </Button>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          join.mutate({ mobile, name, birthday });
        }}
      >
        <Field label="موبایل">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              inputMode="tel"
              maxLength={20}
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
            />
          )}
        </Field>
        <Field label="نام و نام خانوادگی">
          {(id) => (
            <TextInput id={id} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="روز تولد" hint="اختیاری؛ برای هدیه تولد">
          {() => <BirthdayInput value={birthday} onChange={setBirthday} />}
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

// ─── /club/:id ───────────────────────────────────────────────────────────────────────────────────

export function ClubMemberPage() {
  const id = Number(useParams().id);
  const { can } = useSession();
  const m = useApi<ClubMemberDetail>(`/club/members/${id}`);
  const [adjusting, setAdjusting] = useState(false);
  if (m.isLoading || !m.data) return <Skeleton className="h-64" />;
  const d = m.data;
  const columns: Column<PointsEntry>[] = [
    { key: 'a', header: 'زمان', cell: (h) => <JDateTime at={h.at} /> },
    {
      key: 'k',
      header: 'شرح',
      cell: (h) => (
        <div>
          <div>{POINT_KINDS[h.kind]}</div>
          {(h.saleNumber || h.note) && (
            <div className="text-xs text-ink-3">
              {h.saleId ? (
                <Link className="text-primary" to={`/sales/${h.saleId}`}>
                  رسید {fa(h.saleNumber ?? 0)}
                </Link>
              ) : null}
              {h.note}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'p',
      header: 'امتیاز',
      align: 'end',
      cell: (h) => (
        <span className={h.points < 0 ? 'num text-bad-ink' : 'num text-good-ink'} dir="ltr">
          {h.points > 0 ? '+' : '−'}
          {fa(Math.abs(h.points))}
        </span>
      ),
    },
    {
      key: 'e',
      header: 'انقضا',
      mobile: 'hide',
      cell: (h) => (h.expiresOn ? <JDate iso={h.expiresOn} /> : <span className="text-ink-3">—</span>),
    },
  ];
  return (
    <>
      <BackLink to="/club">باشگاه مشتریان</BackLink>
      <PageHeader
        title={d.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="warn" icon={<Star className="size-3.5" />}>
              سطح {d.tier}
            </Badge>
            <span className="num" dir="ltr">
              {d.mobile ? fa(d.mobile) : ''}
            </span>
            <span className="text-ink-3">
              عضو از <JDate iso={d.joinedAt.slice(0, 10)} />
            </span>
          </span>
        }
        actions={
          can('club.manage') && (
            <Button variant="secondary" onClick={() => setAdjusting(true)}>
              اصلاح امتیاز
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile hero label="موجودی امتیاز" value={fa(d.points)} />
          <StatTile label="خرید ۱۲ ماه" value={<Amount rial={d.spend12m} label />} />
          <StatTile label="دفعات خرید ۱۲ ماه" value={fa(d.purchases12m)} />
          <StatTile
            label={d.nextTier ? `تا سطح ${d.nextTier.name}` : 'سطح'}
            value={d.nextTier ? <Amount rial={d.nextTier.left} label /> : 'بالاترین سطح'}
          />
        </div>
        {can('club.manage') && <MemberSettings member={d} />}
        <FormSection title="گردش امتیاز">
          <DataTable columns={columns} rows={d.history} rowKey={(h) => h.id} empty="گردشی نیست" />
        </FormSection>
      </div>
      {adjusting && <AdjustDialog partyId={id} onClose={() => setAdjusting(false)} />}
    </>
  );
}

function MemberSettings({ member }: { member: ClubMemberDetail }) {
  const [birthday, setBirthday] = useState(member.birthday);
  const [smsOptOut, setOptOut] = useState(member.smsOptOut);
  const save = useAction(() => api.put(`/club/members/${member.partyId}`, { birthday, smsOptOut }), {
    success: 'ذخیره شد',
  });
  const dirty = birthday !== member.birthday || smsOptOut !== member.smsOptOut;
  return (
    <FormSection
      title="عضویت"
      actions={
        <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(undefined)}>
          ذخیره
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="روز تولد">{() => <BirthdayInput value={birthday} onChange={setBirthday} />}</Field>
        <Switch
          label="پیامک تبلیغاتی نفرستید"
          hint={`مشتری «${OPT_OUT}» فرستاده یا خودش خواسته است`}
          checked={smsOptOut}
          onChange={setOptOut}
        />
      </div>
    </FormSection>
  );
}

function AdjustDialog({ partyId, onClose }: { partyId: number; onClose: () => void }) {
  const [sign, setSign] = useState<1 | -1>(1);
  const [points, setPoints] = useState(0);
  const [note, setNote] = useState('');
  const adjust = useAction(
    () => api.post(`/club/members/${partyId}/adjust`, { points: sign * points, note }),
    { success: 'امتیاز اصلاح شد', onSuccess: onClose },
  );
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="اصلاح امتیاز"
      description="هر اصلاح با دلیلش در گردش امتیاز می‌ماند"
      footer={
        <Button loading={adjust.isPending} disabled={!points} onClick={() => adjust.mutate(undefined)}>
          ثبت
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          aria-label="افزودن یا کم کردن"
          value={String(sign)}
          onChange={(e) => setSign(e.target.value === '1' ? 1 : -1)}
        >
          <option value="1">افزودن امتیاز</option>
          <option value="-1">کم کردن امتیاز</option>
        </Select>
        <Field label="تعداد امتیاز">
          {(id) => <CountInput id={id} unit="امتیاز" value={points} onChange={(n) => setPoints(n ?? 0)} />}
        </Field>
        <Field label="دلیل">
          {(id) => (
            <TextInput id={id} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

// ─── /club/settings ──────────────────────────────────────────────────────────────────────────────

export function ClubSettingsPage() {
  const settings = useSettings();
  if (!settings) return <Skeleton className="h-64" />;
  return (
    <>
      <BackLink to="/club">باشگاه مشتریان</BackLink>
      <PageHeader title="قواعد باشگاه مشتریان" subtitle="امتیاز هر خرید، ارزش هر امتیاز، سطح‌ها و هدیه‌ها" />
      {!settings.features.club ? (
        <Alert tone="info">باشگاه مشتریان در «تنظیمات › امکانات» خاموش است؛ مدیر سیستم آن را روشن کند.</Alert>
      ) : (
        <RulesForm initial={settings.club} />
      )}
    </>
  );
}

/** The club's rules in parts (points, levels, gifts), saved together; the text panel saves on its own. */
function RulesForm({ initial }: { initial: ClubRules }) {
  const [saved, setSaved] = useState(initial);
  const [r, setR] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(r) !== JSON.stringify(saved);
  const set = <K extends keyof ClubRules>(k: K, v: ClubRules[K]) => setR((x) => ({ ...x, [k]: v }));
  const save = useAction(() => api.put<ClubRules>('/club/rules', r), {
    success: 'قواعد باشگاه ذخیره شد',
    onSuccess: (next) => {
      setSaved(next);
      setR(next);
      setErrors({});
    },
    onError: (e) => setErrors(e.fields),
  });
  const err = (path: string) => errors[path];
  const failed = (...keys: string[]) =>
    Object.keys(errors).some((k) => keys.some((key) => k === key || k.startsWith(`${key}.`)));
  // What a customer gets back, in percent of what they spend, at the first level.
  const back = r.spendPerPoint ? (r.pointValue * 100) / r.spendPerPoint : 0;
  return (
    <div className="pb-20">
      <SectionedForm
        label="بخش‌های باشگاه"
        parts={[
          {
            id: 'points',
            label: 'امتیاز',
            icon: <Coins />,
            description: 'با هر خرید چقدر امتیاز می‌گیرد و هر امتیاز چقدر می‌ارزد.',
            error: failed('enabled', 'spendPerPoint', 'pointValue'),
            content: (
              <FormSection
                title="امتیاز خرید"
                description="مشتری در صندوق عضو می‌شود، امتیاز می‌گیرد و خرجش می‌کند."
              >
                <div className="flex flex-col gap-5">
                  <Switch
                    label="باشگاه روشن است"
                    hint="مشتری‌ها در صندوق عضو می‌شوند، امتیاز می‌گیرند و خرجش می‌کنند"
                    checked={r.enabled}
                    onChange={(v) => set('enabled', v)}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="هر چقدر خرید، یک امتیاز" error={err('spendPerPoint')}>
                      {(id) => (
                        <MoneyInput
                          id={id}
                          value={r.spendPerPoint}
                          onChange={(v) => set('spendPerPoint', v ?? 0)}
                        />
                      )}
                    </Field>
                    <Field label="ارزش هر امتیاز در خرید" error={err('pointValue')}>
                      {(id) => (
                        <MoneyInput
                          id={id}
                          value={r.pointValue}
                          onChange={(v) => set('pointValue', v ?? 0)}
                        />
                      )}
                    </Field>
                  </div>
                  {back > 0 && (
                    <Alert tone="info">
                      در سطح اول، مشتری {fa(Math.round(back * 100) / 100)}٪ خریدش را به صورت امتیاز پس می‌گیرد:
                      هر {formatMoney(r.spendPerPoint)} خرید یک امتیاز به ارزش {formatMoney(r.pointValue)}.
                    </Alert>
                  )}
                </div>
              </FormSection>
            ),
          },
          {
            id: 'spend',
            label: 'خرج امتیاز',
            icon: <Wallet />,
            description: 'مشتری کی و چقدر می‌تواند با امتیازش بپردازد.',
            error: failed('minRedeem', 'maxRedeemPercent', 'expiryMonths'),
            content: (
              <FormSection title="خرج کردن امتیاز">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="کمترین امتیاز برای خرج کردن" error={err('minRedeem')}>
                    {(id) => (
                      <CountInput
                        id={id}
                        unit="امتیاز"
                        value={r.minRedeem}
                        onChange={(v) => set('minRedeem', v ?? 0)}
                      />
                    )}
                  </Field>
                  <Field label="سهم امتیاز از هر خرید، حداکثر" error={err('maxRedeemPercent')}>
                    {(id) => (
                      <CountInput
                        id={id}
                        unit="٪"
                        value={r.maxRedeemPercent}
                        onChange={(v) => set('maxRedeemPercent', v ?? 100)}
                      />
                    )}
                  </Field>
                  <Field label="انقضای امتیاز" hint="صفر: هرگز" error={err('expiryMonths')}>
                    {(id) => (
                      <CountInput
                        id={id}
                        unit="ماه"
                        value={r.expiryMonths}
                        onChange={(v) => set('expiryMonths', v ?? 0)}
                      />
                    )}
                  </Field>
                </div>
              </FormSection>
            ),
          },
          {
            id: 'tiers',
            label: 'سطح‌ها',
            icon: <Medal />,
            description: 'سطح هر مشتری با خرید ۱۲ ماه اخیرش؛ سطح بالاتر امتیاز بیشتری می‌گیرد.',
            error: failed('tiers'),
            content: (
              <FormSection
                title="سطح‌های مشتری"
                description="۱۰۰٪ یعنی همان امتیاز پایه؛ ۱۵۰٪ یعنی یک و نیم برابر."
              >
                <div className="flex flex-col gap-3">
                  {r.tiers.map((t, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_8rem_auto] items-end gap-2"
                    >
                      <Field label={i ? 'نام سطح' : 'نام سطح اول'}>
                        {(id) => (
                          <TextInput
                            id={id}
                            maxLength={30}
                            value={t.name}
                            onChange={(e) =>
                              set(
                                'tiers',
                                r.tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                              )
                            }
                          />
                        )}
                      </Field>
                      <Field label="از خرید ۱۲ ماه">
                        {(id) =>
                          i === 0 ? (
                            <TextInput id={id} disabled value="از صفر" />
                          ) : (
                            <MoneyInput
                              id={id}
                              value={t.minSpend}
                              onChange={(v) =>
                                set(
                                  'tiers',
                                  r.tiers.map((x, j) => (j === i ? { ...x, minSpend: v ?? 0 } : x)),
                                )
                              }
                            />
                          )
                        }
                      </Field>
                      <Field label="امتیاز نسبت به پایه">
                        {(id) => (
                          <CountInput
                            id={id}
                            unit="٪"
                            value={t.earnPercent}
                            onChange={(v) =>
                              set(
                                'tiers',
                                r.tiers.map((x, j) => (j === i ? { ...x, earnPercent: v ?? 100 } : x)),
                              )
                            }
                          />
                        )}
                      </Field>
                      <IconButton
                        label={`حذف سطح ${t.name}`}
                        disabled={i === 0}
                        onClick={() =>
                          set(
                            'tiers',
                            r.tiers.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  ))}
                  {r.tiers.length < 6 && (
                    <Button
                      variant="ghost"
                      icon={<Plus />}
                      className="self-start"
                      onClick={() =>
                        set('tiers', [
                          ...r.tiers,
                          {
                            name: `سطح ${fa(r.tiers.length + 1)}`,
                            minSpend: (r.tiers.at(-1)?.minSpend ?? 0) * 2 || 50_000_000,
                            earnPercent: 100 + 25 * r.tiers.length,
                          },
                        ])
                      }
                    >
                      سطح تازه
                    </Button>
                  )}
                </div>
              </FormSection>
            ),
          },
          {
            id: 'gifts',
            label: 'هدیه‌ها و پیامک',
            icon: <Gift />,
            description: 'امتیاز هدیه عضویت و تولد، و پیامک امتیاز پس از خرید.',
            error: failed('welcomePoints', 'birthdayPoints', 'smsAfterPurchase'),
            content: (
              <>
                <FormSection title="امتیاز هدیه">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="هدیه عضویت" error={err('welcomePoints')}>
                      {(id) => (
                        <CountInput
                          id={id}
                          unit="امتیاز"
                          value={r.welcomePoints}
                          onChange={(v) => set('welcomePoints', v ?? 0)}
                        />
                      )}
                    </Field>
                    <Field
                      label="هدیه تولد"
                      hint="در روز تولد؛ اگر آن روز برنامه باز نبود، تا یک هفته بعد"
                      error={err('birthdayPoints')}
                    >
                      {(id) => (
                        <CountInput
                          id={id}
                          unit="امتیاز"
                          value={r.birthdayPoints}
                          onChange={(v) => set('birthdayPoints', v ?? 0)}
                        />
                      )}
                    </Field>
                  </div>
                </FormSection>
                <FormSection title="پیامک امتیاز">
                  <Switch
                    label="پس از هر خرید پیامک امتیاز"
                    hint="مشتری امتیاز این خرید و موجودی‌اش را پیامک می‌گیرد (پنل پیامک لازم است)"
                    checked={r.smsAfterPurchase}
                    onChange={(v) => set('smsAfterPurchase', v)}
                  />
                </FormSection>
              </>
            ),
          },
          {
            id: 'sms',
            label: 'پنل پیامک',
            icon: <MessageSquareText />,
            description: 'سرویسی که پیامک‌های باشگاه با آن فرستاده می‌شود؛ جدا ذخیره می‌شود.',
            content: <SmsForm />,
          },
        ]}
      />
      {dirty && (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 animate-rise-in border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur lg:right-64">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <p className="text-sm text-ink-2">قواعد باشگاه تغییر کرده است.</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setR(saved)}>
                لغو تغییرها
              </Button>
              <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
                ذخیره
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SmsForm() {
  const panel = useApi<SmsPanel>('/club/sms').data;
  const [provider, setProvider] = useState<SmsPanel['provider']>('none');
  const [apiKey, setApiKey] = useState('');
  const [sender, setSender] = useState('');
  useEffect(() => {
    if (!panel) return;
    setProvider(panel.provider);
    setSender(panel.sender);
  }, [panel]);
  const save = useAction(
    () => api.put<SmsPanel>('/club/sms', { provider, apiKey: apiKey || undefined, sender }),
    { success: 'پنل پیامک ذخیره شد', onSuccess: () => setApiKey('') },
  );
  return (
    <FormSection
      title="پنل پیامک"
      actions={
        <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
          ذخیره
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="سرویس پیامک">
          {(id) => (
            <Select
              id={id}
              value={provider}
              onChange={(e) => setProvider(e.target.value as SmsPanel['provider'])}
            >
              {Object.entries(SMS_PROVIDERS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {provider !== 'none' && (
          <>
            <Field
              label="کلید API"
              hint={
                panel?.apiKeyHint
                  ? `ذخیره شده (${panel.apiKeyHint}); برای تغییر، کلید تازه را بنویسید`
                  : undefined
              }
            >
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  autoComplete="off"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              )}
            </Field>
            <Field label="شماره خط فرستنده" hint="خالی: خط پیش‌فرض پنل">
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  inputMode="numeric"
                  value={sender}
                  onChange={(e) => setSender(e.target.value)}
                />
              )}
            </Field>
          </>
        )}
      </div>
    </FormSection>
  );
}

// ─── /club/campaigns ─────────────────────────────────────────────────────────────────────────────

export function ClubCampaignsPage() {
  const { confirm } = useFeedback();
  const [segment, setSegment] = useState<ClubSegment>('all');
  const [text, setText] = useState('');
  const [testTo, setTestTo] = useState('');
  const audience = useApi<{ count: number }>('/club/audience', { segment }).data?.count;
  const panel = useApi<SmsPanel>('/club/sms').data;
  const [page, setPage] = useState(1);
  const past = useApi<{ rows: Campaign[]; total: number; page: number; pageSize: number }>(
    '/club/campaigns',
    {
      page,
    },
  );
  const full = `${text}\n${OPT_OUT}`;
  const parts = smsParts(full);
  const test = useAction(() => api.post('/club/campaigns', { segment, text, testTo }), {
    success: 'پیامک آزمایشی فرستاده شد',
  });
  const send = useAction(() => api.post<Campaign>('/club/campaigns', { segment, text }), {
    success: (c) => `به ${fa(c.sent)} نفر فرستاده شد`,
    onSuccess: () => setText(''),
  });
  const columns: Column<Campaign>[] = [
    { key: 'a', header: 'زمان', cell: (c) => <JDateTime at={c.at} /> },
    { key: 's', header: 'گروه', cell: (c) => SEGMENT_TAB[c.segment] ?? c.segment },
    { key: 't', header: 'متن', cell: (c) => <span className="line-clamp-2 text-sm">{c.text}</span> },
    {
      key: 'n',
      header: 'فرستاده',
      align: 'end',
      cell: (c) => (
        <span className="num">
          {fa(c.sent)} از {fa(c.recipients)}
          {c.failed > 0 && (
            <Badge tone="bad" className="ms-1">
              {fa(c.failed)} ناموفق
            </Badge>
          )}
        </span>
      ),
    },
    { key: 'b', header: 'فرستنده', mobile: 'hide', cell: (c) => c.by ?? '—' },
  ];
  return (
    <>
      <BackLink to="/club">باشگاه مشتریان</BackLink>
      <PageHeader
        title="پیامک به مشتریان"
        subtitle={`یک متن برای گروهی از اعضا؛ ${NAME_TOKEN} نام کوچک هر عضو می‌شود`}
      />
      <div className="flex flex-col gap-4">
        {panel && panel.provider === 'none' && (
          <Alert tone="warn">
            پنل پیامک وصل نیست.{' '}
            <Link className="text-primary" to="/club/settings">
              در قواعد باشگاه وصلش کنید
            </Link>
          </Alert>
        )}
        <FormSection title="پیامک تازه">
          <div className="flex flex-col gap-4">
            <Field label="به" hint={audience === undefined ? undefined : `${fa(audience)} عضو با موبایل`}>
              {(id) => (
                <Select id={id} value={segment} onChange={(e) => setSegment(e.target.value as ClubSegment)}>
                  {SEGMENTS.map((k) => (
                    <option key={k} value={k}>
                      {CLUB_SEGMENTS[k]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="متن"
              hint={`${fa(full.length)} نویسه · ${fa(parts)} پیامک برای هر نفر · «${OPT_OUT}» خودکار به آخر متن می‌آید`}
            >
              {(id) => (
                <TextArea
                  id={id}
                  rows={4}
                  maxLength={600}
                  value={text}
                  placeholder={`${NAME_TOKEN} عزیز، جشنواره میوه از امروز تا جمعه…`}
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="آزمایش روی گوشی خودتان">
                {(id) => (
                  <TextInput
                    id={id}
                    dir="ltr"
                    inputMode="tel"
                    className="w-44"
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                  />
                )}
              </Field>
              <Button
                variant="secondary"
                disabled={!text.trim() || !testTo.trim()}
                loading={test.isPending}
                onClick={() => test.mutate(undefined)}
              >
                فرستادن آزمایشی
              </Button>
              <Button
                className="ms-auto"
                icon={<Send />}
                disabled={!text.trim() || !audience}
                loading={send.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'فرستادن پیامک',
                      message: `این متن به ${fa(audience ?? 0)} نفر فرستاده می‌شود (${fa((audience ?? 0) * parts)} پیامک).`,
                      confirmLabel: 'بفرست',
                    })
                  )
                    send.mutate(undefined);
                }}
              >
                فرستادن به {fa(audience ?? 0)} نفر
              </Button>
            </div>
          </div>
        </FormSection>
        <FormSection title="پیامک‌های فرستاده">
          <DataTable
            columns={columns}
            rows={past.data?.rows}
            loading={past.isLoading}
            rowKey={(c) => c.id}
            empty={
              <span className="inline-flex items-center gap-2">
                <Users className="size-4" /> هنوز پیامکی فرستاده نشده
              </span>
            }
          />
          {past.data && past.data.total > past.data.pageSize && (
            <Pagination page={page} pageSize={past.data.pageSize} total={past.data.total} onPage={setPage} />
          )}
        </FormSection>
      </div>
    </>
  );
}
