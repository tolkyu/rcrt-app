const encoder = new TextEncoder();

export interface ZipEntry {
  readonly name: string;
  readonly unpacked?: number;
}

export function buildZip(
  entries: readonly ZipEntry[],
  options: { comment?: Uint8Array } = {},
): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const local = new Uint8Array(30 + name.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(name, 30);
    const directory = new Uint8Array(46 + name.length);
    const view = new DataView(directory.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint32(24, entry.unpacked ?? 10, true);
    view.setUint16(28, name.length, true);
    view.setUint32(42, offset, true);
    directory.set(name, 46);
    parts.push(local);
    central.push(directory);
    offset += local.length;
  }
  const comment = options.comment ?? new Uint8Array();
  const directoryBytes = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22 + comment.length);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, entries.length, true);
  view.setUint16(10, entries.length, true);
  view.setUint32(12, directoryBytes, true);
  view.setUint32(16, offset, true);
  view.setUint16(20, comment.length, true);
  end.set(comment, 22);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const DOCX_ENTRIES: readonly ZipEntry[] = [
  { name: '[Content_Types].xml' },
  { name: '_rels/.rels' },
  { name: 'word/document.xml' },
];
