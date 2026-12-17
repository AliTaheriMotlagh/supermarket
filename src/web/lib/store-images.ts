// The store's logo and stamp: their URLs (versioned, so a new picture shows at once), and a picture
// from the computer made small enough to store (at most 600 px across, PNG to keep its transparency,
// WebP when a photo is still too big).

import { MAX_STORE_IMAGE_BYTES, type StoreImageKind, type StoreImages } from '#contracts/settings.ts';
import { useApi } from './hooks.ts';

export const useStoreImages = () =>
  useApi<StoreImages>('/settings/images', undefined, { staleTime: 5 * 60_000 }).data;

export const imageUrl = (kind: StoreImageKind, version: string | null | undefined): string | null =>
  version ? `/api/settings/images/${kind}?v=${encodeURIComponent(version)}` : null;

const MAX_SIDE = 600;

/** A picture the browser can draw, shrunk and re-encoded; refuses anything else in Persian. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type)) throw new Error('یک تصویر PNG یا JPG انتخاب کنید');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('این تصویر باز نشد؛ تصویر دیگری انتخاب کنید');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  for (const [type, quality] of [
    ['image/png', undefined],
    ['image/webp', 0.9],
    ['image/webp', 0.75],
    ['image/jpeg', 0.7],
  ] as const) {
    const out = await encode(type, quality);
    if (out && out.size <= MAX_STORE_IMAGE_BYTES && out.type === type) return out;
  }
  throw new Error('این تصویر بیش از اندازه بزرگ است؛ تصویر ساده‌تری انتخاب کنید');
}
