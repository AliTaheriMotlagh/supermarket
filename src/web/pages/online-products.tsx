// کالاهای فروش اینترنتی: which products the marketplace shows, with a photo and a few words each.
// Price and stock are never typed here: they follow the store's own, kept current by the sync.

import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Page } from '#contracts/common.ts';
import type { OnlineProduct } from '#contracts/online.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  fa,
  IconButton,
  PageHeader,
  Pagination,
  Qty,
  SearchBox,
  Segmented,
  Select,
  Switch,
  TextArea,
  useFeedback,
} from '#ui/index.ts';
import { Toolbar } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { shrinkImage } from '../lib/store-images.ts';
import { useCategoryOptions } from './catalog.tsx';
import { ConnectCard, ShopNotices, useOnlineStatus } from './online.tsx';

type Only = 'all' | 'published' | 'unpublished' | 'out';

export function OnlineProductsPage() {
  const status = useOnlineStatus().data;
  const s = useListState({ only: 'all' as Only, categoryId: null as number | null });
  const list = useApi<Page<OnlineProduct>>('/online/products', {
    ...s.query,
    categoryId: s.filters.categoryId ?? undefined,
  });
  const categories = useCategoryOptions();
  const [describing, setDescribing] = useState<OnlineProduct | null>(null);
  const publish = useAction(
    (input: { productIds?: number[]; categoryIds?: number[]; published: boolean }) =>
      api.post<{ changed: number }>('/online/products/publish', input),
    {
      success: (r) =>
        r.changed === 1 ? 'ذخیره شد؛ تا چند ثانیه در بازار دیده می‌شود' : `${fa(r.changed)} کالا ذخیره شد`,
    },
  );
  const category = categories.find((c) => c.value === s.filters.categoryId);
  return (
    <>
      <PageHeader
        title="کالاهای فروش اینترنتی"
        subtitle="کالایی را که روشن کنید با قیمت و موجودی همین فروشگاه در بازار دیده می‌شود"
      />
      {status && !status.connected && <ConnectCard />}
      {status?.connected && <ShopNotices status={status} />}
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            value={s.q}
            onChange={s.setQ}
            placeholder="نام، کد یا بارکد…"
            className="w-64 max-sm:w-full"
          />
          <Segmented<Only>
            label="نمایش کالاها"
            size="sm"
            value={s.filters.only}
            onChange={(v) => s.setFilter('only', v)}
            options={[
              { value: 'all', label: 'همه' },
              { value: 'published', label: 'در فروش' },
              { value: 'unpublished', label: 'بیرون از فروش' },
              { value: 'out', label: 'ناموجود' },
            ]}
          />
          <Select
            aria-label="گروه کالا"
            className="w-56 max-sm:w-full"
            value={s.filters.categoryId ?? ''}
            onChange={(e) => s.setFilter('categoryId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">همه گروه‌ها</option>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          {category && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="soft"
                loading={publish.isPending}
                onClick={() => publish.mutate({ categoryIds: [category.value], published: true })}
              >
                فروش همه کالاهای این گروه
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={publish.isPending}
                onClick={() => publish.mutate({ categoryIds: [category.value], published: false })}
              >
                برداشتن همه
              </Button>
            </div>
          )}
        </Toolbar>
        <DataTable
          rows={list.data?.rows}
          loading={list.isLoading}
          rowKey={(p) => p.id}
          empty="کالایی با این مشخصات نیست"
          columns={[
            {
              key: 'on',
              header: 'در فروش',
              cell: (p) => (
                <Switch
                  label={<span className="sr-only">فروش اینترنتی {p.name}</span>}
                  checked={p.published}
                  disabled={publish.isPending}
                  onChange={(published) => publish.mutate({ productIds: [p.id], published })}
                />
              ),
            },
            { key: 'photo', header: 'عکس', cell: (p) => <PhotoCell product={p} /> },
            {
              key: 'name',
              header: 'کالا',
              cell: (p) => (
                <div className="flex flex-col">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-ink-3">
                    {p.category ?? 'بی‌گروه'}
                    {p.published && !p.synced && (
                      <Badge tone="info" className="ms-2">
                        در راه بازار
                      </Badge>
                    )}
                  </span>
                </div>
              ),
            },
            { key: 'price', header: 'قیمت', align: 'end', cell: (p) => <Amount rial={p.price} /> },
            {
              key: 'stock',
              header: 'موجودی',
              align: 'end',
              cell: (p) =>
                p.stock > 0 ? <Qty milli={p.stock} unit={p.unit} /> : <Badge tone="bad">ناموجود</Badge>,
            },
            {
              key: 'about',
              header: 'توضیح',
              mobile: 'hide',
              cell: (p) => (
                <Button size="sm" variant="ghost" onClick={() => setDescribing(p)}>
                  {p.description ? 'ویرایش توضیح' : 'افزودن توضیح'}
                </Button>
              ),
            },
          ]}
        />
        {list.data && (
          <Pagination
            page={s.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={s.setPage}
          />
        )}
      </Card>
      <DescriptionDialog product={describing} onClose={() => setDescribing(null)} />
    </>
  );
}

/** A product's photo for the marketplace: chosen from the computer or phone, shrunk before it is sent. */
function PhotoCell({ product: p }: { product: OnlineProduct }) {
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
      await qc.invalidateQueries({ queryKey: ['/online/products'] });
      toast(done);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-1">
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label={`عکس ${p.name}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            void run(
              async () => api.upload(`/online/products/${p.id}/photo`, await shrinkImage(f)),
              'عکس ذخیره شد',
            );
        }}
      />
      {p.hasPhoto ? (
        <>
          <button
            type="button"
            className="size-11 overflow-hidden rounded-lg border border-line"
            onClick={() => input.current?.click()}
            aria-label={`عوض کردن عکس ${p.name}`}
            disabled={busy}
          >
            <img
              src={`/api/online/products/${p.id}/photo?v=${version}`}
              alt=""
              className="size-full object-cover"
            />
          </button>
          <IconButton
            label={`حذف عکس ${p.name}`}
            disabled={busy}
            onClick={() => void run(() => api.del(`/online/products/${p.id}/photo`), 'عکس برداشته شد')}
          >
            <Trash2 className="size-4" />
          </IconButton>
        </>
      ) : (
        <IconButton label={`افزودن عکس ${p.name}`} disabled={busy} onClick={() => input.current?.click()}>
          <ImagePlus className="size-4.5" />
        </IconButton>
      )}
    </div>
  );
}

function DescriptionDialog({ product, onClose }: { product: OnlineProduct | null; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const save = useAction(
    () => api.put(`/online/products/${product!.id}`, { description: (text ?? '').trim() || null }),
    {
      success: 'توضیح ذخیره شد',
      onSuccess: () => {
        setText(null);
        onClose();
      },
    },
  );
  if (!product) return null;
  const value = text ?? product.description ?? '';
  return (
    <Dialog
      open
      onClose={() => {
        setText(null);
        onClose();
      }}
      busy={save.isPending}
      title={`توضیح ${product.name}`}
      description="چند کلمه که مشتری در صفحه کالا می‌خواند: جنس، طعم، اندازه، تاریخ تولید…"
      footer={
        <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
          ذخیره
        </Button>
      }
    >
      <Field label="توضیح" hint={`${fa(value.length)} از ${fa(1000)} حرف`}>
        {(id) => (
          <TextArea
            id={id}
            rows={5}
            maxLength={1000}
            value={value}
            onChange={(e) => setText(e.target.value)}
            data-autofocus
          />
        )}
      </Field>
    </Dialog>
  );
}
