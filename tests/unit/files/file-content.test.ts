import { describe, expect, it } from 'vitest';
import {
  CV_MAX_BYTES,
  CV_TYPES,
  cvExtension,
  fileStorageKey,
  downloadFilename,
  judgeDocxDirectory,
  locateZipDirectory,
  safeFilename,
  sniffCv,
  zipTailRange,
} from '../../../lib/file-content';
import { buildZip, DOCX_ENTRIES } from '../../support/zip-fixture';

function inspect(zip: Uint8Array) {
  const range = zipTailRange(zip.length);
  const location = locateZipDirectory(
    zip.slice(range.start, range.end + 1),
    range.start,
    zip.length,
  );
  if (!location) return 'NO_DIRECTORY';
  return judgeDocxDirectory(
    zip.slice(location.offset, location.offset + location.bytes),
    location.entries,
  );
}

describe('CV file rules [CAND-01-3, D158]', () => {
  it('limits CVs to 10 MiB', () => {
    expect(CV_MAX_BYTES).toBe(10_485_760);
  });

  it.each([
    ['Shevchuk_CV.pdf', 'pdf'],
    ['Резюме.PDF', 'pdf'],
    ['cv.final.Doc', 'doc'],
    ['cv.docx', 'docx'],
  ])('accepts the extension of %s', (name, extension) => {
    expect(cvExtension(name)).toBe(extension);
  });

  it.each([
    'macro.docm',
    'macro.dotm',
    'cv.pdf.exe',
    'cv',
    'cv.',
    '.pdf',
    'cv.txt',
    'constructor',
    'cv.__proto__',
  ])('refuses %s', (name) => {
    expect(cvExtension(name)).toBeNull();
  });

  it('keeps each extension tied to one MIME type and only PDF inline', () => {
    expect(
      Object.fromEntries(
        Object.entries(CV_TYPES).map(([key, value]) => [key, value.inline]),
      ),
    ).toEqual({ pdf: true, doc: false, docx: false });
    expect(new Set(Object.values(CV_TYPES).map((type) => type.mime)).size).toBe(
      3,
    );
  });
});

describe('file names and storage keys [T-F06]', () => {
  it('builds the key from ids only, without the file name', () => {
    expect(fileStorageKey('v-1', 'f-1')).toBe('v-1/f-1');
  });

  it('removes path separators, control and bidi characters', () => {
    expect(safeFilename('..\\..//etc/passwd.pdf')).toBe('....etcpasswd.pdf');
    expect(safeFilename('cv\u0000\r\n.pdf')).toBe('cv.pdf');
    expect(safeFilename('cv‮fdp.exe')).toBe('cvfdp.exe');
  });

  it('collapses spaces and keeps the end of a long name so the extension survives', () => {
    expect(safeFilename('  My   CV .pdf ')).toBe('My CV .pdf');
    const long = safeFilename(`${'а'.repeat(400)}.docx`);
    expect(long).toHaveLength(200);
    expect(long.endsWith('.docx')).toBe(true);
  });

  it('strips quotes, semicolons and percent signs from a download name', () => {
    expect(downloadFilename('a";b%22c.pdf')).toBe('ab22c.pdf');
    expect(downloadFilename('";%')).toBe('');
  });

  it('returns nothing for a name made only of removed characters', () => {
    expect(safeFilename('///\\\\')).toBe('');
  });
});

describe('magic bytes [DG-12]', () => {
  const bytes = (...values: number[]) => Uint8Array.from(values);

  it('recognises PDF, DOC and DOCX signatures', () => {
    expect(sniffCv(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31))).toBe('pdf');
    expect(sniffCv(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1))).toBe(
      'doc',
    );
    expect(sniffCv(bytes(0x50, 0x4b, 0x03, 0x04, 0x14))).toBe('docx');
  });

  it.each([
    ['empty', bytes()],
    ['text', new TextEncoder().encode('<html><script>')],
    ['PDF without the dash', bytes(0x25, 0x50, 0x44, 0x46, 0x31)],
    ['PE executable', bytes(0x4d, 0x5a, 0x90, 0x00)],
    ['truncated OLE', bytes(0xd0, 0xcf, 0x11, 0xe0)],
    ['empty zip', bytes(0x50, 0x4b, 0x05, 0x06)],
    ['PNG', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
  ])('refuses %s', (_name, head) => {
    expect(sniffCv(head)).toBeNull();
  });
});

describe('DOCX structure and macros [DG-12, SEC-TC-28]', () => {
  it('accepts a document with its two mandatory parts', () => {
    expect(inspect(buildZip(DOCX_ENTRIES))).toBe('OK');
  });

  it('matches part names case-insensitively', () => {
    expect(
      inspect(
        buildZip([
          { name: '[content_types].XML' },
          { name: 'Word/Document.xml' },
        ]),
      ),
    ).toBe('OK');
  });

  it.each(['word/vbaProject.bin', 'WORD/VBAPROJECT.BIN', 'x/y/vbaProject.bin'])(
    'refuses a macro project %s',
    (name) => {
      expect(inspect(buildZip([...DOCX_ENTRIES, { name }]))).toBe('MACRO');
    },
  );

  it('refuses a zip that is not a document', () => {
    expect(inspect(buildZip([{ name: 'readme.txt' }]))).toBe('INVALID');
    expect(
      inspect(
        buildZip([
          { name: '[Content_Types].xml' },
          { name: 'xl/workbook.xml' },
        ]),
      ),
    ).toBe('INVALID');
  });

  it('refuses a zip bomb by declared unpacked size', () => {
    expect(
      inspect(
        buildZip([
          ...DOCX_ENTRIES,
          { name: 'word/media/big.bin', unpacked: 150 * 1024 * 1024 },
          { name: 'word/media/big2.bin', unpacked: 150 * 1024 * 1024 },
        ]),
      ),
    ).toBe('INVALID');
  });

  it('refuses a zip with too many entries', () => {
    const many = Array.from({ length: 5001 }, (_, index) => ({
      name: `word/media/${index}.png`,
    }));
    expect(inspect(buildZip([...DOCX_ENTRIES, ...many]))).toBe('NO_DIRECTORY');
  });

  it('finds no directory in bytes without an end record', () => {
    expect(inspect(new TextEncoder().encode('PK\u0003\u0004 not a zip'))).toBe(
      'NO_DIRECTORY',
    );
  });

  it('refuses a decoy end record placed in the comment', () => {
    const decoy = buildZip([{ name: 'a' }]);
    expect(inspect(buildZip(DOCX_ENTRIES, { comment: decoy }))).toBe('INVALID');
  });

  it('refuses a directory that points past the file', () => {
    const zip = buildZip(DOCX_ENTRIES);
    new DataView(zip.buffer).setUint32(zip.length - 6, 0xffff_0000, true);
    expect(inspect(zip)).toBe('NO_DIRECTORY');
  });

  it('refuses a damaged directory entry', () => {
    const zip = buildZip(DOCX_ENTRIES);
    const location = locateZipDirectory(zip, 0, zip.length)!;
    zip[location.offset] = 0;
    expect(
      judgeDocxDirectory(
        zip.slice(location.offset, location.offset + location.bytes),
        location.entries,
      ),
    ).toBe('INVALID');
  });

  it('refuses names that are not valid UTF-8', () => {
    const zip = buildZip([{ name: 'aaaa' }, ...DOCX_ENTRIES]);
    const location = locateZipDirectory(zip, 0, zip.length)!;
    zip[location.offset + 46] = 0xff;
    expect(
      judgeDocxDirectory(
        zip.slice(location.offset, location.offset + location.bytes),
        location.entries,
      ),
    ).toBe('INVALID');
  });

  it('reads at most the last 64 KiB plus the end record', () => {
    expect(zipTailRange(100)).toEqual({ start: 0, end: 99 });
    expect(zipTailRange(1_000_000)).toEqual({ start: 934_443, end: 999_999 });
  });
});
