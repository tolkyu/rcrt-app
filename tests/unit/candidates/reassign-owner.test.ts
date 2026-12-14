import { describe, expect, it } from 'vitest';
import {
  openApplicationsQuerySchema,
  reassignApplicationOwnersSchema,
} from '../../../lib/schemas/open-applications';
import {
  OPEN_APPLICATIONS_LIMIT,
  REASSIGN_REASON_MAX,
} from '../../../lib/user-constants';
import { reassignRefusal } from '../../../server/domain/pipeline/reassign-owner';
import { EVENT_PAYLOADS } from '../../../server/events';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';

const facts = {
  storedVersion: 2,
  expectedVersion: 2,
  stage: 'NEW',
  currentOwnerId: a,
  nextOwnerId: b,
};

describe('reassignRefusal [STORY-ROLE-06-2]', () => {
  it.each([
    [{}, null],
    [{ expectedVersion: 1 }, 'STALE_STATE'],
    [{ stage: 'REJECTED' }, 'INVALID_TRANSITION'],
    [{ stage: 'WITHDRAWN' }, 'INVALID_TRANSITION'],
    [{ stage: 'PROBATION_FAILED' }, 'INVALID_TRANSITION'],
    [{ stage: 'PROBATION_PASSED' }, 'INVALID_TRANSITION'],
    [{ stage: 'PROBATION' }, null],
    [{ nextOwnerId: a }, 'OWNER_UNCHANGED'],
  ])('%j gives %s', (change, expected) => {
    expect(reassignRefusal({ ...facts, ...change })).toBe(expected);
  });
});

const item = (index: number) => ({
  applicationId: `${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`,
  ownerId: b,
  expectedVersion: 1,
});

describe('reassign schemas [STORY-ROLE-06-2, SEC-CORE-07]', () => {
  const parse = (body: unknown) =>
    reassignApplicationOwnersSchema.safeParse(body).success;

  it.each([
    [{ reason: 'Звільнення', items: [item(1)] }, true],
    [{ reason: '  ', items: [item(1)] }, false],
    [{ reason: 'x'.repeat(REASSIGN_REASON_MAX + 1), items: [item(1)] }, false],
    [{ reason: 'ok', items: [] }, false],
    [{ reason: 'ok', items: [item(1), item(1)] }, false],
    [
      {
        reason: 'ok',
        items: Array.from({ length: OPEN_APPLICATIONS_LIMIT + 1 }, (_, i) =>
          item(i),
        ),
      },
      false,
    ],
    [{ reason: 'ok', items: [{ ...item(1), sourcerId: a }] }, false],
  ])('accepts only a strict, bounded body (%#)', (body, ok) => {
    expect(parse(body)).toBe(ok);
  });

  it('reads the kept verticals from a comma list and refuses junk', () => {
    expect(
      openApplicationsQuerySchema.parse({ keepVerticalIds: `${a},${b}` }),
    ).toEqual({ keepVerticalIds: [a, b] });
    expect(
      openApplicationsQuerySchema.safeParse({ keepVerticalIds: 'x' }).success,
    ).toBe(false);
  });

  it('keeps only ids in the event payload', () => {
    const schema = EVENT_PAYLOADS['application.owner_reassigned'];
    expect(schema.safeParse({ from: a, to: b }).success).toBe(true);
    expect(schema.safeParse({ from: a, to: b, reason: 'x' }).success).toBe(
      false,
    );
    expect(schema.safeParse({ from: a, to: a }).success).toBe(false);
  });
});
