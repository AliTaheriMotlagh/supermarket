// Printable barcode (EAN-13 when the code is one, otherwise Code 128), drawn by the shared barcode
// package. The SVG text is escaped there, so any code is safe to render.
import { barcodeSvg } from '#barcode/svg.ts';

export function Barcode({
  code,
  height = 40,
  moduleWidth = 1.4,
  showText = true,
  className,
}: {
  code: string;
  height?: number;
  moduleWidth?: number;
  showText?: boolean;
  className?: string;
}) {
  return (
    <span
      className={className}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: SVG built from bar widths and an escaped code
      dangerouslySetInnerHTML={{ __html: barcodeSvg(code, { height, moduleWidth, showText }) }}
    />
  );
}
