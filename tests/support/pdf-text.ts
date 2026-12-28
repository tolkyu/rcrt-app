import { inflateSync } from 'node:zlib';

const reference = (source: string, key: string) =>
  new RegExp(`/${key} (\\d+) 0 R`).exec(source)?.[1];

function objects(pdf: Buffer) {
  const source = pdf.toString('latin1');
  return new Map(
    [...source.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)].map((match) => {
      const [dict = '', stream] = match[2]!.split(/\nstream\n/);
      const data = stream?.slice(0, stream.lastIndexOf('\nendstream'));
      return [
        match[1]!,
        {
          dict,
          text:
            data !== undefined && dict.includes('/FlateDecode')
              ? inflateSync(Buffer.from(data, 'latin1')).toString('latin1')
              : (data ?? ''),
        },
      ];
    }),
  );
}

function unicodeMap(cmap: string) {
  const map = new Map<number, string>();
  for (const [, first, list] of cmap.matchAll(
    /<([0-9a-f]{4})> <[0-9a-f]{4}> \[([^\]]*)\]/g,
  ))
    [...list!.matchAll(/<([0-9a-f ]+)>/g)].forEach(([, units], index) => {
      const codes = units!.replaceAll(' ', '').match(/.{4}/g)!;
      map.set(
        parseInt(first!, 16) + index,
        String.fromCharCode(...codes.map((code) => parseInt(code, 16))),
      );
    });
  return map;
}

export function readPdf(pdf: Buffer) {
  const all = objects(pdf);
  const get = (id: string | undefined) => all.get(id ?? '')!;
  const tree = [...all.values()].find(({ dict }) =>
    dict.includes('/Type /Pages'),
  )!;
  const kids = /\/Kids \[([^\]]*)\]/.exec(tree.dict)![1]!;
  const fonts = new Set<string>();
  let missingGlyphs = 0;
  const pages = [...kids.matchAll(/(\d+) 0 R/g)].map(([, id]) => {
    const page = get(id).dict;
    const resources = get(reference(page, 'Resources')).dict;
    let font = { name: '', map: new Map<number, string>() };
    let text = '';
    for (const [, key, hexes] of get(reference(page, 'Contents')).text.matchAll(
      /\/(F\d+) [\d.]+ Tf|\[([^\]]*)\] TJ/g,
    )) {
      if (key) {
        const dict = get(reference(resources, key)).dict;
        font = {
          name: /\/BaseFont \/(?:[A-Z]{6}\+)?([\w-]+)/.exec(dict)![1]!,
          map: unicodeMap(
            all.get(reference(dict, 'ToUnicode') ?? '')?.text ?? '',
          ),
        };
        continue;
      }
      fonts.add(font.name);
      for (const [, hex] of hexes!.matchAll(/<([0-9a-f]+)>/g))
        for (const code of hex!.match(/.{4}/g) ?? []) {
          const glyph = parseInt(code, 16);
          if (glyph === 0) missingGlyphs += 1;
          else text += font.map.get(glyph) ?? '';
        }
    }
    return text;
  });
  return {
    pages,
    text: pages.join(''),
    fonts,
    missingGlyphs,
    images: [...all.values()].filter(({ dict }) =>
      dict.includes('/Subtype /Image'),
    ).length,
  };
}
