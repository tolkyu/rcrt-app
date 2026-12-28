import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const fontFile = (style: string) =>
  join(process.cwd(), 'server/integrations/pdf/fonts', `NotoSans-${style}.ttf`);

const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const;

type Coverage = (codePoint: number) => boolean;

function cmapSubtables(font: Buffer): number[] {
  const tables = font.readUInt16BE(4);
  for (let index = 0; index < tables; index++) {
    const record = 12 + index * 16;
    if (font.toString('latin1', record, record + 4) !== 'cmap') continue;
    const cmap = font.readUInt32BE(record + 8);
    return Array.from(
      { length: font.readUInt16BE(cmap + 2) },
      (_, entry) => cmap + font.readUInt32BE(cmap + 8 + entry * 8),
    );
  }
  return [];
}

function segmented(font: Buffer, table: number): Coverage {
  const size = font.readUInt16BE(table + 6);
  const ends = table + 14;
  const starts = ends + size + 2;
  const deltas = starts + size;
  const offsets = deltas + size;
  return (codePoint) => {
    for (let at = 0; at < size; at += 2) {
      if (codePoint > font.readUInt16BE(ends + at)) continue;
      const start = font.readUInt16BE(starts + at);
      if (codePoint < start) return false;
      const delta = font.readUInt16BE(deltas + at);
      const offset = font.readUInt16BE(offsets + at);
      const glyph = offset
        ? font.readUInt16BE(offsets + at + offset + 2 * (codePoint - start))
        : codePoint;
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

function grouped(font: Buffer, table: number): Coverage {
  const count = font.readUInt32BE(table + 12);
  return (codePoint) => {
    for (let index = 0; index < count; index++) {
      const group = table + 16 + index * 12;
      if (codePoint > font.readUInt32BE(group + 4)) continue;
      const start = font.readUInt32BE(group);
      return (
        codePoint >= start &&
        font.readUInt32BE(group + 8) + codePoint - start !== 0
      );
    }
    return false;
  };
}

function coverageOf(font: Buffer): Coverage {
  const subtables = cmapSubtables(font);
  const ofFormat = (format: number) =>
    subtables.find((table) => font.readUInt16BE(table) === format);
  const full = ofFormat(12);
  if (full !== undefined) return grouped(font, full);
  const basic = ofFormat(4);
  if (basic !== undefined) return segmented(font, basic);
  throw new Error('Offer letter font has no readable character map');
}

let loaded: Promise<Coverage[]> | undefined;
const loadCoverage = () =>
  (loaded ??= Promise.all(
    STYLES.map(async (style) => coverageOf(await readFile(fontFile(style)))),
  ).catch((error: unknown) => {
    loaded = undefined;
    throw error;
  }));

export async function findUnprintableCharacters(
  values: readonly string[],
): Promise<string[]> {
  const fonts = await loadCoverage();
  return [...new Set(values.join(''))].filter(
    (char) =>
      char !== '\n' && fonts.some((covers) => !covers(char.codePointAt(0)!)),
  );
}
