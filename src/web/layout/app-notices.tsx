// Messages for things that happen outside a page's own buttons: a file saved (in the desktop app, with
// buttons to open it or show it in its folder), a file or a print that failed.
import { useEffect } from 'react';
import { useFeedback } from '#ui/index.ts';
import { desktop } from '../lib/desktop.ts';
import { FILE_FAILED, FILE_SAVED, type SavedFile } from '../lib/downloads.ts';

export function AppNotices() {
  const { toast } = useFeedback();
  useEffect(() => {
    const saved = (e: Event) => {
      const { name, path } = (e as CustomEvent<SavedFile>).detail;
      if (!path) {
        toast(`«${name}» در حال دریافت است؛ در پوشه دانلودهای مرورگر پیدایش می‌کنید.`, 'success', {
          title: 'فایل آماده شد',
        });
        return;
      }
      const open = (reveal: boolean) => () =>
        void desktop('open_download', { path, reveal }).catch((err: unknown) => toast(String(err), 'error'));
      toast(`«${name}» در پوشه Downloads ذخیره شد.`, 'success', {
        title: 'فایل ذخیره شد',
        actions: [
          { label: 'باز کردن', onClick: open(false) },
          { label: 'نمایش در پوشه', onClick: open(true) },
        ],
        duration: 9000,
      });
    };
    const failed = (e: Event) => {
      const { name, message } = (e as CustomEvent<{ name: string; message: string }>).detail;
      toast(message, 'error', { title: `«${name}» ذخیره نشد` });
    };
    const printFailed = (e: Event) =>
      toast(String((e as CustomEvent<string>).detail), 'error', { title: 'چاپ انجام نشد' });
    window.addEventListener(FILE_SAVED, saved);
    window.addEventListener(FILE_FAILED, failed);
    window.addEventListener('app:print-failed', printFailed);
    return () => {
      window.removeEventListener(FILE_SAVED, saved);
      window.removeEventListener(FILE_FAILED, failed);
      window.removeEventListener('app:print-failed', printFailed);
    };
  }, [toast]);
  return null;
}
