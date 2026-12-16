/**
 * Barcodes through a phone's camera. The browser's own detector (`BarcodeDetector`, Chrome on
 * Android) is used when it reads retail barcodes; elsewhere (iPhone, desktop browsers) ZXing compiled
 * to WebAssembly does, loaded only when the camera first opens and served from the app itself, so it
 * works without the internet. Live video needs a secure page (HTTPS or localhost); on a plain-HTTP
 * store address the phone takes a photo instead, which works everywhere.
 */
import { normalizeBarcode } from '#barcode/index.ts';

/** Retail and shelf-label codes: EAN/UPC on packs, Code 128 on the store's own labels, QR for good measure. */
const ZXING_FORMATS = ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128', 'Code39', 'ITF', 'QRCode'] as const;
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

type ZXing = typeof import('zxing-wasm/reader');
let zxing: Promise<ZXing> | null = null;

function loadZXing(): Promise<ZXing> {
  zxing ??= Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')])
    .then(([mod, wasm]) => {
      mod.prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) =>
            path.endsWith('.wasm') ? wasm.default : prefix + path,
        },
      });
      return mod;
    })
    .catch((e) => {
      zxing = null; // try again next time (a dropped connection while loading)
      throw e;
    });
  return zxing;
}

/** The code in a still image (a photo, or a video frame drawn on a canvas), or null. */
export async function decodeImage(image: Blob | ImageData): Promise<string | null> {
  const { readBarcodes } = await loadZXing();
  const found = await readBarcodes(image, {
    formats: [...ZXING_FORMATS],
    tryHarder: true,
    maxNumberOfSymbols: 1,
  });
  const text = found.find((r) => r.isValid)?.text;
  return text ? normalizeBarcode(text) : null;
}

type NativeDetector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
};

/** Reads one video frame at a time; null while nothing readable is in view. */
export type FrameReader = (video: HTMLVideoElement) => Promise<string | null>;

export async function frameReader(): Promise<FrameReader> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (Native)
    try {
      const supported = await Native.getSupportedFormats();
      if (supported.includes('ean_13')) {
        const detector = new Native({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) });
        return async (video) => {
          const raw = (await detector.detect(video))[0]?.rawValue;
          return raw ? normalizeBarcode(raw) : null;
        };
      }
    } catch {
      // fall through to ZXing
    }
  await loadZXing();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (video) => {
    if (!video.videoWidth) return null;
    // At most 960 px wide: plenty for a barcode filling the frame, and fast on a phone.
    const scale = Math.min(1, 960 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return decodeImage(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };
}

/** Whether this page may use the live camera at all. */
export const liveCameraPossible = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

/** The back camera, focused for close-up codes when the phone allows it. */
export async function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
}

/** Turns the phone's light on or off; false when the camera has none. */
export async function setTorch(stream: MediaStream, on: boolean): Promise<boolean> {
  const track = stream.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
  if (!track || !caps?.torch) return false;
  await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
  return true;
}

export function hasTorch(stream: MediaStream): boolean {
  const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
  return !!caps?.torch;
}

/** The same page on the server's HTTPS port, where the live camera works; null if it has none. */
export async function secureAddress(): Promise<string | null> {
  if (location.protocol === 'https:') return null;
  try {
    const health = (await (await fetch('/api/health')).json()) as { httpsPort?: number | null };
    if (!health.httpsPort) return null;
    return `https://${location.hostname}:${health.httpsPort}${location.pathname}${location.search}`;
  } catch {
    return null;
  }
}

/** A short beep and buzz: the phone says "got it" without the user looking. */
export function scanFeedback(sound = true) {
  navigator.vibrate?.(60);
  if (!sound) return;
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 1500;
    gain.gain.value = 0.08;
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.08);
    tone.onended = () => void audio.close();
  } catch {
    // no sound: fine
  }
}
