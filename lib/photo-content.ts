export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_MAX_PIXELS = 25_000_000;
export const PHOTO_MAX_EDGE = 1024;
export const PHOTO_SNIFF_BYTES = 12;
export const PHOTO_CACHE_SECONDS = 60;

export const PHOTO_TYPES = {
  jpeg: { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'] },
  png: { mime: 'image/png', extensions: ['png'] },
  webp: { mime: 'image/webp', extensions: ['webp'] },
} as const;
export type PhotoFormat = keyof typeof PHOTO_TYPES;

const FORMATS = Object.keys(PHOTO_TYPES) as PhotoFormat[];

export function photoFormatOfMime(mime: string): PhotoFormat | null {
  return FORMATS.find((format) => PHOTO_TYPES[format].mime === mime) ?? null;
}

export function photoFormatOfFilename(filename: string): PhotoFormat | null {
  const dot = filename.lastIndexOf('.');
  const extension = dot < 1 ? '' : filename.slice(dot + 1).toLowerCase();
  return (
    FORMATS.find((format) =>
      (PHOTO_TYPES[format].extensions as readonly string[]).includes(extension),
    ) ?? null
  );
}

const startsWith = (
  bytes: Uint8Array,
  signature: readonly number[],
  offset = 0,
) =>
  bytes.length >= offset + signature.length &&
  signature.every((value, index) => bytes[offset + index] === value);

export function sniffPhoto(head: Uint8Array): PhotoFormat | null {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return 'png';
  if (
    startsWith(head, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)
  )
    return 'webp';
  return null;
}
