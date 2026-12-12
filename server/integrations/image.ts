import 'server-only';
import sharp from 'sharp';
import {
  PHOTO_MAX_EDGE,
  PHOTO_MAX_PIXELS,
  PHOTO_TYPES,
  type PhotoFormat,
} from '../../lib/photo-content';

export interface CleanPhoto {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

export async function reencodePhoto(
  input: Uint8Array,
  format: PhotoFormat,
): Promise<CleanPhoto | null> {
  try {
    const pipeline = sharp(input, {
      limitInputPixels: PHOTO_MAX_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({
        width: PHOTO_MAX_EDGE,
        height: PHOTO_MAX_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      });
    const encoded =
      format === 'jpeg'
        ? pipeline.jpeg({ quality: 85 })
        : format === 'png'
          ? pipeline.png({ compressionLevel: 9 })
          : pipeline.webp({ quality: 85 });
    return {
      bytes: new Uint8Array(await encoded.toBuffer()),
      mime: PHOTO_TYPES[format].mime,
    };
  } catch {
    return null;
  }
}
