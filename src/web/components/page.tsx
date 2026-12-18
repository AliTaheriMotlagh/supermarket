// Page furniture shared by the back-office screens.

import { ArrowRight, CopyPlus, Printer, Save } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Button } from '#ui/index.ts';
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
  id,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** An anchor for a link to this section (an index at the top of a long form). */
  id?: string;
}) {
  return (
    <section id={id} className="scroll-mt-24 rounded-xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/**
 * A form's save: one button for a record that exists; for a new one, also «ذخیره و بعدی», which saves
 * and opens an empty form for the next (Ctrl+Shift+S). Ctrl+S presses the main one.
 */
export function SaveButtons({
  creating,
  busy,
  save,
  label = 'ذخیره',
}: {
  creating: boolean;
  busy: boolean;
  /** `again`: open an empty form afterwards, whatever the user's usual choice. */
  save: (again: boolean) => void;
  label?: string;
}) {
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!creating) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.code === 'KeyS' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        saveRef.current(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [creating]);
  return (
    <>
      {creating && (
        <Button
          variant="secondary"
          icon={<CopyPlus className="size-4.5" />}
          disabled={busy}
          title="ذخیره و باز شدن فرم خالی برای بعدی (Ctrl+Shift+S)"
          onClick={() => save(true)}
        >
          ذخیره و بعدی
        </Button>
      )}
      <Button
        data-page-save
        icon={<Save className="size-4.5" />}
        loading={busy}
        title={`${label} (Ctrl+S)`}
        onClick={() => save(false)}
      >
        {label}
      </Button>
    </>
  );
}
