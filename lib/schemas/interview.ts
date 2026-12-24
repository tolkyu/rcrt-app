import { z } from 'zod';
import {
  INTERVIEW_DURATION_DEFAULT,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  RESCHEDULE_SLOTS_MAX,
  RESCHEDULE_SLOTS_MIN,
} from '../interview-options';
import { meetUrl, scheduleInstant } from './application';
import { multilineReason, multilineText } from './reason';
import { expectedVersion } from './vacancy';

const FEEDBACK_MIN = 10;
const FEEDBACK_MAX = 2000;
const COMMENT_MAX = 500;

const feedback = multilineText(FEEDBACK_MAX).min(FEEDBACK_MIN);
const durationMinutes = z
  .number()
  .int()
  .min(INTERVIEW_DURATION_MIN)
  .max(INTERVIEW_DURATION_MAX);

export const scheduleTlInterviewSchema = z.strictObject({
  expectedVersion,
  scheduledAt: scheduleInstant,
  meetUrl,
  durationMinutes: durationMinutes.default(INTERVIEW_DURATION_DEFAULT),
});
export type ScheduleTlInterviewInput = z.output<
  typeof scheduleTlInterviewSchema
>;

export const interviewPassSchema = z.strictObject({
  expectedVersion,
  feedback,
});
export type InterviewPassInput = z.output<typeof interviewPassSchema>;

export const TL_INTERVIEW_REASON_CODES = [
  'TL_INTERVIEW_FAILED',
  'SALARY_MISMATCH',
  'OTHER',
] as const;

export const interviewRejectSchema = z.strictObject({
  expectedVersion,
  reasonCode: z.enum(TL_INTERVIEW_REASON_CODES),
  feedback,
});
export type InterviewRejectInput = z.output<typeof interviewRejectSchema>;

export const changeScreeningSchema = z
  .strictObject({
    expectedVersion,
    scheduledAt: scheduleInstant.optional(),
    meetUrl: meetUrl.optional(),
  })
  .refine(
    (body) => body.scheduledAt !== undefined || body.meetUrl !== undefined,
    { path: ['scheduledAt'] },
  );
export type ChangeScreeningInput = z.output<typeof changeScreeningSchema>;

export const interviewUpdateSchema = z
  .strictObject({
    expectedVersion,
    scheduledAt: scheduleInstant.optional(),
    meetUrl: meetUrl.optional(),
    durationMinutes: durationMinutes.optional(),
  })
  .refine(
    (body) =>
      body.scheduledAt !== undefined ||
      body.meetUrl !== undefined ||
      body.durationMinutes !== undefined,
    { path: ['scheduledAt'] },
  );
export type InterviewUpdateInput = z.output<typeof interviewUpdateSchema>;

export const interviewNoShowSchema = z.strictObject({
  expectedVersion,
  who: z.enum(['CANDIDATE', 'TL']),
});
export type InterviewNoShowInput = z.output<typeof interviewNoShowSchema>;

const slots = z
  .array(z.strictObject({ startsAt: scheduleInstant }))
  .min(RESCHEDULE_SLOTS_MIN)
  .max(RESCHEDULE_SLOTS_MAX)
  .refine(
    (items) =>
      new Set(items.map(({ startsAt }) => Date.parse(startsAt))).size ===
      items.length,
  );

export const rescheduleProposalSchema = z.strictObject({
  expectedVersion,
  slots,
  comment: multilineReason(COMMENT_MAX),
});
export type RescheduleProposalInput = z.output<typeof rescheduleProposalSchema>;

const slotIndex = z
  .number()
  .int()
  .min(0)
  .max(RESCHEDULE_SLOTS_MAX - 1);

export const rescheduleConfirmSchema = z.strictObject({
  expectedVersion,
  slotIndex,
  meetUrl: meetUrl.optional(),
});
export type RescheduleConfirmInput = z.output<typeof rescheduleConfirmSchema>;

export const rescheduleAcceptCounterSchema = z.strictObject({
  expectedVersion,
  slotIndex,
});
export type RescheduleAcceptCounterInput = z.output<
  typeof rescheduleAcceptCounterSchema
>;
