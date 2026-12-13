import sharp, { type Sharp } from 'sharp';
import { describe, expect, it } from 'vitest';
import { PHOTO_MAX_BYTES } from '../../../lib/photo-content';
import { reencodePhoto } from '../../../server/integrations/image';

const SECRET = 'SECRET-CAMERA-OWNER';
const tagged = { orientation: 6, exif: { IFD0: { Copyright: SECRET } } };
const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#336699' } });
const bytes = async (pipeline: Sharp) =>
  new Uint8Array(await pipeline.toBuffer());

describe('photo re-encoding [STORY-CAND-01-4, R-3, R-4]', () => {
  it('applies the orientation, drops the metadata and keeps the JPEG type', async () => {
    const clean = await reencodePhoto(
      await bytes(solid(200, 100).withMetadata(tagged).jpeg()),
      'jpeg',
    );
    expect(clean?.mime).toBe('image/jpeg');
    const meta = await sharp(clean!.bytes).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 100, height: 200 });
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(Buffer.from(clean!.bytes).includes(SECRET)).toBe(false);
  });

  it.each([
    ['png', 'image/png', () => solid(300, 200).png()],
    ['webp', 'image/webp', () => solid(300, 200).webp()],
  ] as const)('keeps the %s type', async (format, mime, make) => {
    const clean = await reencodePhoto(await bytes(make()), format);
    expect(clean?.mime).toBe(mime);
    expect((await sharp(clean!.bytes).metadata()).format).toBe(format);
  });

  it.each([
    [3000, 1500, 1024, 512],
    [1500, 3000, 512, 1024],
    [1025, 1025, 1024, 1024],
    [1024, 1024, 1024, 1024],
    [300, 200, 300, 200],
  ])('fits %ix%i into %ix%i without enlarging', async (w, h, outW, outH) => {
    const clean = await reencodePhoto(await bytes(solid(w, h).jpeg()), 'jpeg');
    const meta = await sharp(clean!.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([outW, outH]);
  });

  it('takes only the first frame of an animated WebP', async () => {
    const frames = await bytes(
      sharp(
        Buffer.concat([
          Buffer.alloc(60 * 40 * 3, 20),
          Buffer.alloc(60 * 40 * 3, 200),
        ]),
        { raw: { width: 60, height: 80, channels: 3, pageHeight: 40 } },
      ).webp(),
    );
    const clean = await reencodePhoto(frames, 'webp');
    const meta = await sharp(clean!.bytes).metadata();
    expect(meta.pages ?? 1).toBe(1);
  });

  it.each([
    ['a truncated header', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16])],
    ['random bytes', Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 251)],
    ['an empty input', new Uint8Array()],
  ])('refuses %s', async (_name, input) => {
    await expect(reencodePhoto(input, 'jpeg')).resolves.toBeNull();
  });

  const flat = (width: number, height: number) =>
    bytes(
      sharp({
        create: { width, height, channels: 3, background: '#000000' },
      }).png({ compressionLevel: 9 }),
    );

  it('refuses an image just over 40 megapixels', async () => {
    await expect(
      reencodePhoto(await flat(8001, 5000), 'png'),
    ).resolves.toBeNull();
  });

  it.each([5200, 7999, 8000])(
    'accepts a %ix5000 image up to 40 megapixels',
    async (width) => {
      const input = await flat(width, 5000);
      expect(input.byteLength).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
      const clean = await reencodePhoto(input, 'png');
      expect(clean?.mime).toBe('image/png');
      expect(clean).not.toBeNull();
      if (!clean) throw new Error('Supported photo was refused');
      const meta = await sharp(clean.bytes).metadata();
      expect(meta.width).toBeLessThanOrEqual(1024);
      expect(meta.height).toBeLessThanOrEqual(1024);
    },
  );
});
