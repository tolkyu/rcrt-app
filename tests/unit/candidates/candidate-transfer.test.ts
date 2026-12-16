import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_TRANSFER_REASON_MAX,
  transferCandidateSchema,
} from '@/lib/schemas/candidate-transfer';
import { EVENT_PAYLOADS } from '@/server/events';

const VERTICAL = '80f8259e-9952-4cc8-a673-aab0d0f77919';
const OWNER = 'fd36a2f7-d372-43dd-ab39-96267b860eff';
const valid = {
  expectedVersion: 1,
  toVerticalId: VERTICAL,
  newOwnerId: OWNER,
  reason: 'Кандидат переходить до Крипто,\nде є відповідна вакансія',
};

const issues = (input: unknown) => {
  const result = transferCandidateSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('transfer a candidate contract [CAND-06, D50]', () => {
  it('keeps the line breaks of a valid body', () => {
    expect(transferCandidateSchema.parse(valid)).toEqual(valid);
  });

  it.each([
    ['expectedVersion', { ...valid, expectedVersion: undefined }],
    ['toVerticalId', { ...valid, toVerticalId: undefined }],
    ['newOwnerId', { ...valid, newOwnerId: undefined }],
    ['reason', { ...valid, reason: undefined }],
  ])('needs %s', (field, input) => {
    expect(issues(input)).toEqual([`${field}:invalid_type`]);
  });

  it('refuses ids that are not UUIDs, an empty or too long reason and an unknown key', () => {
    expect(issues({ ...valid, toVerticalId: 'crypto' })).toEqual([
      'toVerticalId:invalid_format',
    ]);
    expect(issues({ ...valid, newOwnerId: '1' })).toEqual([
      'newOwnerId:invalid_format',
    ]);
    expect(issues({ ...valid, reason: '   ' })).toEqual(['reason:too_small']);
    expect(
      issues({
        ...valid,
        reason: 'а'.repeat(CANDIDATE_TRANSFER_REASON_MAX + 1),
      }),
    ).toEqual(['reason:too_big']);
    expect(issues({ ...valid, ownerId: OWNER })).toEqual([
      ':unrecognized_keys',
    ]);
  });
});

describe('candidate.vertical_transferred payload [CAND-06, ADR-021]', () => {
  const payload = EVENT_PAYLOADS['candidate.vertical_transferred'];
  const data = {
    fromVerticalId: '642fca3c-ce33-4a80-a5e4-159390faf912',
    toVerticalId: VERTICAL,
    newOwnerId: OWNER,
  };

  it('accepts the three ids and nothing else', () => {
    expect(payload.parse(data)).toEqual(data);
    expect(() => payload.parse({ ...data, reason: 'x' })).toThrow();
  });

  it('refuses a transfer to the same vertical', () => {
    expect(() =>
      payload.parse({ ...data, fromVerticalId: VERTICAL }),
    ).toThrow();
  });
});
