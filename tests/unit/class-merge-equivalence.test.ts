import { readdirSync, readFileSync } from 'node:fs';
import { extendTailwindMerge } from 'tailwind-merge';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

const reference = extendTailwindMerge({
  extend: {
    classGroups: {
      z: [{ z: ['dialog', 'popover', 'toast'] }],
      'font-size': [
        { text: ['display-3xl', 'display-2xl', 'display-xl', 'heading-lg'] },
      ],
    },
  },
});

const sourceTokens = () => {
  const tokens = new Set<string>();
  const collect = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
      for (const token of node.text.split(/\s+/)) if (token) tokens.add(token);
    ts.forEachChild(node, collect);
  };
  for (const root of ['app', 'components', 'lib'])
    for (const entry of readdirSync(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
      if (entry.name === 'class-merge.ts') continue;
      const path = `${entry.parentPath}/${entry.name}`;
      collect(
        ts.createSourceFile(
          path,
          readFileSync(path, 'utf8'),
          ts.ScriptTarget.Latest,
        ),
      );
    }
  return [...tokens];
};

const withoutModifiers = (token: string) =>
  token.replace(/^(?:(?:\[[^\]]*\]|[^:[\]])*:)+/, '').replace(/^!|!$/g, '');

const mismatches = (pairs: Iterable<readonly string[]>) => {
  const found: string[] = [];
  for (const pair of pairs) {
    const input = pair.join(' ');
    const expected = reference(input);
    const actual = cn(input);
    if (actual !== expected && found.push(input) === 40) break;
  }
  return found;
};

describe('cn with the narrowed class group table', () => {
  const tokens = sourceTokens();
  const utilities = tokens.filter((token) => {
    const twice = `${token} ${token}`;
    return reference(twice) === token || cn(twice) === token;
  });
  const bases = [...new Set(utilities.map(withoutModifiers))];

  it('reads the utility corpus from the sources', () => {
    expect(bases.length).toBeGreaterThan(400);
  });

  it('classifies every source token as the full table does', () => {
    expect(mismatches(tokens.map((token) => [token, token]))).toEqual([]);
  });

  it('merges every ordered pair of base utilities as the full table does', () => {
    function* pairs() {
      for (const first of bases)
        for (const second of bases) yield [first, second];
    }
    expect(mismatches(pairs())).toEqual([]);
  }, 120_000);

  it('keeps variants, important and postfix modifiers equivalent', () => {
    const decorate = (base: string) => [
      base,
      `md:${base}`,
      `dark:hover:${base}`,
      `hover:dark:${base}`,
      `[&>*]:hover:${base}`,
      `hover:[&>*]:${base}`,
      `before:md:${base}`,
      `${base}!`,
      `!${base}`,
      `${base}/50`,
      `-${base}`,
    ];
    const sample = new Map<string, string>();
    for (const base of bases)
      sample.set(base.replace(/^-/, '').split('-', 1).join(), base);
    const decorated = [...sample.values()].flatMap(decorate);
    function* pairs() {
      for (const first of decorated)
        for (const second of decorated) yield [first, second];
    }
    expect(mismatches(pairs())).toEqual([]);
  }, 120_000);

  it('merges arbitrary values as the full table does', () => {
    const tokens = [
      ...['w-[10px]', 'w-2', 'h-[calc(100%-1px)]', 'h-4', 'p-[1px]', 'px-2'],
      ...['text-[12px]', 'text-sm', 'text-[#123456]', 'text-red-500'],
      ...['text-[color:var(--x)]', 'text-[length:var(--x)]'],
      ...['bg-[#123456]', 'bg-white', 'border-[3px]', 'border-2'],
      ...['border-[#123456]', 'border-border', 'rounded-[4px]', 'rounded-md'],
      ...['grid-cols-[1fr_auto]', 'grid-cols-2', 'z-[5]', 'z-dialog'],
    ];
    function* pairs() {
      for (const first of tokens)
        for (const second of tokens) yield [first, second];
    }
    expect(mismatches(pairs())).toEqual([]);
  });

  it('merges every class list written in the sources as the full table does', () => {
    const lists: string[] = [];
    for (let index = 0; index < utilities.length; index += 12) {
      const list = utilities.slice(index, index + 24);
      lists.push(list.join(' '), [...list].reverse().join(' '));
    }
    expect(mismatches(lists.map((list) => [list]))).toEqual([]);
  });
});
