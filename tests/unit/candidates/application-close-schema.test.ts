import { describe, expect, it } from 'vitest';
import {
  APPLICATION_CLOSE_COMMENT_MAX,
  applicationIdParamsSchema,
  rejectApplicationSchema,
  withdrawApplicationSchema,
} from '../../../lib/schemas/application';
import { EVENT_PAYLOADS } from '../../../server/events';

describe('reject and withdraw bodies [CAND-03-4, D113, Q-118]', () => {
  it('parses a reason code with the current version and keeps the comment optional', () => {
    expect(
      rejectApplicationSchema.parse({
        expectedVersion: 1,
        reasonCode: 'DUPLICATE',
      }),
    ).toEqual({ expectedVersion: 1, reasonCode: 'DUPLICATE' });
    expect(
      rejectApplicationSchema.parse({
        expectedVersion: 2,
        reasonCode: 'OTHER',
        comment: 'Рядок 1\r\nРядок 2',
      }),
    ).toEqual({
      expectedVersion: 2,
      reasonCode: 'OTHER',
      comment: 'Рядок 1\nРядок 2',
    });
  });

  it('drops an empty comment and refuses control characters and an overlong one', () => {
    expect(
      withdrawApplicationSchema.parse({ expectedVersion: 1, comment: '' }),
    ).toEqual({ expectedVersion: 1 });
    expect(
      withdrawApplicationSchema.safeParse({
        expectedVersion: 1,
        comment: 'a\u0007b',
      }).success,
    ).toBe(false);
    expect(
      withdrawApplicationSchema.safeParse({
        expectedVersion: 1,
        comment: 'ж'.repeat(APPLICATION_CLOSE_COMMENT_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      withdrawApplicationSchema.safeParse({
        expectedVersion: 1,
        comment: 'ж'.repeat(APPLICATION_CLOSE_COMMENT_MAX),
      }).success,
    ).toBe(true);
  });

  it.each([
    ['missing version', { reasonCode: 'DUPLICATE' }],
    ['zero version', { expectedVersion: 0, reasonCode: 'DUPLICATE' }],
    ['missing reason', { expectedVersion: 1 }],
    ['lower-case reason', { expectedVersion: 1, reasonCode: 'duplicate' }],
    ['client stage', { expectedVersion: 1, reasonCode: 'OTHER', stage: 'NEW' }],
  ])('refuses a reject body with %s', (_label, body) => {
    expect(rejectApplicationSchema.safeParse(body).success).toBe(false);
  });

  it('refuses a withdraw body with a reason code or without a version', () => {
    expect(
      withdrawApplicationSchema.safeParse({
        expectedVersion: 1,
        reasonCode: 'OTHER',
      }).success,
    ).toBe(false);
    expect(withdrawApplicationSchema.safeParse({}).success).toBe(false);
  });

  it('lower-cases the application id and refuses a malformed one', () => {
    const id = 'A3F1C2D4-0000-4000-8000-00000000ABCD';
    expect(applicationIdParamsSchema.parse({ applicationId: id })).toEqual({
      applicationId: id.toLowerCase(),
    });
    expect(
      applicationIdParamsSchema.safeParse({ applicationId: 'x' }).success,
    ).toBe(false);
  });
});

describe('application.stage_changed event payload [SEC-CORE-07]', () => {
  const schema = EVENT_PAYLOADS['application.stage_changed'];

  it('allows only stages and a reason code', () => {
    expect(
      schema.parse({ from: 'NEW', to: 'REJECTED', reasonCode: 'DUPLICATE' }),
    ).toEqual({ from: 'NEW', to: 'REJECTED', reasonCode: 'DUPLICATE' });
    expect(schema.parse({ from: 'NEW', to: 'WITHDRAWN' })).toEqual({
      from: 'NEW',
      to: 'WITHDRAWN',
    });
    expect(
      schema.safeParse({ from: 'NEW', to: 'REJECTED', comment: 'text' })
        .success,
    ).toBe(false);
    expect(schema.safeParse({ from: 'NEW', to: 'NEW' }).success).toBe(false);
    expect(schema.safeParse({ from: 'NEW', to: 'GONE' }).success).toBe(false);
  });
});
