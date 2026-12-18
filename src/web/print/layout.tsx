// قالب چاپ: how the store wants its papers to look (settings.print) plus its logo and stamp, given to
// every print component through context. The print views take it from the server; the print settings
// page gives a draft, so its preview is the real components with the unsaved choices.

import { type CSSProperties, createContext, type ReactNode, useContext } from 'react';
import { DEFAULT_SETTINGS, type PrintAccent, type Settings } from '#contracts/settings.ts';
import { useSettings } from '../lib/hooks.ts';
import { imageUrl, useStoreImages } from '../lib/store-images.ts';

export type PrintLayout = Settings['print'] & { logoUrl: string | null; stampUrl: string | null };

const DEFAULT_LAYOUT: PrintLayout = { ...DEFAULT_SETTINGS.print, logoUrl: null, stampUrl: null };

const Layout = createContext<PrintLayout>(DEFAULT_LAYOUT);

export function PrintLayoutProvider({ layout, children }: { layout: PrintLayout; children: ReactNode }) {
  return <Layout.Provider value={layout}>{children}</Layout.Provider>;
}

export const usePrintLayout = () => useContext(Layout);

/** The saved layout with the uploaded pictures; null until both have loaded. */
export function useStorePrintLayout(): PrintLayout | null {
  const settings = useSettings();
  const images = useStoreImages();
  if (!settings || !images) return null;
  return {
    ...settings.print,
    logoUrl: settings.print.logo ? imageUrl('logo', images.logo) : null,
    stampUrl: settings.print.stamp ? imageUrl('stamp', images.stamp) : null,
  };
}

const TEXT_ZOOM: Record<PrintLayout['textSize'], number> = { small: 0.9, normal: 1, large: 1.12 };

/** A5 is A4 at 0.7 of its size: the same document, scaled to the smaller sheet. */
const PAPER: Record<PrintLayout['paper'], { widthMm: number; zoom: number; page: string }> = {
  a4: { widthMm: 210, zoom: 1, page: 'A4' },
  a5: { widthMm: 148, zoom: 0.72, page: 'A5' },
};

export const documentPage = (layout: PrintLayout) => PAPER[layout.paper].page;

/**
 * The scale of a sheet's contents, and the width it is laid out at so that, scaled, it fills the paper
 * exactly. Used as `style` with the class `w-(--sheet) print:w-auto`.
 */
export function sheetStyle(layout: PrintLayout, widthMm: number, zoom = 1): CSSProperties {
  const z = zoom * TEXT_ZOOM[layout.textSize];
  return { zoom: z, '--sheet': `${(widthMm / z).toFixed(2)}mm` } as CSSProperties;
}

export function documentStyle(layout: PrintLayout): CSSProperties {
  const paper = PAPER[layout.paper];
  return sheetStyle(layout, paper.widthMm, paper.zoom);
}

/** Ink colours dark enough to read on any printer, and grey enough to print in black and white. */
export const ACCENT_COLORS: Record<PrintAccent, { color: string; label: string }> = {
  blue: { color: '#1e40af', label: 'آبی' },
  green: { color: '#166534', label: 'سبز' },
  teal: { color: '#115e59', label: 'فیروزه‌ای' },
  red: { color: '#991b1b', label: 'زرشکی' },
  purple: { color: '#5b21b6', label: 'بنفش' },
  black: { color: '#111111', label: 'مشکی' },
};

/** The document's accent as `--accent`; a classic document stays black. */
export function accentStyle(layout: PrintLayout): CSSProperties {
  const color = layout.template === 'classic' ? '#000000' : ACCENT_COLORS[layout.accent].color;
  return { '--accent': color, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as CSSProperties;
}

/** The column every document table drops when the store hides product codes. */
export const PRODUCT_CODE = 'کد کالا';
