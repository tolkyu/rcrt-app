import { z } from 'zod';
import { CANDIDATE_EMAIL_TYPES } from '../interview-options';
import { expectedVersion } from './vacancy';

export const CANDIDATE_EMAIL_STATES = [
  'QUEUED',
  'SENT',
  'DELIVERED',
  'SENT_MANUALLY',
  'UNCERTAIN',
  'FAILED',
  'BOUNCED',
  'SKIPPED',
  'MANUAL_REQUIRED',
  'CANCELLED',
] as const;
export type CandidateEmailState = (typeof CANDIDATE_EMAIL_STATES)[number];

export const CANDIDATE_EMAIL_REASONS = [
  'NOT_CONFIGURED',
  'NO_EMAIL',
  'NO_CONSENT',
  'RECRUITER_INACTIVE',
  'VACANCY_ON_HOLD',
  'VACANCY_NOT_OPEN',
  'STALE',
  'EXPIRED',
  'GONE',
] as const;

export const candidateEmailParamsSchema = z.strictObject({
  applicationId: z.uuid(),
  deliveryId: z.uuid(),
});

export const candidateEmailSchema = z
  .strictObject({
    id: z.uuid(),
    interviewId: z.uuid(),
    type: z.enum(CANDIDATE_EMAIL_TYPES),
    state: z.enum(CANDIDATE_EMAIL_STATES),
    reason: z.enum(CANDIDATE_EMAIL_REASONS).nullable(),
    createdAt: z.iso.datetime(),
    sentAt: z.iso.datetime().nullable(),
    manualSentOn: z.iso.date().nullable(),
    manualBy: z.strictObject({ id: z.uuid(), fullName: z.string() }).nullable(),
    canResend: z.boolean(),
    resendBlockedBy: z.enum(CANDIDATE_EMAIL_REASONS).nullable(),
    canMarkSent: z.boolean(),
    markSentFrom: z.iso.date().nullable(),
  })
  .meta({ id: 'CandidateEmail' });
export type CandidateEmailDto = z.infer<typeof candidateEmailSchema>;

export const candidateEmailListSchema = z
  .strictObject({ items: z.array(candidateEmailSchema) })
  .meta({ id: 'CandidateEmailList' });
export type CandidateEmailList = z.infer<typeof candidateEmailListSchema>;

export const candidateEmailTextSchema = z
  .strictObject({ subject: z.string().nullable(), body: z.string() })
  .meta({ id: 'CandidateEmailText' });

export const cancellationTextSchema = z
  .strictObject({ text: z.string().nullable() })
  .meta({ id: 'CancellationText' });

export const markEmailSentSchema = z
  .strictObject({ expectedVersion, sentOn: z.iso.date() })
  .meta({ id: 'MarkCandidateEmailSent' });
export type MarkEmailSentInput = z.output<typeof markEmailSentSchema>;

export const resendEmailSchema = z
  .strictObject({ expectedVersion })
  .meta({ id: 'ResendCandidateEmail' });
export type ResendEmailInput = z.output<typeof resendEmailSchema>;
