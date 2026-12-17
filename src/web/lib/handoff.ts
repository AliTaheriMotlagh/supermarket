// Hands a file from one screen to the next without the server: the export dialog gives its workbook
// to the file viewer, and the viewer gives a file to the product or party import. Kept in this
// window's memory and taken once, so a reload or a later visit starts empty.

import type { Book } from './sheet.ts';

type Parcel = { to: 'viewer'; book: Book } | { to: 'import'; file: File };

let parcel: Parcel | null = null;

export function handOff(p: Parcel): void {
  parcel = p;
}

/** The workbook waiting for the viewer, if any (taken: a second call gets nothing). */
export function takeBook(): Book | null {
  if (parcel?.to !== 'viewer') return null;
  const { book } = parcel;
  parcel = null;
  return book;
}

/** The file waiting for an import, if any. */
export function takeFile(): File | null {
  if (parcel?.to !== 'import') return null;
  const { file } = parcel;
  parcel = null;
  return file;
}
