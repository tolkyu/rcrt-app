import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from '@asteasolutions/zod-to-openapi';
import { describe, expect, it } from 'vitest';
import {
  applicationBonusSchema,
  bonusPartListSchema,
} from '@/lib/schemas/bonus-parts';
import { BONUS_PART_SHARES } from '@/lib/bonus-options';

const require = createRequire(import.meta.url);
const newmanRequire = createRequire(require.resolve('newman/package.json'));
const runtimeRequire = createRequire(
  newmanRequire.resolve('postman-runtime/package.json'),
);
const sandboxRequire = createRequire(
  runtimeRequire.resolve('postman-sandbox/package.json'),
);
const chai: { expect: unknown } = sandboxRequire('chai');
const sdk: {
  Response: new (config: {
    stream: Buffer;
    header: { key: string; value: string }[];
  }) => {
    text(): string;
    stream: Buffer;
  };
} = newmanRequire('postman-collection');

const expectedShares = {
  anyOf: BONUS_PART_SHARES.map((value) => ({ type: 'number', enum: [value] })),
};

function shareDefinitions(value: unknown): unknown[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === 'share' ? [child] : shareDefinitions(child),
  );
}

describe('bonus API wire contracts [BONUS-13-2, BONUS-14]', () => {
  it.each([
    ['listBonusParts', bonusPartListSchema.shape.items.element.shape.share],
    [
      'getApplicationBonus',
      applicationBonusSchema.shape.parts.element.shape.share,
    ],
  ] as const)(
    '%s documents every allowed share and retains runtime validation',
    (_name, share) => {
      for (const value of BONUS_PART_SHARES)
        expect(share.parse(value)).toBe(value);
      for (const value of [0, 30.5, 50, '70', 101, null])
        expect(share.safeParse(value).success).toBe(false);
      const registry = new OpenAPIRegistry();
      registry.registerPath({
        method: 'get',
        path: '/share',
        responses: {
          200: {
            description: 'Share',
            content: {
              'application/json': { schema: share.meta({ id: 'BonusShare' }) },
            },
          },
        },
      });
      const document = new OpenApiGeneratorV31(
        registry.definitions,
      ).generateDocument({
        openapi: '3.1.0',
        info: { title: 'Bonus regression', version: '1' },
      });
      expect(document.components?.schemas?.BonusShare).toMatchObject(
        expectedShares,
      );
    },
  );
  it('keeps both generated OpenAPI bonus DTOs consistent with the numeric share contract', () => {
    const document: unknown = JSON.parse(
      readFileSync('openapi/openapi.json', 'utf8'),
    );
    const shares = shareDefinitions(document);
    expect(shares).toHaveLength(2);
    for (const share of shares) expect(share).toMatchObject(expectedShares);
  });
  it('runs the CSV assertion against actual Postman decoding and rejects missing or malformed raw BOM', () => {
    const source = readFileSync('tests/postman/tests/bonus-csv.js', 'utf8');
    const csv = '"Рекрутер";"Кандидат";"Номер кандидата"\r\n';
    const response = (prefix: number[]) =>
      new sdk.Response({
        stream: Buffer.concat([Buffer.from(prefix), Buffer.from(csv)]),
        header: [
          { key: 'Content-Type', value: 'text/csv; charset=utf-8' },
          {
            key: 'Content-Disposition',
            value: 'attachment; filename="bonuses-2026-12-31.csv"',
          },
        ],
      });
    const run = (value: ReturnType<typeof response>) =>
      runInNewContext(source, {
        pm: {
          response: value,
          expect: chai.expect,
          test: (_title: string, check: () => void) => check(),
        },
      });
    const valid = response([0xef, 0xbb, 0xbf]);
    expect(valid.text().charCodeAt(0)).toBe(34);
    expect([...valid.stream.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(() => run(valid)).not.toThrow();
    expect(() => run(response([]))).toThrow();
    expect(() => run(response([0xef, 0xbb, 0xbe]))).toThrow();
  });
});
