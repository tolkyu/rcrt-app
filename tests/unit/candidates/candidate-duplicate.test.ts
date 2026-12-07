import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parseEmail,
  parseLinkedin,
  parsePhone,
  parseTelegram,
  type ContactKey,
} from '@/lib/candidate-contacts';
import type { RequestContext } from '@/server/context/request-context';
import { mapError } from '@/server/http/map-error';
import {
  duplicateConflict,
  findDuplicate,
  reserveDuplicateSlot,
} from '@/server/services/candidate-duplicate';

async function body(error: ReturnType<typeof duplicateConflict>) {
  const response = mapError(error, randomUUID());
  expect(response?.status).toBe(409);
  return (await response!.json()) as Record<string, unknown>;
}

describe('duplicate answer body [CAND-02, DG-11, N-10]', () => {
  it('carries the id only for a match the caller may read', async () => {
    const id = randomUUID();
    const visible = await body(
      duplicateConflict({ match: 'VISIBLE', candidateId: id }),
    );
    expect(Object.keys(visible).sort()).toEqual([
      'code',
      'details',
      'requestId',
      'status',
      'type',
    ]);
    expect(visible.code).toBe('DUPLICATE_CANDIDATE');
    expect(visible.details).toEqual({ match: 'VISIBLE', candidateId: id });
  });

  it('carries the match kind and nothing else for a hidden match', async () => {
    const hidden = await body(duplicateConflict({ match: 'HIDDEN' }));
    expect(Object.keys(hidden).sort()).toEqual([
      'code',
      'details',
      'requestId',
      'status',
      'type',
    ]);
    expect(hidden.details).toEqual({ match: 'HIDDEN' });
    const { requestId, ...rest } = hidden;
    expect(requestId).toEqual(expect.any(String));
    expect(JSON.stringify(rest)).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}|email|phone|telegram|linkedin|constraint|_uq/i,
    );
  });

  it('is the same for every caller of a hidden match', async () => {
    const [first, second] = await Promise.all([
      body(duplicateConflict({ match: 'HIDDEN' })),
      body(duplicateConflict({ match: 'HIDDEN' })),
    ]);
    expect({ ...first, requestId: null }).toEqual({
      ...second,
      requestId: null,
    });
  });
});

describe('spellings that hit the same dedupe key [CAND-02, STORY-CAND-02-1]', () => {
  const key = (parsed: ContactKey | null) => parsed?.key;
  it.each([
    [
      'email',
      parseEmail,
      ['Olena.Shevchuk@Example.com', ' olena.shevchuk@EXAMPLE.COM '],
    ],
    [
      'phone',
      parsePhone,
      [
        '+38 (067) 123-45-67',
        '067 123 45 67',
        '0671234567',
        '380671234567',
        '+380671234567',
        '0038 067 123 45 67',
      ],
    ],
    [
      'telegram',
      parseTelegram,
      [
        '@Olena_Sh',
        'olena_sh',
        't.me/Olena_Sh',
        'https://telegram.me/olena_sh/?start=1',
      ],
    ],
    [
      'linkedin',
      parseLinkedin,
      [
        'https://www.linkedin.com/in/Olena-Shevchuk/',
        'https://ua.linkedin.com/in/olena-shevchuk?x=1',
        'https://linkedin.com/in/OLENA-SHEVCHUK#top',
      ],
    ],
  ])('%s', (_name, parse, spellings) => {
    const keys = new Set(spellings.map((raw) => key(parse(raw))));
    expect(keys.size).toBe(1);
    expect(keys.has(undefined)).toBe(false);
  });

  it('keeps different people apart', () => {
    expect(key(parsePhone('067 123 45 67'))).not.toBe(
      key(parsePhone('067 123 45 68')),
    );
    expect(key(parseTelegram('@olena_sh'))).not.toBe(
      key(parseTelegram('@olena_sh2')),
    );
  });
});

describe('candidate without any contact key [CAND-02]', () => {
  const none = {
    emailNormalized: null,
    phoneE164: null,
    telegramNormalized: null,
    linkedinNormalized: null,
  };
  const untouched = new Proxy(
    {},
    {
      get: () => {
        throw new Error('the database must not be used');
      },
    },
  );
  const ctx = { db: untouched } as unknown as RequestContext;

  it('is not checked: no query', async () => {
    await expect(
      findDuplicate(ctx, untouched as RequestContext['db'], none),
    ).resolves.toBeNull();
  });

  it('reserves no slot of the daily cap', async () => {
    await expect(reserveDuplicateSlot(ctx, none)).resolves.toBeNull();
  });
});
