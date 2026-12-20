export const CV_MAX_BYTES = 10 * 1024 * 1024;

export const CV_TYPES = {
  pdf: { mime: 'application/pdf', inline: true },
  doc: { mime: 'application/msword', inline: false },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    inline: false,
  },
} as const;
export type CvExtension = keyof typeof CV_TYPES;

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const ATTACHMENT_TYPES = {
  ...CV_TYPES,
  png: { mime: 'image/png', inline: false },
  jpg: { mime: 'image/jpeg', inline: false },
  jpeg: { mime: 'image/jpeg', inline: false },
} as const;
export type AttachmentExtension = keyof typeof ATTACHMENT_TYPES;

const ZIP_TAIL_BYTES = 65_557;
const ZIP_MAX_ENTRIES = 5000;
const ZIP_MAX_DIRECTORY_BYTES = 1_048_576;
const ZIP_MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP_ENTRY_SIGNATURE = 0x02014b50;
const ZIP_ENTRY_FIXED_BYTES = 46;
const DOCX_REQUIRED = ['[content_types].xml', 'word/document.xml'] as const;

function extensionIn<T extends object>(types: T, filename: string) {
  const dot = filename.lastIndexOf('.');
  const extension = dot < 1 ? '' : filename.slice(dot + 1).toLowerCase();
  return Object.hasOwn(types, extension) ? (extension as keyof T) : null;
}

export const cvExtension = (filename: string): CvExtension | null =>
  extensionIn(CV_TYPES, filename);

export const attachmentExtension = (
  filename: string,
): AttachmentExtension | null => extensionIn(ATTACHMENT_TYPES, filename);

export const downloadFilename = (filename: string) =>
  safeFilename(filename).replace(/["%;]/g, '');

export const fileStorageKey = (verticalId: string, fileId: string) =>
  `${verticalId}/${fileId}`;

export function safeFilename(filename: string): string {
  const cleaned = filename
    .replace(/[\p{Cc}\p{Cf}\\/]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(-200);
}

const startsWith = (bytes: Uint8Array, signature: readonly number[]) =>
  bytes.length >= signature.length &&
  signature.every((value, index) => bytes[index] === value);

export function sniffCv(head: Uint8Array): CvExtension | null {
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    return 'doc';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return 'docx';
  return null;
}

export function sniffAttachment(head: Uint8Array): AttachmentExtension | null {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return 'png';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpg';
  return sniffCv(head);
}

export const zipTailRange = (size: number) => ({
  start: Math.max(0, size - ZIP_TAIL_BYTES),
  end: size - 1,
});

export interface ZipDirectoryLocation {
  readonly offset: number;
  readonly bytes: number;
  readonly entries: number;
}

export function locateZipDirectory(
  tail: Uint8Array,
  tailStart: number,
  size: number,
): ZipDirectoryLocation | null {
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  for (let at = tail.length - 22; at >= 0; at -= 1) {
    if (view.getUint32(at, true) !== ZIP_END_SIGNATURE) continue;
    const entries = view.getUint16(at + 10, true);
    const bytes = view.getUint32(at + 12, true);
    const offset = view.getUint32(at + 16, true);
    const commentBytes = view.getUint16(at + 20, true);
    const valid =
      at + 22 + commentBytes === tail.length &&
      view.getUint16(at + 4, true) === 0 &&
      view.getUint16(at + 6, true) === 0 &&
      view.getUint16(at + 8, true) === entries &&
      entries > 0 &&
      entries <= ZIP_MAX_ENTRIES &&
      bytes > 0 &&
      bytes <= ZIP_MAX_DIRECTORY_BYTES &&
      offset + bytes <= tailStart + at &&
      offset + bytes <= size;
    return valid ? { offset, bytes, entries } : null;
  }
  return null;
}

export type DocxVerdict = 'OK' | 'MACRO' | 'INVALID';

export function judgeDocxDirectory(
  directory: Uint8Array,
  entries: number,
): DocxVerdict {
  const view = new DataView(
    directory.buffer,
    directory.byteOffset,
    directory.byteLength,
  );
  const names = new Set<string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let at = 0;
  let unpacked = 0;
  try {
    for (let index = 0; index < entries; index += 1) {
      if (
        at + ZIP_ENTRY_FIXED_BYTES > directory.length ||
        view.getUint32(at, true) !== ZIP_ENTRY_SIGNATURE
      )
        return 'INVALID';
      unpacked += view.getUint32(at + 24, true);
      const nameBytes = view.getUint16(at + 28, true);
      const extraBytes = view.getUint16(at + 30, true);
      const commentBytes = view.getUint16(at + 32, true);
      const next =
        at + ZIP_ENTRY_FIXED_BYTES + nameBytes + extraBytes + commentBytes;
      if (next > directory.length || unpacked > ZIP_MAX_UNPACKED_BYTES)
        return 'INVALID';
      names.add(
        decoder
          .decode(
            directory.subarray(
              at + ZIP_ENTRY_FIXED_BYTES,
              at + ZIP_ENTRY_FIXED_BYTES + nameBytes,
            ),
          )
          .toLowerCase(),
      );
      at = next;
    }
  } catch {
    return 'INVALID';
  }
  if ([...names].some((name) => name.endsWith('vbaproject.bin')))
    return 'MACRO';
  return DOCX_REQUIRED.every((name) => names.has(name)) ? 'OK' : 'INVALID';
}
