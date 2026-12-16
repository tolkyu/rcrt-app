import { PgDialect } from 'drizzle-orm/pg-core';
import { sql, type SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  POSSIBLE_DUPLICATE_LIMIT,
  possibleDuplicatesQuerySchema,
  possibleDuplicatesSchema,
} from '@/lib/schemas/candidate-possible-duplicate';
import {
  NAME_SIMILARITY_THRESHOLD,
  possibleDuplicateQuery,
} from '@/server/repositories/candidate-possible-duplicate';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { hasAnyGrant } from '@/server/authz/can';
import { candidateContactsWhere } from '@/server/authz/candidate-scope';
import { ROLE_COLUMNS, roleContext } from '../authz/fixtures';
import type { DbExecutor } from '@/server/db';
import * as schema from '@/server/db/schema';

const issues = (input: unknown) => {
  const result = possibleDuplicatesQuerySchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('possible-duplicates request contract [CAND-02-2, D143]', () => {
  it('normalises the contacts exactly as create does', () => {
    const parsed = possibleDuplicatesQuerySchema.parse({
      fullName: '  Олена   Шевчук ',
      phone: '050 123 45 67',
      email: 'Olena@Example.com',
      linkedinUrl: 'https://www.linkedin.com/in/Olena-Shevchuk',
    });
    expect(parsed.fullName).toBe('Олена Шевчук');
    expect(parsed.phone?.key).toBe('+380501234567');
    expect(parsed.email?.key).toBe('olena@example.com');
    expect(parsed.linkedinUrl?.key).toBe('linkedin.com/in/olena-shevchuk');
  });

  it('accepts the name alone and an optional candidate id', () => {
    expect(issues({ fullName: 'Олена' })).toEqual([]);
    expect(
      issues({
        fullName: 'Олена',
        candidateId: '2f6c1e0a-5d8b-4c7e-9a31-0b7d4e8f1a22',
      }),
    ).toEqual([]);
  });

  it.each([
    [{}, ['fullName:invalid_type']],
    [{ fullName: 'О' }, ['fullName:too_small']],
    [{ fullName: 'Олена', phone: '123' }, ['phone:custom']],
    [{ fullName: 'Олена', candidateId: 'x' }, ['candidateId:invalid_format']],
    [{ fullName: 'Олена', verticalId: 'x' }, [':unrecognized_keys']],
  ])('refuses %j', (input, expected) => {
    expect(issues(input)).toEqual(expected);
  });

  it('bounds the response to five items without contact fields', () => {
    const item = {
      id: '2f6c1e0a-5d8b-4c7e-9a31-0b7d4e8f1a22',
      fullName: 'Олена Шевчук',
      currentTitle: null,
      currentCompany: null,
      matchedOn: ['PHONE'],
    };
    expect(
      possibleDuplicatesSchema.safeParse({
        items: Array.from({ length: POSSIBLE_DUPLICATE_LIMIT }, () => item),
        exact: null,
      }).success,
    ).toBe(true);
    expect(
      possibleDuplicatesSchema.safeParse({
        items: Array.from({ length: POSSIBLE_DUPLICATE_LIMIT + 1 }, () => item),
        exact: null,
      }).success,
    ).toBe(false);
    expect(
      possibleDuplicatesSchema.safeParse({
        items: [{ ...item, matchedOn: [] }],
        exact: null,
      }).success,
    ).toBe(false);
    expect(
      possibleDuplicatesSchema.safeParse({
        items: [],
        exact: { match: 'VISIBLE', candidateId: item.id },
      }).success,
    ).toBe(true);
    expect(
      possibleDuplicatesSchema.safeParse({
        items: [],
        exact: { match: 'HIDDEN' },
      }).success,
    ).toBe(true);
    expect(
      possibleDuplicatesSchema.safeParse({
        items: [],
        exact: { match: 'VISIBLE' },
      }).success,
    ).toBe(false);
  });
});

describe('possible-duplicate query [D143, T-Z07]', () => {
  const db = drizzle(
    postgres('postgres://unused@127.0.0.1:1/unused', { max: 1 }),
    {
      schema,
    },
  ) as unknown as DbExecutor;
  const render = (keys: {
    phoneE164: string | null;
    emailNormalized: string | null;
    linkedinNormalized: string | null;
  }) =>
    new PgDialect().sqlToQuery(
      possibleDuplicateQuery(
        db,
        {
          foldedName: 'олена шевчук',
          keys,
          excludeId: null,
          readable: sql`readable_scope`,
          contacts: sql`contacts_scope`,
        },
        'extensions',
      ).getSQL(),
    );

  it('keeps the 0.6 threshold, the scopes and the schema-qualified trigram operator in the statement', () => {
    const { sql: text, params } = render({
      phoneE164: '+380501234567',
      emailNormalized: 'olena@example.com',
      linkedinNormalized: 'linkedin.com/in/olena-shevchuk',
    });
    expect(NAME_SIMILARITY_THRESHOLD).toBe(0.6);
    expect(text).toContain('readable_scope');
    expect(text).toContain('contacts_scope');
    expect(text).toContain('OPERATOR("extensions".%)');
    expect(text).toContain('"extensions".similarity(');
    expect(params).toContain(0.6);
    expect(params).toContain('1234567');
    expect(params).toContain('olena');
    expect(params).toContain('olena-shevchuk');
    expect(params).toContain(POSSIBLE_DUPLICATE_LIMIT);
  });

  it('has no key arm for a key that was not sent', () => {
    const { sql: text, params } = render({
      phoneE164: null,
      emailNormalized: null,
      linkedinNormalized: null,
    });
    expect(text).toContain('(false or false or false)');
    expect(text).not.toContain('distinct from');
    expect(params).not.toContain('1234567');
  });
});

describe('roles that may look up possible duplicates [D143, D20]', () => {
  const text = (where: SQL | null) =>
    new PgDialect().sqlToQuery(where ?? sql`null`).sql;

  it.each(ROLE_COLUMNS)(
    '%s holds contacts read whenever it holds a create grant',
    (role) => {
      const auth = roleContext(role);
      if (!hasAnyGrant(auth, 'candidate.create')) return;
      expect(hasAnyGrant(auth, 'candidate.read')).toBe(true);
      expect(candidateContactsWhere(auth)).not.toBeNull();
    },
  );

  it('gives the key signals the same row scope as the read scope for each creating role', () => {
    expect(text(candidateContactsWhere(roleContext('ADMIN')))).toBe('true');
    const head = text(candidateContactsWhere(roleContext('HEAD_RECRUITER')));
    expect(head).toContain('"vertical_id" in');
    expect(head).not.toContain('"sourcer_id"');
    const own = text(candidateContactsWhere(roleContext('RECRUITER')));
    expect(own).toContain('"sourcer_id"');
    expect(own).toContain('"owner_id"');
  });

  it.each(['HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)(
    '%s holds no create grant, so the route refuses it before the lookup',
    (role) => {
      expect(hasAnyGrant(roleContext(role), 'candidate.create')).toBe(false);
    },
  );
});
