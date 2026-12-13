import { describe, expect, it } from 'vitest';
import {
  PHOTO_MAX_BYTES,
  PHOTO_MAX_PIXELS,
  PHOTO_SNIFF_BYTES,
  PHOTO_TYPES,
  photoFormatOfFilename,
  photoFormatOfMime,
  sniffPhoto,
} from '../../../lib/photo-content';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const webp = (tag: string) =>
  Uint8Array.from([
    ...ascii('RIFF'),
    1,
    2,
    3,
    4,
    ...ascii(tag),
    ...ascii('VP8 '),
  ]);

describe('photo file rules [STORY-CAND-01-4, D57]', () => {
  it('caps a photo at 2 MiB and reads 12 signature bytes', () => {
    expect(PHOTO_MAX_BYTES).toBe(2_097_152);
    expect(PHOTO_MAX_PIXELS).toBe(40_000_000);
    expect(PHOTO_SNIFF_BYTES).toBe(12);
  });

  it.each([
    ['JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 0), 'jpeg'],
    [
      'PNG',
      bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0),
      'png',
    ],
    ['WebP', webp('WEBP'), 'webp'],
  ])('recognises %s by its first bytes', (_name, head, format) => {
    expect(sniffPhoto(head)).toBe(format);
  });

  it.each([
    ['GIF', ascii('GIF89a\u0001\u0000\u0001\u0000')],
    ['SVG', ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['PDF', ascii('%PDF-1.7\n')],
    ['HEIC', bytes(0, 0, 0, 0x18, ...ascii('ftypheic'))],
    ['a RIFF file that is not WebP', webp('WAVE')],
    ['a truncated PNG signature', bytes(0x89, 0x50, 0x4e, 0x47)],
    ['a truncated JPEG signature', bytes(0xff, 0xd8)],
    ['an empty file', bytes()],
  ])('does not take %s for a photo', (_name, head) => {
    expect(sniffPhoto(head)).toBeNull();
  });

  it.each([
    ['photo.jpg', 'jpeg'],
    ['photo.JPEG', 'jpeg'],
    ['Фото кандидата.png', 'png'],
    ['a.b.webp', 'webp'],
    ['photo.gif', null],
    ['photo.svg', null],
    ['photo.heic', null],
    ['photo', null],
    ['.jpg', null],
    ['photo.jpg.exe', null],
  ])('maps the name %s to %s', (name, format) => {
    expect(photoFormatOfFilename(name)).toBe(format);
  });

  it.each([
    ['image/jpeg', 'jpeg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/gif', null],
    ['image/svg+xml', null],
    ['IMAGE/JPEG', null],
    ['', null],
  ])('maps the type %s to %s', (mime, format) => {
    expect(photoFormatOfMime(mime)).toBe(format);
  });

  it('pairs every format with exactly one type', () => {
    expect(Object.values(PHOTO_TYPES).map(({ mime }) => mime)).toEqual([
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
  });
});
