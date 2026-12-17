// A QR code drawn as one SVG path (crisp at any size, on screen and on paper), with the quiet border
// scanners need. Medium error correction: still reads from a scratched screen or a creased receipt.
import { encode } from 'uqr';

export function QrCode({
  value,
  size = 240,
  label,
  className,
}: {
  value: string;
  /** Width and height in CSS pixels. */
  size?: number;
  /** What the code is, for screen readers («پرداخت ۱۲۵ هزار تومان با QR»). */
  label: string;
  className?: string;
}) {
  const { data } = encode(value, { ecc: 'M', border: 2 });
  const n = data.length;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (data[y]![x]) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
