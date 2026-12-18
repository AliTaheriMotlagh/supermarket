// «ترجیحات من»: how this user likes to work, kept on the server so it follows them to any device.
// Each choice is saved the moment it is picked.

import { useQueryClient } from '@tanstack/react-query';
import { CopyPlus, List, SquarePen } from 'lucide-react';
import { AFTER_CREATE, type AfterCreate, type Preferences } from '#contracts/preferences.ts';
import { ChoiceCards, Dialog, useFeedback } from '#ui/index.ts';
import { PREFERENCES, useWorkPreferences } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';

const AFTER_CREATE_HINT: Record<AfterCreate, string> = {
  list: 'فهرست را می‌بینید و پیامی با دکمه «باز کردن» می‌آید',
  open: 'همان شخص، کالا یا سند باز می‌ماند تا ادامه دهید',
  new: 'برای وارد کردن پشت سر هم: فرم خالی می‌شود',
};
const AFTER_CREATE_ICON = { list: <List />, open: <SquarePen />, new: <CopyPlus /> };

export function MyPreferences({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const work = useWorkPreferences();
  const set = async (afterCreate: AfterCreate) => {
    const before = qc.getQueryData<Preferences>([PREFERENCES, {}]);
    qc.setQueryData<Preferences>([PREFERENCES, {}], (p) => ({ ...p, work: { ...p?.work, afterCreate } }));
    try {
      await api.put(PREFERENCES, { work: { afterCreate } });
      toast('ذخیره شد');
    } catch (e) {
      qc.setQueryData([PREFERENCES, {}], before);
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="ترجیحات من"
      description="فقط برای شما و روی هر دستگاهی که وارد شوید"
    >
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">بعد از ثبت شخص، کالا یا سند جدید</h3>
        <ChoiceCards
          label="بعد از ثبت مورد جدید"
          columns={1}
          value={work?.afterCreate ?? 'list'}
          onChange={(v) => void set(v)}
          options={(Object.keys(AFTER_CREATE) as AfterCreate[]).map((k) => ({
            value: k,
            label: AFTER_CREATE[k],
            icon: AFTER_CREATE_ICON[k],
            description: AFTER_CREATE_HINT[k],
          }))}
        />
        <p className="text-xs text-ink-3">
          دکمه «ذخیره و بعدی» (Ctrl+Shift+S) همیشه فرم خالی برای بعدی باز می‌کند.
        </p>
      </section>
    </Dialog>
  );
}
