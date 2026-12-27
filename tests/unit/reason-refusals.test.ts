import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { refusedTexts, takeRefused } from '@/lib/reason-refusals';

const refused = (status: number, path: string, code: string) =>
  new ApiError(status, 'VALIDATION_FAILED', [{ path, code }]);

describe('refused reason texts [D113]', () => {
  const body = { reason: 'Причина', applications: [{ comment: 'Текст' }] };

  it.each([
    ['a top field', 'body.reason', 'custom', { reason: 'Причина' }],
    [
      'a nested field',
      'body.applications.0.comment',
      'custom',
      { 'applications.0.comment': 'Текст' },
    ],
    ['a length issue', 'body.reason', 'too_big', {}],
    ['the whole body', 'body', 'invalid_chars', {}],
    ['a field that was not sent', 'body.comment', 'custom', {}],
  ])('maps %s', (_name, path, code, expected) => {
    expect(refusedTexts(refused(400, path, code), body)).toEqual(expected);
  });

  it('ignores other statuses and non-API errors', () => {
    expect(refusedTexts(refused(409, 'body.reason', 'custom'), body)).toEqual(
      {},
    );
    expect(refusedTexts(new TypeError('offline'), body)).toEqual({});
  });

  it('keeps only a present text', () => {
    const kept: string[] = [];
    expect(takeRefused(undefined, (value) => kept.push(value))).toBe(false);
    expect(takeRefused('a', (value) => kept.push(value))).toBe(true);
    expect(kept).toEqual(['a']);
  });
});
