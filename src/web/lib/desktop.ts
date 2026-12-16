// The same web app runs in a browser and inside the desktop app (Tauri). In the desktop app, printing
// goes through the native webview (receipts print without a dialog on Windows) and the computer's
// mode can be changed.
type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };

const internals = () => (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

export const isDesktop = () => internals() !== undefined;

export function desktop<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const t = internals();
  if (!t) return Promise.reject(new Error('not in the desktop app'));
  return t.invoke(cmd, args) as Promise<T>;
}

/**
 * Prints a print view (e.g. `/print/sale/12`). `quiet`: the cashier stays on the register (a hidden
 * frame in the browser); otherwise the view opens where it can be reprinted (a new tab in the browser).
 */
export function printDocument(path: string, { quiet = false } = {}): void {
  if (isDesktop()) {
    void desktop('print_url', { url: new URL(path, location.origin).href, quiet });
    return;
  }
  if (!quiet) {
    window.open(path, '_blank', 'noopener');
    return;
  }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;inset-inline-start:-9999px;width:1px;height:1px;border:0';
  f.src = path;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60_000);
}

/** Called by a print view once its data is on screen. */
export function printNow(): void {
  if (isDesktop()) void desktop('print_ready');
  else window.print();
}
