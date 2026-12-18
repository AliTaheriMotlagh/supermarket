// Files the app hands to the person: Excel and CSV exports, sample files, backups. In the desktop app
// they are written to the Downloads folder by the app itself (a webview download of an in-page file
// could arrive empty on macOS, so Excel could not open it), then a message names the file and opens
// it or shows it in its folder. In a browser it is an ordinary download, with a message that it began.
import { desktop, isDesktop } from './desktop.ts';

export type FileToSave = { name: string; type: string; bytes: Uint8Array };

/** What a saved file reports, for the message (lib/downloads-notice.tsx). */
export type SavedFile = { name: string; path: string | null };
export const FILE_SAVED = 'app:file-saved';
export const FILE_FAILED = 'app:file-failed';

const announce = (type: string, detail: unknown) => window.dispatchEvent(new CustomEvent(type, { detail }));

export async function saveFile(file: FileToSave): Promise<void> {
  if (isDesktop()) {
    try {
      const path = await desktop<string>('save_download', file.bytes, {
        headers: { 'x-file-name': encodeURIComponent(file.name) },
      });
      announce(FILE_SAVED, { name: file.name, path } satisfies SavedFile);
      return;
    } catch (e) {
      // A desktop app older than this page (a register not yet updated) has no such command: it gets
      // the browser's download, as before.
      if (!/not found|unknown command|not allowed/i.test(String(e))) {
        announce(FILE_FAILED, { name: file.name, message: String(e) });
        return;
      }
    }
  }
  browserDownload(file);
  announce(FILE_SAVED, { name: file.name, path: null } satisfies SavedFile);
}

/** A download from the server (a backup): in the desktop app it is saved the same way. */
export async function saveUrl(url: string, fallbackName: string): Promise<void> {
  if (!isDesktop()) {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.append(a);
    a.click();
    a.remove();
    announce(FILE_SAVED, { name: fallbackName, path: null } satisfies SavedFile);
    return;
  }
  try {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`دریافت فایل ممکن نشد (${res.status})`);
    const name = fileNameOf(res.headers.get('content-disposition')) ?? fallbackName;
    await saveFile({
      name,
      type: res.headers.get('content-type') ?? 'application/octet-stream',
      bytes: new Uint8Array(await res.arrayBuffer()),
    });
  } catch (e) {
    announce(FILE_FAILED, { name: fallbackName, message: (e as Error).message });
  }
}

/** The file name a server gives in Content-Disposition (RFC 6266, the UTF-8 form first). */
export function fileNameOf(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1]!.trim());
    } catch {
      // fall through to the plain form
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/.exec(header);
  return plain ? plain[1]!.trim() : null;
}

function browserDownload(file: FileToSave) {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  // In the page, and the file kept long enough for a slow disk: some browsers read it after the click.
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
