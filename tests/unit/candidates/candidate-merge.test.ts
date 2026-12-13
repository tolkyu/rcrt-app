import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_MERGE_REASON_MAX,
  mergeCandidatesSchema,
} from '@/lib/schemas/candidate-merge';
import { candidateMergeWhere } from '@/server/authz/candidate-scope';
import { EVENT_PAYLOADS } from '@/server/events';
import { GAMBLING, roleContext } from '../authz/fixtures';

const TARGET = '4a0f5b0e-5c3e-4e6a-8f4d-2f6b0a1c9d11';
const valid = {
  intoCandidateId: TARGET,
  expectedVersion: 2,
  intoExpectedVersion: 5,
  reason: 'Той самий кандидат,\nдва профілі',
};
const issues = (input: unknown) => {
  const result = mergeCandidatesSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('merge candidates contract [CAND-02, D113, D143, D156]', () => {
  it('needs the target, both versions and a multi-line reason', () => {
    expect(mergeCandidatesSchema.parse(valid)).toEqual(valid);
    for (const key of Object.keys(valid))
      expect(
        issues({ ...valid, [key]: undefined }).length,
        key,
      ).toBeGreaterThan(0);
  });

  it('normalises line breaks in the reason and counts its length afterwards', () => {
    expect(
      mergeCandidatesSchema.parse({ ...valid, reason: 'а\r\nб' }).reason,
    ).toBe('а\nб');
    expect(
      issues({ ...valid, reason: 'я'.repeat(CANDIDATE_MERGE_REASON_MAX) }),
    ).toEqual([]);
    expect(
      issues({ ...valid, reason: 'я'.repeat(CANDIDATE_MERGE_REASON_MAX + 1) }),
    ).toEqual(['reason:too_big']);
  });

  it.each([
    ['an empty reason', { reason: '' }],
    ['a control character', { reason: 'a\u0000b' }],
    ['a target that is no uuid', { intoCandidateId: 'x' }],
    ['version 0', { expectedVersion: 0 }],
    ['a fractional target version', { intoExpectedVersion: 1.5 }],
    ['an unknown field', { extra: true }],
  ])('refuses %s', (_name, over) => {
    expect(issues({ ...valid, ...over })).not.toEqual([]);
  });
});

describe('candidate.merged event payload [ADR-021 §Events]', () => {
  it('carries only the other record id: the winner names the merged one, the loser names the target', () => {
    const schema = EVENT_PAYLOADS['candidate.merged'];
    expect(schema.parse({ mergedCandidateId: TARGET })).toEqual({
      mergedCandidateId: TARGET,
    });
    expect(schema.parse({ intoCandidateId: TARGET })).toEqual({
      intoCandidateId: TARGET,
    });
    for (const payload of [
      {},
      { mergedCandidateId: 'x' },
      { mergedCandidateId: TARGET, intoCandidateId: TARGET },
      { intoCandidateId: TARGET, reason: 'текст' },
    ])
      expect(schema.safeParse(payload).success).toBe(false);
  });
});

describe('candidate.merge scope [authz-matrix §candidate.merge]', () => {
  const dialect = new PgDialect();
  const merge = (role: Parameters<typeof roleContext>[0]) =>
    dialect.sqlToQuery(candidateMergeWhere(roleContext(role)));

  it('is the whole vertical for a Head Recruiter and everything for an Admin', () => {
    const head = merge('HEAD_RECRUITER');
    expect(head.sql).toContain('"vertical_id"');
    expect(head.params).toContain(GAMBLING);
    expect(merge('ADMIN').sql).toBe('true');
  });

  it.each(['RECRUITER', 'HEAD_HR', 'HR', 'TEAM_LEAD', 'FINANCE'] as const)(
    '%s has no merge scope',
    (role) => {
      expect(merge(role).sql).toBe('false');
    },
  );
});
