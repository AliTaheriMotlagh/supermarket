/**
 * Barcode → SVG markup (string), usable in React (dangerouslySetInnerHTML), print views or files.
 * Valid EAN-13 codes render as EAN-13; anything else as Code 128.
 */
import { isValidGtin } from './index.ts';
import { code128Modules, ean13Modules } from './lib/symbologies.ts';

export type BarcodeKind = 'ean13' | 'code128';

export function barcodeModules(code: string): { kind: BarcodeKind; modules: string } {
  if (code.length === 13 && isValidGtin(code)) return { kind: 'ean13', modules: ean13Modules(code) };
  return { kind: 'code128', modules: code128Modules(code) };
}

export type BarcodeSvgOptions = {
  height?: number;
  moduleWidth?: number;
  quietZone?: number;
  showText?: boolean;
};

export function barcodeSvg(code: string, opts: BarcodeSvgOptions = {}): string {
  const { height = 50, moduleWidth = 2, quietZone = 10, showText = true } = opts;
  const { modules } = barcodeModules(code);
  const textHeight = showText ? 14 : 0;
  const width = modules.length + quietZone * 2;
  let bars = '';
  for (let i = 0; i < modules.length; ) {
    if (modules[i] === '1') {
      let j = i;
      while (modules[j] === '1') j++;
      bars += `M${i + quietZone} 0h${j - i}v${height}h${-(j - i)}z`;
      i = j;
    } else i++;
  }
  const text = showText
    ? `<text x="${width / 2}" y="${height + textHeight - 2}" text-anchor="middle" font-family="monospace" font-size="12">${escapeXml(code)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height + textHeight}" width="${width * moduleWidth}" height="${(height + textHeight) * moduleWidth}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${bars}" fill="#000"/>${text}</svg>`;
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]!);
