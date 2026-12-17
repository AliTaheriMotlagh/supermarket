// Page furniture shared by the back-office screens.

import { ArrowRight, Download, Printer } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { Button, useFeedback } from '#ui/index.ts';
import { api, type Query } from '../lib/api.ts';
import { type CsvCell, downloadCsv } from '../lib/csv.ts';
import { printDocument } from '../lib/desktop.ts';

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="-ms-1 mb-0.5 inline-flex min-h-8 items-center gap-1 rounded-lg ps-1 pe-2 text-sm text-ink-2 hover:bg-surface-2 hover:text-primary pointer-coarse:min-h-10"
    >
      <ArrowRight className="size-4" />
      {children}
    </Link>
  );
}

/** Filters in one row above the list they scope. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">{children}</div>;
}

/** Opens a print view in a new tab (it prints itself and can be reprinted from there). */
export function PrintButton({ href, children = 'چاپ' }: { href: string; children?: ReactNode }) {
  return (
    <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => printDocument(href)}>
      {children}
    </Button>
  );
}

/** Thin labelled block in a form. */
export function FormSection({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Downloads the rows as a CSV that Excel opens with Persian intact. */
export function ExportButton({ name, rows }: { name: string; rows: () => CsvCell[][] }) {
  return (
    <Button
      variant="secondary"
      icon={<Download className="size-4" />}
      onClick={() => downloadCsv(name, rows())}
    >
      خروجی اکسل
    </Button>
  );
}

/**
 * Downloads every row of a paged list (all pages, as filtered on screen) as a CSV. Its headings are
 * the ones «ورود از اکسل» reads, so a list can go out to Excel, be edited there and come back in.
 */
export function ExportAllButton<T>({
  name,
  path,
  query,
  header,
  row,
}: {
  name: string;
  path: string;
  query: Query;
  header: string[];
  row: (item: T) => CsvCell[];
}) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      icon={<Download className="size-4" />}
      onClick={async () => {
        setBusy(true);
        try {
          const all: T[] = [];
          for (let page = 1; ; page++) {
            const part = await api.get<{ rows: T[]; total: number }>(path, { ...query, page, pageSize: 500 });
            all.push(...part.rows);
            if (part.rows.length < 500 || all.length >= part.total) break;
          }
          downloadCsv(name, [header, ...all.map(row)]);
        } catch (e) {
          toast((e as Error).message, 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      خروجی اکسل
    </Button>
  );
}
