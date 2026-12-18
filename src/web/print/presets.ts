// Ready-made print layouts (نمونه‌های آماده): one tap sets the look, the paper and what shows, and
// leaves the store's own texts and pictures as they are. A layout that matches none reads «سفارشی».

import type { Settings } from '#contracts/settings.ts';

type Print = Settings['print'];

/** The choices a preset sets; texts (terms, the line under the name) and the pictures stay the store's. */
export type PresetValues = Omit<Print, 'terms' | 'receiptHeader' | 'logo' | 'stamp'>;

export type PrintPreset = { id: string; name: string; hint: string; values: PresetValues };

export const PRINT_PRESETS: PrintPreset[] = [
  {
    id: 'formal',
    name: 'رسمی',
    hint: 'جدول با خانه‌های کامل، همه مشخصات و جای امضا؛ مناسب فاکتور رسمی.',
    values: {
      template: 'classic',
      accent: 'black',
      headerAlign: 'side',
      paper: 'a4',
      textSize: 'normal',
      productCode: true,
      amountInWords: true,
      signatures: true,
      buyerBox: 'always',
      receiptBarcode: true,
      receiptProductCode: false,
      receiptCompact: false,
      receiptSavings: true,
      receiptPayments: true,
    },
  },
  {
    id: 'modern',
    name: 'مدرن',
    hint: 'سربرگ وسط‌چین با عنوان رنگی و سطرهای راه‌راه.',
    values: {
      template: 'modern',
      accent: 'blue',
      headerAlign: 'center',
      paper: 'a4',
      textSize: 'normal',
      productCode: true,
      amountInWords: true,
      signatures: true,
      buyerBox: 'known',
      receiptBarcode: true,
      receiptProductCode: false,
      receiptCompact: false,
      receiptSavings: true,
      receiptPayments: true,
    },
  },
  {
    id: 'simple',
    name: 'ساده',
    hint: 'خط‌های کم و فقط آنچه لازم است؛ خلوت و خوانا.',
    values: {
      template: 'minimal',
      accent: 'black',
      headerAlign: 'side',
      paper: 'a4',
      textSize: 'normal',
      productCode: false,
      amountInWords: false,
      signatures: false,
      buyerBox: 'known',
      receiptBarcode: true,
      receiptProductCode: false,
      receiptCompact: false,
      receiptSavings: true,
      receiptPayments: true,
    },
  },
  {
    id: 'compact',
    name: 'فشرده',
    hint: 'کاغذ A5، نوشته ریز و رسید یک‌خطی؛ کاغذ کمتر.',
    values: {
      template: 'minimal',
      accent: 'black',
      headerAlign: 'side',
      paper: 'a5',
      textSize: 'small',
      productCode: false,
      amountInWords: false,
      signatures: true,
      buyerBox: 'known',
      receiptBarcode: false,
      receiptProductCode: false,
      receiptCompact: true,
      receiptSavings: false,
      receiptPayments: true,
    },
  },
];

/** The preset the layout is exactly, or null when it has been changed by hand. */
export function matchPreset(print: Print): PrintPreset | null {
  return (
    PRINT_PRESETS.find((p) =>
      (Object.keys(p.values) as (keyof PresetValues)[]).every(
        // A classic document prints in black, so its colour is not part of the look.
        (k) => p.values[k] === print[k] || (k === 'accent' && print.template === 'classic'),
      ),
    ) ?? null
  );
}

export const applyPreset = (print: Print, preset: PrintPreset): Print => ({ ...print, ...preset.values });
