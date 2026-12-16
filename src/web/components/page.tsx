// Page furniture shared by the back-office screens.

import { ArrowRight, Download, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '#ui/index.ts';
import { type CsvCell, downloadCsv } from '../lib/csv.ts';
import { printDocument } from '../lib/desktop.ts';

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="mb-1 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-primary">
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
