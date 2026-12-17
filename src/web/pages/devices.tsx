// The device check: one card per device the store uses, each with a test the person at the
// computer can run and see the answer of: a test receipt, A4 page and label; a barcode read by the
// scanner (and by the camera on a phone); the register's card reader; the customer display.
import { Barcode as BarcodeIcon, Camera, CreditCard, MonitorSmartphone, Printer, Tag } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { Product } from '#contracts/catalog.ts';
import type { Register } from '#contracts/sales.ts';
import { Badge, Button, Card, Field, fa, PageHeader, Select, TextInput } from '#ui/index.ts';
import { CameraScanButton } from '../components/camera-scan.tsx';
import { api } from '../lib/api.ts';
import { openCustomerDisplay, sendDisplay } from '../lib/customer-display.ts';
import { printDocument } from '../lib/desktop.ts';
import { onMobile } from '../lib/device.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { LABEL_JOB, LABEL_SIZES, type LabelJob, savedLabelSize, TEST_BARCODE } from '../lib/labels.ts';
import { useSession } from '../lib/session.tsx';

/** The card reader check's answer (`GET /pos/card-reader/check`). */
type CardProbe = { ok: boolean; message: string };

type Outcome = { ok: boolean; text: string } | null;

export function DevicesPage() {
  return (
    <>
      <PageHeader
        title="آزمایش دستگاه‌ها"
        subtitle="هر دستگاه را یک بار امتحان کنید تا روز فروش غافلگیر نشوید. آزمایش‌ها چیزی ثبت نمی‌کنند."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <PrinterCard />
        <ScannerCard />
        <CardReaderCard />
        <DisplayCard />
      </div>
    </>
  );
}

function Result({ outcome }: { outcome: Outcome }) {
  return (
    <p role="status" className="min-h-6 text-sm">
      {outcome && (
        <Badge tone={outcome.ok ? 'good' : 'bad'} dot>
          {outcome.text}
        </Badge>
      )}
    </p>
  );
}

function DeviceCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card title={title} icon={icon}>
      <div className="flex flex-col gap-3">{children}</div>
    </Card>
  );
}

function PrinterCard() {
  const settings = useSettings();
  const size = savedLabelSize();
  const label = () => {
    const job: LabelJob = {
      kind: 'barcode',
      size,
      items: [
        {
          name: 'برچسب آزمایشی',
          code: TEST_BARCODE,
          barcode: TEST_BARCODE,
          price: 1_234_560,
          consumerPrice: 1_234_560,
          unit: 'عدد',
          copies: 1,
        },
      ],
    };
    localStorage.setItem(LABEL_JOB, JSON.stringify(job));
    printDocument('/print/labels');
  };
  return (
    <DeviceCard icon={<Printer className="size-5" />} title="چاپگرها">
      <p className="text-sm text-ink-2">
        رسید آزمایشی با عرض کاغذ تنظیمات ({fa(settings?.pos.receiptWidthMm ?? 80)} میلی‌متر) چاپ می‌شود؛ اگر خط
        بالای آن از لبه تا لبه کاغذ نیست، عرض کاغذ را در تنظیمات عوض کنید.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button icon={<Printer className="size-4" />} onClick={() => printDocument('/print/test/receipt')}>
          رسید آزمایشی
        </Button>
        <Button variant="soft" onClick={() => printDocument('/print/test/a4')}>
          برگه A4 آزمایشی
        </Button>
        <Button variant="soft" icon={<Tag className="size-4" />} onClick={label}>
          برچسب آزمایشی
        </Button>
      </div>
      <p className="text-xs text-ink-3">
        برچسب روی «{LABEL_SIZES[size].label}» چاپ می‌شود؛ اندازه برچسب را در صفحه «برچسب و بارکد» انتخاب کنید.
      </p>
    </DeviceCard>
  );
}

function ScannerCard() {
  const { can } = useSession();
  const [code, setCode] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const check = async (raw: string): Promise<Outcome> => {
    const read = raw.trim();
    if (!read) return null;
    if (/[؀-ۿ]/.test(read))
      return {
        ok: false,
        text: `«${read}» با حروف فارسی رسید؛ بارکدخوان را روی صفحه‌کلید انگلیسی (US) بگذارید`,
      };
    if (read.toUpperCase() === TEST_BARCODE) return { ok: true, text: 'بارکد برگه آزمایشی درست خوانده شد' };
    if (!can('catalog.read')) return { ok: true, text: `خوانده شد: ${read}` };
    const hit = await api
      .get<{ product: Product } | null>('/products/lookup', { code: read })
      .catch(() => null);
    return hit
      ? { ok: true, text: `خوانده شد: ${hit.product.name}` }
      : { ok: true, text: `خوانده شد: ${read} (کالایی با این بارکد تعریف نشده)` };
  };
  return (
    <DeviceCard icon={<BarcodeIcon className="size-5" />} title="بارکدخوان">
      <p className="text-sm text-ink-2">
        در کادر بزنید و بارکد یک کالا یا بارکد رسید آزمایشی را اسکن کنید. بارکدخوان باید پس از بارکد Enter
        بفرستد.
      </p>
      {/* Enter on the field itself: the scanner fix hands a corrected scan's Enter back as a
          keydown, which a form would not take as a submit. */}
      <div className="flex items-end gap-2">
        <Field label="بارکد" className="grow">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              data-scan
              autoComplete="off"
              placeholder="اینجا اسکن کنید"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void check(e.currentTarget.value).then((o) => {
                  setOutcome(o);
                  setCode('');
                });
              }}
            />
          )}
        </Field>
        <CameraScanButton
          label="آزمایش دوربین"
          onCode={async (c) => {
            const o = await check(c);
            setOutcome(o);
            return o ? { ok: o.ok, text: o.text } : undefined;
          }}
        />
      </div>
      <Result outcome={outcome} />
      {!onMobile() && (
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <Camera className="size-3.5" aria-hidden />
          اسکن با دوربین در گوشی و تبلت است؛ این صفحه را در گوشی باز کنید تا دوربین را هم امتحان کنید.
        </p>
      )}
    </DeviceCard>
  );
}

function CardReaderCard() {
  const { can } = useSession();
  const registers = (useApi<Register[]>('/registers').data ?? []).filter((r) => r.isActive);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const registerId = picked ?? registers[0]?.id ?? null;
  const allowed = can('pos.sell');
  return (
    <DeviceCard icon={<CreditCard className="size-5" />} title="کارتخوان">
      <p className="text-sm text-ink-2">اتصال کارتخوان متصل صندوق را می‌سنجد؛ مبلغی از کارتی کم نمی‌شود.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="صندوق فروش" className="grow">
          {(id) => (
            <Select
              id={id}
              value={registerId ?? ''}
              onChange={(e) => {
                setPicked(Number(e.target.value));
                setOutcome(null);
              }}
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button
          loading={busy}
          disabled={!registerId || !allowed}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api.get<CardProbe>('/pos/card-reader/check', { registerId: registerId! });
              setOutcome({ ok: r.ok, text: r.message });
            } catch (e) {
              setOutcome({ ok: false, text: e instanceof Error ? e.message : String(e) });
            } finally {
              setBusy(false);
            }
          }}
        >
          آزمایش اتصال
        </Button>
      </div>
      {!allowed && (
        <p className="text-xs text-ink-3">آزمایش کارتخوان برای کاربری است که با صندوق فروش کار می‌کند.</p>
      )}
      <Result outcome={outcome} />
    </DeviceCard>
  );
}

function DisplayCard() {
  const [outcome, setOutcome] = useState<Outcome>(null);
  return (
    <DeviceCard icon={<MonitorSmartphone className="size-5" />} title="نمایشگر مشتری">
      <p className="text-sm text-ink-2">
        نمایشگر در پنجره‌ای جدا باز می‌شود و اگر رایانه دو مانیتور دارد، روی مانیتور دوم می‌رود؛ اقلام سبد و مبلغ
        قابل پرداخت را همان لحظه به مشتری نشان می‌دهد. در صندوق فروش هم دکمه‌اش بالای صفحه است.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<MonitorSmartphone className="size-4" />}
          onClick={async () => {
            const ok = await openCustomerDisplay();
            setOutcome(
              ok
                ? { ok: true, text: 'نمایشگر باز شد؛ حالا «پیام آزمایشی» را بزنید' }
                : {
                    ok: false,
                    text: 'مرورگر پنجره را باز نکرد؛ باز شدن پنجره‌ها را برای این نشانی مجاز کنید',
                  },
            );
          }}
        >
          باز کردن نمایشگر
        </Button>
        <Button
          variant="soft"
          onClick={() => {
            sendDisplay({ kind: 'test', at: Date.now() });
            setOutcome({
              ok: true,
              text: 'پیام فرستاده شد؛ روی نمایشگر باید «نمایشگر مشتری کار می‌کند» بیاید',
            });
          }}
        >
          پیام آزمایشی
        </Button>
      </div>
      <Result outcome={outcome} />
    </DeviceCard>
  );
}
