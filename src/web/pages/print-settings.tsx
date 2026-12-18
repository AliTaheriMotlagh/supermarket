// «قالب چاپ»: how receipts and documents look on paper. Every choice shows at once in a preview drawn
// by the real print components (a made-up sale), and nothing changes on paper until it is saved. The
// logo and stamp are uploaded here; they are saved as soon as they are chosen.

import { useQueryClient } from '@tanstack/react-query';
import { FileSignature, FileText, ImagePlus, Printer, ReceiptText, Save, Trash2, Undo2 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import {
  PRINT_ACCENTS,
  type PrintAccent,
  type PrintTemplate,
  type Settings,
  type StoreImageKind,
  type StoreImages,
} from '#contracts/settings.ts';
import {
  Badge,
  Button,
  Checkbox,
  cx,
  Field,
  PageHeader,
  Segmented,
  Spinner,
  Switch,
  TextArea,
  TextInput,
  TileChoices,
  useFeedback,
} from '#ui/index.ts';
import { FormSection } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { printDocument } from '../lib/desktop.ts';
import { useAction, useApi } from '../lib/hooks.ts';
import { imageUrl, shrinkImage, useStoreImages } from '../lib/store-images.ts';
import { ACCENT_COLORS, type PrintLayout, PrintLayoutProvider } from '../print/layout.tsx';
import { applyPreset, matchPreset, PRINT_PRESETS, type PresetValues } from '../print/presets.ts';
import { InvoiceA4, QuoteA4, Receipt } from '../print/print-pages.tsx';
import { sampleQuote, sampleSale } from '../print/sample.ts';

type Draft = Pick<Settings, 'print' | 'pos' | 'store'>;

export function PrintSettingsPage() {
  const settings = useApi<Settings>('/settings').data;
  const images = useStoreImages();
  if (!settings || !images) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return <PrintSettingsForm initial={settings} images={images} />;
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
const draftOf = (s: Settings): Draft => ({ print: s.print, pos: s.pos, store: s.store });

function PrintSettingsForm({ initial, images }: { initial: Settings; images: StoreImages }) {
  const [saved, setSaved] = useState<Settings>(initial);
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial));
  const [view, setView] = useState<'receipt' | 'invoice' | 'quote'>('receipt');
  const dirty = !same(draft, draftOf(saved));
  const p = draft.print;
  const setPrint = (patch: Partial<Settings['print']>) =>
    setDraft((d) => ({ ...d, print: { ...d.print, ...patch } }));
  const preset = matchPreset(p);

  const save = useAction(() => api.put<Settings>('/settings', { ...saved, ...draft }), {
    success: 'قالب چاپ ذخیره شد',
    onSuccess: (s) => {
      setSaved(s);
      setDraft(draftOf(s));
    },
  });

  const layout: PrintLayout = {
    ...p,
    logoUrl: p.logo ? imageUrl('logo', images.logo) : null,
    stampUrl: p.stamp ? imageUrl('stamp', images.stamp) : null,
  };
  const preview = { ...saved, ...draft };

  return (
    <>
      <PageHeader
        title="قالب چاپ"
        subtitle="شکل رسید صندوق و فاکتورها روی کاغذ؛ هر تغییر همین‌جا در پیش‌نمایش دیده می‌شود."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Printer className="size-4" />}
              disabled={dirty}
              title={dirty ? 'اول تغییرها را ذخیره کنید' : undefined}
              onClick={() => printDocument(`/print/sample/${view}`)}
            >
              چاپ نمونه
            </Button>
            <Button
              icon={<Save className="size-4" />}
              disabled={!dirty}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              ذخیره
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 pb-24 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <FormSection title="نمونه‌های آماده">
            <TileChoices
              label="نمونه‌های آماده"
              columns={4}
              value={preset?.id ?? ''}
              onChange={(id) => {
                const chosen = PRINT_PRESETS.find((x) => x.id === id);
                if (!chosen) return;
                setDraft((d) => ({ ...d, print: applyPreset(d.print, chosen) }));
                setView((v) => (v === 'receipt' ? 'invoice' : v));
              }}
              options={PRINT_PRESETS.map((x) => ({
                value: x.id,
                label: x.name,
                icon: <MiniSheet values={x.values} />,
              }))}
            />
            <p className="mt-2 text-sm text-ink-2" aria-live="polite">
              {preset
                ? preset.hint
                : 'سفارشی: تنظیم‌ها با هیچ نمونه‌ای یکی نیست. با انتخاب یک نمونه، متن‌ها و تصویرهای شما سر جایشان می‌مانند.'}
            </p>
          </FormSection>

          <FormSection title="تصویرها">
            <div className="grid grid-cols-2 gap-3">
              <ImageSlot kind="logo" label="لوگوی فروشگاه" version={images.logo} />
              <ImageSlot kind="stamp" label="مهر فروشگاه" version={images.stamp} />
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <Checkbox
                label="لوگو در رسید و فاکتور"
                checked={p.logo}
                onChange={(logo) => setPrint({ logo })}
              />
              <Checkbox
                label="مهر روی جای امضای فروشنده"
                hint="روی فاکتور فروش، پیش‌فاکتور و رسید دریافت وجه."
                checked={p.stamp}
                onChange={(stamp) => setPrint({ stamp })}
              />
            </div>
          </FormSection>

          <FormSection title="رسید صندوق">
            <div className="flex flex-col gap-4">
              <Field label="عرض کاغذ">
                {() => (
                  <Segmented
                    label="عرض کاغذ رسید"
                    fill
                    value={String(draft.pos.receiptWidthMm) as '58' | '80'}
                    onChange={(w) =>
                      setDraft((d) => ({ ...d, pos: { ...d.pos, receiptWidthMm: Number(w) as 58 | 80 } }))
                    }
                    options={[
                      { value: '80', label: '۸۰ میلی‌متر' },
                      { value: '58', label: '۵۸ میلی‌متر' },
                    ]}
                  />
                )}
              </Field>
              <Field label="زیر نام فروشگاه" hint="مثلاً صفحه اینستاگرام، وب‌سایت یا ساعت کار.">
                {(id) => (
                  <TextInput
                    id={id}
                    maxLength={120}
                    value={p.receiptHeader}
                    onChange={(e) => setPrint({ receiptHeader: e.target.value })}
                  />
                )}
              </Field>
              <Field label="پایین رسید">
                {(id) => (
                  <TextInput
                    id={id}
                    value={draft.store.receiptFooter}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, store: { ...d.store, receiptFooter: e.target.value } }))
                    }
                  />
                )}
              </Field>
              <Switch
                label="بارکد شماره رسید (برای مرجوعی سریع)"
                checked={p.receiptBarcode}
                onChange={(receiptBarcode) => setPrint({ receiptBarcode })}
              />
              <Switch
                label="کد کالا کنار نام هر کالا"
                checked={p.receiptProductCode}
                onChange={(receiptProductCode) => setPrint({ receiptProductCode })}
              />
              <Switch
                label="رسید فشرده (هر کالا در یک سطر، بدون نشانی)"
                checked={p.receiptCompact}
                onChange={(receiptCompact) => setPrint({ receiptCompact })}
              />
              <Switch
                label="روش‌های پرداخت و باقی پول"
                checked={p.receiptPayments}
                onChange={(receiptPayments) => setPrint({ receiptPayments })}
              />
              <Switch
                label="«سود شما از این خرید»"
                checked={p.receiptSavings}
                onChange={(receiptSavings) => setPrint({ receiptSavings })}
              />
            </div>
          </FormSection>

          <FormSection title="ظاهر فاکتور و اسناد">
            <div className="flex flex-col gap-4">
              <Field label="سبک">
                {() => (
                  <TileChoices<PrintTemplate>
                    label="سبک سند"
                    value={p.template}
                    onChange={(template) => setPrint({ template })}
                    options={TEMPLATES.map((t) => ({
                      value: t.value,
                      label: t.label,
                      icon: <MiniSheet values={{ ...p, template: t.value }} />,
                    }))}
                  />
                )}
              </Field>
              <Field
                label="رنگ"
                hint={
                  p.template === 'classic'
                    ? 'سبک کلاسیک سیاه‌وسفید چاپ می‌شود؛ رنگ در سبک مدرن و کم‌خط دیده می‌شود.'
                    : 'رنگ عنوان و سر جدول. همه رنگ‌ها در چاپ سیاه‌وسفید هم خوانا هستند.'
                }
              >
                {() => (
                  <TileChoices<PrintAccent>
                    label="رنگ سند"
                    value={p.accent}
                    onChange={(accent) => setPrint({ accent })}
                    options={PRINT_ACCENTS.map((a) => ({
                      value: a,
                      label: ACCENT_COLORS[a].label,
                      disabled: p.template === 'classic',
                      icon: (
                        <span
                          aria-hidden
                          className="size-5 rounded-full ring-2 ring-surface ring-offset-1 ring-offset-line"
                          style={{ background: ACCENT_COLORS[a].color }}
                        />
                      ),
                    }))}
                  />
                )}
              </Field>
              <Field label="سربرگ">
                {() => (
                  <Segmented
                    label="جای نام فروشگاه"
                    fill
                    value={p.headerAlign}
                    onChange={(headerAlign) => setPrint({ headerAlign })}
                    options={[
                      { value: 'side', label: 'نام کنار عنوان' },
                      { value: 'center', label: 'وسط‌چین' },
                    ]}
                  />
                )}
              </Field>
              <Field label="کادر خریدار در فاکتور فروش" hint="برای فروش بدون مشتری، کادر خالی چاپ نشود.">
                {() => (
                  <Segmented
                    label="کادر خریدار"
                    fill
                    value={p.buyerBox}
                    onChange={(buyerBox) => setPrint({ buyerBox })}
                    options={[
                      { value: 'always', label: 'همیشه' },
                      { value: 'known', label: 'فقط وقتی مشتری دارد' },
                    ]}
                  />
                )}
              </Field>
            </div>
          </FormSection>

          <FormSection title="فاکتور و اسناد">
            <div className="flex flex-col gap-4">
              <Field label="کاغذ" hint="فاکتور فروش و خرید، پیش‌فاکتور و سند حسابداری.">
                {() => (
                  <Segmented
                    label="کاغذ فاکتور"
                    fill
                    value={p.paper}
                    onChange={(paper) => setPrint({ paper })}
                    options={[
                      { value: 'a4', label: 'A4' },
                      { value: 'a5', label: 'A5' },
                    ]}
                  />
                )}
              </Field>
              <Switch
                label="ستون کد کالا"
                checked={p.productCode}
                onChange={(productCode) => setPrint({ productCode })}
              />
              <Switch
                label="مبلغ به حروف"
                checked={p.amountInWords}
                onChange={(amountInWords) => setPrint({ amountInWords })}
              />
              <Switch
                label="جای امضا"
                checked={p.signatures}
                onChange={(signatures) => setPrint({ signatures })}
              />
              <Field
                label="متن پایین فاکتور"
                hint="شرایط فروش و مرجوعی، شماره حساب برای واریز، یا هر یادداشتی برای خریدار."
                aside={
                  <span className="num text-xs text-ink-3">
                    {(600 - p.terms.length).toLocaleString('fa-IR')}
                  </span>
                }
              >
                {(id) => (
                  <TextArea
                    id={id}
                    maxLength={600}
                    rows={3}
                    value={p.terms}
                    onChange={(e) => setPrint({ terms: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </FormSection>

          <FormSection title="اندازه نوشته">
            <Segmented
              label="اندازه نوشته در چاپ"
              fill
              value={p.textSize}
              onChange={(textSize) => setPrint({ textSize })}
              options={[
                { value: 'small', label: 'ریز' },
                { value: 'normal', label: 'معمولی' },
                { value: 'large', label: 'درشت' },
              ]}
            />
          </FormSection>
        </div>

        <section aria-label="پیش‌نمایش" className="lg:sticky lg:top-20 lg:self-start">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Segmented
              label="پیش‌نمایش"
              value={view}
              onChange={setView}
              options={[
                { value: 'receipt', label: 'رسید صندوق', icon: <ReceiptText /> },
                { value: 'invoice', label: 'فاکتور فروش', icon: <FileText /> },
                { value: 'quote', label: 'پیش‌فاکتور', icon: <FileSignature /> },
              ]}
            />
            {dirty && <Badge tone="warn">پیش‌نمایش تغییرهای ذخیره‌نشده</Badge>}
          </div>
          <div
            data-testid="print-preview"
            className="max-h-[calc(100dvh-12rem)] overflow-auto rounded-2xl bg-surface-3/70 p-4 ring-1 ring-line ring-inset"
          >
            <PrintLayoutProvider layout={layout}>
              {view === 'receipt' ? (
                <div className="mx-auto w-fit shadow-pop">
                  <Receipt
                    sale={sampleSale('pos')}
                    settings={preview}
                    width={draft.pos.receiptWidthMm}
                    taxid={null}
                  />
                </div>
              ) : view === 'quote' ? (
                <Fit>
                  <QuoteA4 q={sampleQuote()} settings={preview} customer={null} />
                </Fit>
              ) : (
                <Fit>
                  <InvoiceA4 sale={sampleSale('invoice')} settings={preview} customer={null} taxid={null} />
                </Fit>
              )}
            </PrintLayoutProvider>
          </div>
        </section>
      </div>
      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <span className="text-sm text-ink-2">قالب چاپ تغییر کرده است.</span>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                icon={<Undo2 className="size-4" />}
                onClick={() => setDraft(draftOf(saved))}
              >
                برگرداندن
              </Button>
              <Button
                icon={<Save className="size-4" />}
                loading={save.isPending}
                onClick={() => save.mutate(undefined)}
              >
                ذخیره قالب
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const TEMPLATES: { value: PrintTemplate; label: string }[] = [
  { value: 'classic', label: 'کلاسیک' },
  { value: 'modern', label: 'مدرن' },
  { value: 'minimal', label: 'کم‌خط' },
];

/**
 * A thumbnail of a document in a look: where the name sits, the title, and how the table is ruled.
 * A sketch, not the real page, so the choices read at a glance.
 */
function MiniSheet({
  values,
}: {
  values: Pick<PresetValues, 'template' | 'accent' | 'headerAlign' | 'paper'>;
}) {
  const ink = values.template === 'classic' ? '#111' : ACCENT_COLORS[values.accent].color;
  const modern = values.template === 'modern';
  const minimal = values.template === 'minimal';
  const bar = (w: string, color = '#d4d4d4') => (
    <span className="block h-[3px] rounded-full" style={{ width: w, background: color }} />
  );
  return (
    <span
      aria-hidden
      className={cx(
        'flex flex-col gap-[3px] rounded-[3px] bg-white p-1.5 shadow-sm ring-1 ring-black/10',
        values.paper === 'a5' ? 'h-12 w-9' : 'h-14 w-11',
      )}
    >
      <span
        className={cx(
          'flex items-center gap-[3px] pb-[2px]',
          values.headerAlign === 'center' ? 'flex-col' : 'justify-between',
        )}
        style={{ borderBottom: `${minimal ? 1 : 1.5}px solid ${ink}` }}
      >
        {bar('35%', '#737373')}
        {modern ? (
          <span className="block h-[5px] w-[40%] rounded-[1px]" style={{ background: ink }} />
        ) : (
          bar('35%', ink)
        )}
      </span>
      <span
        className="flex flex-col"
        style={{ border: values.template === 'classic' ? '1px solid #111' : undefined }}
      >
        <span
          className="block h-[4px]"
          style={{
            background: modern ? ink : minimal ? 'transparent' : '#e5e5e5',
            borderBottom: minimal ? `1px solid ${ink}` : undefined,
          }}
        />
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="block h-[4px]"
            style={{
              background: modern && i % 2 ? `${ink}14` : 'transparent',
              borderTop:
                values.template === 'classic' ? '1px solid #111' : i ? '1px solid #e5e5e5' : undefined,
            }}
          />
        ))}
      </span>
      <span className="mt-auto flex justify-end">
        <span
          className="block h-[5px] w-[35%] rounded-[1px]"
          style={modern ? { background: ink } : { border: `1px solid ${ink}` }}
        />
      </span>
    </span>
  );
}

/** An A4 page shrunk to the preview's width (it is drawn at its real size in millimetres). */
function Fit({ children }: { children: ReactNode }) {
  return <div className="origin-top [zoom:0.62] xl:[zoom:0.78] 2xl:[zoom:0.9]">{children}</div>;
}

/** One uploaded picture: shown, replaced or removed at once (not with the form's save). */
function ImageSlot({
  kind,
  label,
  version,
}: {
  kind: StoreImageKind;
  label: string;
  version: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { toast, confirm } = useFeedback();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const url = imageUrl(kind, version);
  const refresh = (next: StoreImages) => qc.setQueryData(['/settings/images', {}], next);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const small = await shrinkImage(file);
      refresh(await api.upload<StoreImages>(`/settings/images/${kind}`, small));
      toast(`${label} ذخیره شد`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (
      !(await confirm({
        title: `حذف ${label}`,
        message: `${label} از رسید و فاکتورها برداشته شود؟`,
        confirmLabel: 'حذف',
        danger: true,
      }))
    )
      return;
    try {
      refresh(await api.del<StoreImages>(`/settings/images/${kind}`));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label={`انتخاب ${label}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void upload(f);
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="grid aspect-[4/3] place-items-center overflow-hidden rounded-xl border-2 border-dashed border-line-strong bg-surface-2 p-2 text-ink-3 transition-colors hover:border-primary hover:text-primary"
        aria-label={url ? `تغییر ${label}` : `افزودن ${label}`}
      >
        {busy ? (
          <Spinner />
        ) : url ? (
          <img src={url} alt={label} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="flex flex-col items-center gap-1 text-xs">
            <ImagePlus className="size-6" aria-hidden />
            افزودن تصویر
          </span>
        )}
      </button>
      {url && (
        <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>
          حذف
        </Button>
      )}
    </div>
  );
}
