import { z } from 'zod';
import { APPLICATION_STAGES } from '../candidate-options';
import { ROUTING_WARNINGS } from '../routing-warnings';
import {
  INTERVIEW_DURATION_DEFAULT,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  MEET_URL_PATTERN,
} from '../interview-options';
import { multilineReason, multilineText } from './reason';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const acknowledgedWarnings = z
  .array(z.enum(ROUTING_WARNINGS))
  .max(ROUTING_WARNINGS.length)
  .optional()
  .meta({
    description:
      'Warnings the caller already confirmed: `TL_REJECTED_RECENTLY`, `ACTIVE_IN_OTHER_GROUP`',
  });

export const createApplicationSchema = z
  .object({
    candidateId: uuid,
    vacancyId: uuid,
    ownerId: uuid.optional().meta({
      description:
        'Responsible recruiter. Allowed only when the candidate has no eligible default owner (the sourcer, else the candidate owner); then it must be an active, activated Recruiter or Head Recruiter of the candidate vertical',
    }),
    acknowledged: acknowledgedWarnings,
  })
  .strict();
export type CreateApplicationInput = z.output<typeof createApplicationSchema>;

export const applicationOwnersSchema = z
  .object({
    items: z.array(z.object({ id: z.uuid(), fullName: z.string() }).strict()),
    defaultOwnerId: z.uuid().nullable(),
  })
  .strict();
export type ApplicationOwners = z.output<typeof applicationOwnersSchema>;

export const applicationSchema = z
  .object({
    id: z.uuid(),
    candidateId: z.uuid(),
    vacancyId: z.uuid(),
    verticalId: z.uuid(),
    positionId: z.uuid().nullable(),
    stage: z.enum(APPLICATION_STAGES),
    ownerId: z.uuid(),
    sourcerId: z.uuid(),
    sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']),
    version: z.number().int().positive(),
    stageEnteredAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type ApplicationDto = z.output<typeof applicationSchema>;

export const APPLICATION_CLOSE_COMMENT_MAX = 500;

export const rejectionReasonOptionSchema = z
  .object({
    code: z.string(),
    label: z.string(),
    requiresComment: z.boolean(),
  })
  .strict()
  .meta({ id: 'RejectionReasonOption' });
export type RejectionReasonOption = z.output<
  typeof rejectionReasonOptionSchema
>;

export const rejectionReasonOptionsSchema = z
  .object({ items: z.array(rejectionReasonOptionSchema) })
  .strict()
  .meta({ id: 'RejectionReasonOptions' });
export type RejectionReasonOptions = z.output<
  typeof rejectionReasonOptionsSchema
>;

const closeComment = multilineText(APPLICATION_CLOSE_COMMENT_MAX)
  .transform((value) => value || undefined)
  .optional();

export const applicationIdParamsSchema = z.object({ applicationId: uuid });

export const rejectApplicationSchema = z
  .object({
    expectedVersion,
    reasonCode: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .max(60)
      .meta({
        description:
          'Code of an active rejection reason (PRD §6.4). The code OTHER requires a comment (Q-118).',
      }),
    comment: closeComment.meta({
      description:
        'Free text of the decision (D113); kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'RejectApplication' });
export type RejectApplicationInput = z.output<typeof rejectApplicationSchema>;

export const withdrawApplicationSchema = z
  .object({
    expectedVersion,
    comment: closeComment.meta({
      description:
        'Free text of the withdrawal (D113); kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'WithdrawApplication' });
export type WithdrawApplicationInput = z.output<
  typeof withdrawApplicationSchema
>;

export const moveApplicationBackSchema = z
  .object({
    expectedVersion,
    comment: multilineReason(APPLICATION_CLOSE_COMMENT_MAX).meta({
      description:
        'Why the application goes back (T25); kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'MoveApplicationBack' });
export type MoveApplicationBackInput = z.output<
  typeof moveApplicationBackSchema
>;

export const REJECTION_REASON_AUDIENCES = [
  'RECRUITER',
  'TEAM_LEAD',
  'HR',
  'TL_INTERVIEW',
  'PROBATION_FAIL',
] as const;

export const rejectionReasonQuerySchema = z
  .object({
    audience: z.enum(REJECTION_REASON_AUDIENCES).optional().meta({
      description:
        'Who picks the reason. `RECRUITER` (default) needs the right to reject; `HR` (same list) needs the right to reject at polygraph; `TEAM_LEAD` needs the Team Lead decision right, also on behalf of the Team Lead; `TL_INTERVIEW` needs the right to record «Not pass» at the interview; `PROBATION_FAIL` needs the right to fail a probation.',
    }),
  })
  .strict()
  .meta({ id: 'RejectionReasonQuery' });
export type RejectionReasonQuery = z.output<typeof rejectionReasonQuerySchema>;

export const APPLICATION_SCREENING_TEXT_MAX = 2000;
export const APPLICATION_TL_SUMMARY_MAX = 500;

export const meetUrl = z
  .string()
  .trim()
  .regex(new RegExp(MEET_URL_PATTERN))
  .meta({
    description:
      'Google Meet link `https://meet.google.com/xxx-xxxx-xxx` (PIPE-04).',
  });

const withinScheduleYears = (value: string) => {
  const year = new Date(value).getUTCFullYear();
  return year >= 2000 && year <= 2100;
};

export const scheduleInstant = z.iso
  .datetime({ offset: true })
  .refine(withinScheduleYears);

export const startScreeningSchema = z
  .object({
    expectedVersion,
    scheduledAt: scheduleInstant.meta({
      description:
        'Date and time of the screening call (ISO 8601), years 2000 to 2100.',
    }),
    meetUrl: meetUrl.optional().meta({
      description: 'Optional here; required at the hand-over to the Team Lead.',
    }),
  })
  .strict()
  .meta({ id: 'StartScreening' });
export type StartScreeningInput = z.output<typeof startScreeningSchema>;

export const submitToTeamLeadSchema = z
  .object({
    expectedVersion,
    meetUrl: meetUrl.optional().meta({
      description:
        'Required unless the screening already stores a link (D179); a value here replaces the stored one.',
    }),
    screeningNotes: multilineReason(APPLICATION_SCREENING_TEXT_MAX).meta({
      description:
        'Screening notes; kept only in the purgeable side row of the event.',
    }),
    tlSummary: multilineReason(APPLICATION_TL_SUMMARY_MAX).meta({
      description:
        'Summary for the Team Lead; kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'SubmitToTeamLead' });
export type SubmitToTeamLeadInput = z.output<typeof submitToTeamLeadSchema>;

export const undoApplicationCloseSchema = z
  .object({ expectedVersion, comment: closeComment })
  .strict()
  .meta({ id: 'UndoApplicationClose' });
export type UndoApplicationCloseInput = z.output<
  typeof undoApplicationCloseSchema
>;

export const acceptByTeamLeadSchema = z
  .object({ expectedVersion })
  .strict()
  .meta({ id: 'AcceptByTeamLead' });
export type AcceptByTeamLeadInput = z.output<typeof acceptByTeamLeadSchema>;

export const declineByTeamLeadSchema = z
  .object({
    expectedVersion,
    reasonCode: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .max(60)
      .meta({
        description:
          'One of `TL_DECLINED_PROFILE`, `SALARY_MISMATCH`, `OTHER` (D194 Q4); `OTHER` requires a comment.',
      }),
    comment: closeComment.meta({
      description:
        'Free text of the decision; kept only in the purgeable side row of the event.',
    }),
  })
  .strict()
  .meta({ id: 'DeclineByTeamLead' });
export type DeclineByTeamLeadInput = z.output<typeof declineByTeamLeadSchema>;

export const durationMinutes = z
  .number()
  .int()
  .min(INTERVIEW_DURATION_MIN)
  .max(INTERVIEW_DURATION_MAX);

const forceMoveBase = {
  expectedVersion,
  comment: multilineReason(APPLICATION_CLOSE_COMMENT_MAX).meta({
    description:
      'Why the Admin skips stages (PIPE-02); kept only in the purgeable side row of the event.',
  }),
};

export const forceMoveApplicationSchema = z
  .discriminatedUnion('targetStage', [
    z.strictObject({
      ...forceMoveBase,
      targetStage: z.enum(APPLICATION_STAGES).exclude(['TL_INTERVIEW']),
    }),
    z.strictObject({
      ...forceMoveBase,
      targetStage: z.literal('TL_INTERVIEW'),
      scheduledAt: scheduleInstant,
      meetUrl,
      durationMinutes: durationMinutes.default(INTERVIEW_DURATION_DEFAULT),
    }),
  ])
  .meta({ id: 'ForceMoveApplication' });
export type ForceMoveApplicationInput = z.output<
  typeof forceMoveApplicationSchema
>;
