import { describe, expect, it } from 'vitest';
import {
  applicationSchema,
  createApplicationSchema,
} from '@/lib/schemas/application';
import { EVENT_PAYLOADS } from '@/server/events';

const candidateId = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const vacancyId = '1c9a7e44-52f0-4b6a-8e1d-0f3a9b7c2d11';
const issues = (input: unknown) => {
  const result = createApplicationSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('add candidate to vacancy contract [CAND-03-1, D142]', () => {
  it('accepts candidate and vacancy, lower-casing the ids', () => {
    expect(
      createApplicationSchema.parse({
        candidateId: candidateId.toUpperCase(),
        vacancyId,
      }),
    ).toEqual({ candidateId, vacancyId });
  });

  it('accepts an optional owner id', () => {
    const ownerId = '2d4f6b88-91a3-4c7e-b5d0-6a8e1f3c5b99';
    expect(
      createApplicationSchema.parse({ candidateId, vacancyId, ownerId }),
    ).toEqual({ candidateId, vacancyId, ownerId });
  });

  it('refuses a client-set stage, source, sourcer or any other key', () => {
    for (const extra of [
      { stage: 'POLYGRAPH' },
      { sourceType: 'ROUTED' },
      { sourcerId: candidateId },
      { positionId: vacancyId },
    ])
      expect(issues({ candidateId, vacancyId, ...extra })).toEqual([
        ':unrecognized_keys',
      ]);
  });

  it('refuses missing or malformed ids', () => {
    expect(issues({})).toEqual([
      'candidateId:invalid_type',
      'vacancyId:invalid_type',
    ]);
    expect(issues({ candidateId: 'x', vacancyId, ownerId: 'y' })).toEqual([
      'candidateId:invalid_format',
      'ownerId:invalid_format',
    ]);
  });

  it('describes the application with ids, stage and ISO instants only', () => {
    const now = '2026-11-20T09:00:00.000Z';
    const dto = {
      id: candidateId,
      candidateId,
      vacancyId,
      verticalId: candidateId,
      positionId: null,
      stage: 'NEW',
      ownerId: candidateId,
      sourcerId: candidateId,
      sourceType: 'DIRECT',
      version: 1,
      stageEnteredAt: now,
      createdAt: now,
    };
    expect(applicationSchema.parse(dto)).toEqual(dto);
    expect(
      applicationSchema.safeParse({ ...dto, fullName: 'Олена' }).success,
    ).toBe(false);
  });

  it('allows only ids and enums in the application.created event payload (SEC-CORE-07)', () => {
    const payload = {
      vacancyId,
      sourceType: 'DIRECT',
      ownerId: candidateId,
    };
    expect(EVENT_PAYLOADS['application.created'].parse(payload)).toEqual(
      payload,
    );
    expect(
      EVENT_PAYLOADS['application.created'].safeParse({
        ...payload,
        comment: 'x',
      }).success,
    ).toBe(false);
  });
});
