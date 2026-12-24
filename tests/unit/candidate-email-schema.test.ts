import { describe, expect, it } from 'vitest';
import {
  cancellationTextSchema,
  candidateEmailListSchema,
  candidateEmailSchema,
  candidateEmailTextSchema,
  markEmailSentSchema,
  resendEmailSchema,
} from '../../lib/schemas/candidate-email';

describe('candidate email contracts carry exactly these keys [PIPE-05]', () => {
  it.each([
    [
      'letter',
      candidateEmailSchema,
      [
        'id',
        'interviewId',
        'type',
        'state',
        'reason',
        'createdAt',
        'sentAt',
        'manualSentOn',
        'manualBy',
        'canResend',
        'resendBlockedBy',
        'canMarkSent',
        'markSentFrom',
      ],
    ],
    ['list', candidateEmailListSchema, ['items']],
    ['ready text', candidateEmailTextSchema, ['subject', 'body']],
    ['cancellation text', cancellationTextSchema, ['text']],
    ['mark body', markEmailSentSchema, ['expectedVersion', 'sentOn']],
    ['resend body', resendEmailSchema, ['expectedVersion']],
  ])('%s', (_name, schema, keys) => {
    expect(Object.keys(schema.shape)).toEqual(keys);
    expect(schema.safeParse({ extra: 1 }).error?.issues).toContainEqual(
      expect.objectContaining({ code: 'unrecognized_keys', keys: ['extra'] }),
    );
  });
});
