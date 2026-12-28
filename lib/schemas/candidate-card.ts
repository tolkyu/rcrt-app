import { FORCE_TARGETS } from '../force-move';
import { z } from 'zod';
import { HANDOVER_OFFERS } from '../routing-offers';
import { movedVacancyNumbersSchema } from './moved-vacancy';
import {
  APPLICATION_ACTIONS,
  BLOCK_REASONS,
  BLOCKED_ACTIONS,
  APPLICATION_SUB_STATES,
  STAGE_CHANGE_VIA,
  UNDO_WINDOWS,
  VACANCY_WARNINGS,
} from '../application-actions';
import {
  INTERVIEW_KINDS,
  INTERVIEW_RESULTS,
  INTERVIEW_STATUSES,
  PENDING_RESCHEDULE_STATUSES,
} from '../interview-options';
import {
  BARE_HISTORY_TYPES,
  CANDIDATE_HISTORY_PAGE_SIZE,
  HISTORY_FILTERS,
  OFFER_HISTORY_TYPES,
  POLYGRAPH_HISTORY_TYPES,
  PROBATION_HISTORY_TYPES,
  SHOWN_RESCHEDULE_OUTCOMES,
} from '../candidate-history';
import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '../candidate-options';
import { uuid } from './uuid';
import { probationFactsSchema } from './probation-history';
import { probationProgressSchema } from './probation-progress';
import { offerStateSchema } from './offer-state';
import { polygraphStepperSchema, polygraphReadSchema } from './polygraph-read';

export const candidateIdParamsSchema = z.object({ candidateId: uuid });

const CURSOR_TEXT = /^[A-Za-z0-9_-]{1,160}$/;
export const candidateHistoryQuerySchema = z
  .object({
    filter: z.enum(HISTORY_FILTERS).default('all'),
    cursor: z
      .string()
      .max(160)
      .refine((value) => CURSOR_TEXT.test(value), 'invalid_cursor')
      .optional()
      .meta({
        description:
          'Opaque, server-sealed `nextCursor`; valid only for the same candidate and filter. Anything else is a 400.',
      }),
  })
  .meta({ id: 'CandidateHistoryQuery' });
export type CandidateHistoryQuery = z.output<
  typeof candidateHistoryQuerySchema
>;

const participant = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});
const stage = z.enum(APPLICATION_STAGES);
const vacancyRef = z.object({
  id: z.uuid(),
  number: z.string().regex(/^V-\d{4,19}$/),
  title: z.string(),
});

export const applicationActionSchema = z
  .object({
    action: z.enum(APPLICATION_ACTIONS),
    to: stage,
    onBehalf: z.boolean().meta({
      description:
        'The Team Lead decision would be recorded on behalf of the Team Lead.',
    }),
    undoWindow: z.enum(UNDO_WINDOWS).nullable().meta({
      description:
        'Only for `UNDO_REJECT`: `5S` right after the decline, `7D` for the Head Recruiter.',
    }),
    losesAccess: z.boolean().optional().meta({
      description:
        'Only for `MOVE_BACK` on the card: the caller can no longer read this application after the move.',
    }),
  })
  .meta({ id: 'ApplicationAction' });

export const blockedActionSchema = z
  .object({
    action: z.enum(BLOCKED_ACTIONS),
    reason: z.enum(BLOCK_REASONS),
  })
  .meta({ id: 'BlockedApplicationAction' });

export const applicationScreeningSchema = z
  .object({ notes: z.string(), summary: z.string() })
  .meta({ id: 'ApplicationScreening' });

const rescheduleSlots = z.array(z.iso.datetime());

export const cardInterviewSchema = z
  .object({
    id: uuid.optional().meta({
      description:
        'Interview id for `GET /interviews/{interviewId}/ics`; only for a caller who may download that file.',
    }),
    status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
    scheduledAt: z.iso.datetime(),
    durationMinutes: z.number().int().positive(),
    meetUrl: z.string().nullable(),
    result: z.enum(INTERVIEW_RESULTS).nullable(),
    completedAt: z.iso.datetime().nullable().meta({
      description:
        'When the result was recorded; `null` without a result. Unlike `stageEnteredAt` it survives an undo.',
    }),
    recordedOnBehalf: z.boolean().meta({
      description:
        'The result was recorded by someone other than the Team Lead of that moment; `false` without a result.',
    }),
    reschedule: z
      .object({
        status: z.enum(PENDING_RESCHEDULE_STATUSES).meta({
          description:
            '`PENDING_RECRUITER`: the recruiting side must answer the Team Lead. `PENDING_TL`: the Team Lead must answer the counter-proposal.',
        }),
        slots: rescheduleSlots.optional().meta({
          description:
            'Times the Team Lead offered. Only for a caller who may manage the interview or request another time.',
        }),
        counterSlots: rescheduleSlots.nullable().optional().meta({
          description:
            'Times of the counter-proposal; same readers as `slots`.',
        }),
        comment: z.string().nullable().optional().meta({
          description:
            'Comment of the side that waits for the answer; only for a caller who must answer. `null` when purged.',
        }),
      })
      .nullable()
      .meta({ description: 'The open reschedule request, if any.' }),
    feedback: z.string().nullable().optional().meta({
      description:
        'Team Lead feedback of the recorded result. Readers of the screening notes only, never a later Team Lead; `null` when purged.',
    }),
  })
  .meta({ id: 'CandidateCardInterview' });

export const stageEntrySchema = z
  .object({
    stage,
    enteredAt: z.iso.datetime(),
    actor: participant.nullable().meta({
      description: '`null` for a move made by the system.',
    }),
  })
  .meta({ id: 'ApplicationStageEntry' });
export type StageEntry = z.infer<typeof stageEntrySchema>;

export const candidateCardApplicationSchema = z
  .object({
    polygraph: polygraphStepperSchema.optional(),
    offerState: offerStateSchema.optional(),
    id: z.uuid(),
    version: z.number().int().positive().meta({
      description:
        'Send it back as `expectedVersion` when closing the application.',
    }),
    canReject: z.boolean().meta({
      description:
        'The caller may reject this application now: NEW stage and a right to write it (D142, D158).',
    }),
    canWithdraw: z.boolean().meta({
      description:
        'The caller may record a withdrawal now: NEW stage and a right to write it (D142, D158).',
    }),
    canReactivate: z.boolean().meta({
      description:
        'The caller may return this application to work now: a REJECTED, WITHDRAWN or PROBATION_FAILED application with no active one in its position group; Admin, Head Recruiter of the vertical or the owner (ROUTE-11).',
    }),
    forceTargets: z.array(z.enum(FORCE_TARGETS)).optional().meta({
      description:
        'Stages the Admin may force the application to (PIPE-02); sent only to a holder of `application.force_move` when not empty',
    }),
    canManageInterview: z.boolean().meta({
      description:
        'The caller manages the interviews of this application: Admin, Head Recruiter of the vertical or the owning Recruiter. Never a sourcer only, Team Lead or HR.',
    }),
    offer: z.enum(HANDOVER_OFFERS).optional().meta({
      description:
        'Open offer to pass this rejected candidate to the next Team Lead. Present only for a caller who may act on it (`PICK_HEAD`: Admin and Head Recruiter) while the group is free.',
    }),
    stageEntries: z.array(stageEntrySchema).optional().meta({
      description:
        'Only on the candidate card: the latest entry into each passed and current stage of the stage bar, and into the closing stage (HIST-02, D281). A stage without a stored event is absent.',
    }),
    stage,
    subState: z.enum(APPLICATION_SUB_STATES).nullable().meta({
      description:
        'Only at `SUBMITTED_TO_TL`: `TL_PENDING` until the Team Lead decides, then `TL_ACCEPTED`.',
    }),
    onBehalf: z.boolean().meta({
      description:
        'The Team Lead decision was recorded by someone other than the Team Lead of the application.',
    }),
    decidedAt: z.iso.datetime().nullable().optional().meta({
      description:
        'When the Team Lead decision was recorded; `null` until then.',
    }),
    meetLinkStored: z.boolean().meta({
      description:
        'The screening already stores a Google Meet link, so the submit form need not ask for one (D179). The link itself is returned only as screeningMeetUrl.',
    }),
    actions: z.array(applicationActionSchema).meta({
      description:
        'Pipeline actions the caller may run on this application now, derived from the pipeline state machine (D179). Each one has its own endpoint.',
    }),
    blocked: z.array(blockedActionSchema).optional().meta({
      description:
        'Actions that would be offered if the vacancy or the owner allowed them, with the reason; computed by the same state machine as `actions`.',
    }),
    vacancyWarning: z.enum(VACANCY_WARNINGS).optional().meta({
      description:
        'The vacancy of an active application is on hold or cancelled; omitted otherwise.',
    }),
    screeningAt: z.iso.datetime().nullable().optional().meta({
      description:
        'Planned time of the screening call while the application is `IN_WORK`. Omitted for callers who may not read screening data.',
    }),
    screeningMeetUrl: z.string().optional().meta({
      description:
        'Google Meet link of the planned screening call while the application is `IN_WORK`. Present only for a caller who may manage the interview.',
    }),
    candidateNoShows: z.number().int().min(0).optional().meta({
      description:
        'How many Team Lead interviews the candidate did not come to, over all applications in the vertical of this application. Present only at `TL_INTERVIEW` for a caller who may manage the interview.',
    }),
    interviewAt: z.iso.datetime().nullable().optional().meta({
      description:
        'Start of the planned Team Lead interview while the application is `TL_INTERVIEW`; omitted when none is planned.',
    }),
    interview: cardInterviewSchema.optional().meta({
      description:
        'The latest Team Lead interview that was not cancelled; omitted when there is none.',
    }),
    overdue: z.boolean().optional().meta({
      description:
        'The Team Lead decision is still pending and its reminder day (Europe/Kyiv) has come.',
    }),
    verticalId: z.uuid().optional().meta({
      description: 'The vertical of the application.',
    }),
    teamLeadName: z.string().nullable().optional().meta({
      description:
        'Team Lead who will decide or interviews: the vacancy Team Lead at `IN_WORK`, the assigned one at `SUBMITTED_TO_TL` and `TL_INTERVIEW`; `null` otherwise.',
    }),
    screening: applicationScreeningSchema.nullable().optional().meta({
      description:
        'Screening notes and the Team Lead summary. Omitted for callers who may not read them; `null` when none is recorded or the data was purged (Q5).',
    }),
    reachedStage: stage.meta({
      description:
        'Furthest stage of the pipeline the application reached; drives the read-only stepper.',
    }),
    stageEnteredAt: z.iso.datetime(),
    closedAt: z.iso.datetime().nullable(),
    vacancy: vacancyRef,
    owner: participant,
    routedFromApplicationId: z.uuid().optional().meta({
      description:
        'Only when the earlier application of a routed chain is one the caller may open.',
    }),
    reactivatedFromApplicationId: z.uuid().optional().meta({
      description:
        'The closed application this one returned to work, only when the caller may open it.',
    }),
    chain: z
      .object({ fromName: z.string(), toName: z.string() })
      .optional()
      .meta({
        description:
          'Only on a routed application: the names of the Team Lead it was passed from and to. No other data of the earlier application.',
      }),
    passedOn: z.literal(true).optional().meta({
      description:
        'This rejected application was passed to the next Team Lead. Only for the owner, the Head Recruiter of the vertical and Admin.',
    }),
    probation: probationProgressSchema
      .optional()
      .meta({ description: 'Only at PROBATION.' }),
  })
  .meta({ id: 'CandidateCardApplication' });

export const candidateCardSchema = z
  .object({
    id: z.uuid(),
    publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
    fullName: z.string(),
    currentTitle: z.string().nullable(),
    currentCompany: z.string().nullable(),
    location: z.string().nullable(),
    linkedinUrl: z.string().nullable(),
    portfolioUrls: z.array(z.string()),
    tags: z.array(z.string()),
    sourceChannel: z.enum(CANDIDATE_SOURCE_CHANNELS).nullable(),
    expectedSalary: z
      .object({
        amountMinor: z.string().regex(/^(?:0|[1-9]\d{0,18})$/),
        currency: z.string().regex(/^[A-Z]{3}$/),
      })
      .nullable(),
    owner: participant,
    lastActivityAt: z.iso.datetime(),
    version: z.number().int().positive().meta({
      description:
        'Send it back as `expectedVersion` when editing the profile.',
    }),
    contacts: z
      .object({
        email: z.string().nullable(),
        phone: z.string().nullable(),
        telegram: z.string().nullable(),
      })
      .optional()
      .meta({
        description:
          'Omitted entirely for callers without the contacts grant on this candidate (Team Lead, a Recruiter through an application only).',
      }),
    status: z.enum(['ACTIVE', 'POOL']).optional().meta({
      description:
        'Omitted unless the caller sees the whole candidate (Admin, Head Recruiter, own Recruiter).',
    }),
    formerEmployee: z.boolean().optional().meta({
      description: 'Same visibility as `status`.',
    }),
    formerEmployeeLeftOn: z.iso.date().nullable().optional().meta({
      description:
        'Leave date of a former employee (D158); same visibility as `status`.',
    }),
    photoFileId: z.uuid().nullable().meta({
      description:
        'The current photo, or `null`. Mint a 60 s URL with `GET /files/{fileId}/url` (D57, D141).',
    }),
    canEdit: z.boolean().meta({
      description: 'The caller may edit this candidate (D159).',
    }),
    verticalId: z.uuid().meta({
      description:
        'The vertical of the candidate; the vacancy picker offers only its open vacancies.',
    }),
    canAddToVacancy: z.boolean().meta({
      description:
        'The caller may add this candidate to a vacancy (application.create in the candidate vertical, CAND-03).',
    }),
    canSubmitToPosition: z.boolean().meta({
      description:
        'The caller may submit this candidate to a position (application.create in the candidate vertical, candidate read and pool scope, ROUTE-02).',
    }),
    canDelete: z.boolean().meta({
      description: 'The caller may soft-delete this candidate (D65).',
    }),
    canTransfer: z.boolean().meta({
      description:
        'The caller may move this candidate to another vertical (CAND-06, D50, D144).',
    }),
    canSetFormerEmployee: z.boolean().meta({
      description:
        'The caller may mark this candidate as a former employee (D66).',
    }),
    canClearFormerEmployee: z.boolean().meta({
      description:
        'The flag is set and the caller may clear it: Admin at aal2 who is not a sourcer or owner (D66, DG-19).',
    }),
    canMerge: z.boolean().meta({
      description: 'The caller may merge this candidate (CAND-02, D143).',
    }),
    createdAt: z.iso.datetime().optional().meta({
      description:
        'Only with `canMerge`: the earlier-created record survives a merge (D156).',
    }),
    applications: z.array(candidateCardApplicationSchema).meta({
      description:
        'Only the applications the caller may open: open ones first, then newest stage change; at most 100.',
    }),
  })
  .meta({ id: 'CandidateCard' });
export type CandidateCard = z.infer<typeof candidateCardSchema>;
export type CandidateCardApplication = CandidateCard['applications'][number];

export const applicationDetailSchema = candidateCardApplicationSchema
  .extend({
    candidateId: z.uuid(),
    polygraphDetails: polygraphReadSchema.optional(),
  })
  .meta({ id: 'ApplicationDetail' });
export type ApplicationDetail = z.infer<typeof applicationDetailSchema>;

const eventBase = {
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  occurredAt: z.iso.datetime(),
  actor: participant.nullable().meta({ description: '`null` for the system.' }),
  applicationId: z.uuid().nullable(),
};
const fieldCode = z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/);

export const candidateHistoryEventSchema = z
  .discriminatedUnion('type', [
    z.object({
      ...eventBase,
      type: z.literal('application.created'),
      data: z
        .object({ sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']) })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.stage_changed'),
      data: z
        .object({
          from: stage,
          to: stage,
          reasonCode: z.string().max(60).optional(),
          via: z.enum(STAGE_CHANGE_VIA).optional(),
          onBehalf: z.boolean().optional(),
          window: z.enum(UNDO_WINDOWS).optional(),
        })
        .optional(),
      comment: z.string().optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.force_moved'),
      data: z.object({ from: stage, to: stage }).optional(),
      comment: z.string().optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(PROBATION_HISTORY_TYPES),
      data: probationFactsSchema.optional(),
      reason: z.string().optional(),
      comment: z.string().optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.scheduled'),
      data: z
        .object({
          kind: z.enum(INTERVIEW_KINDS),
          scheduledAt: z.iso.datetime().optional(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.completed'),
      data: z.object({ kind: z.literal('SCREENING') }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.updated'),
      data: z.object({ timeChanged: z.boolean() }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.result_recorded'),
      data: z
        .object({ result: z.enum(INTERVIEW_RESULTS), onBehalf: z.boolean() })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.reschedule_answered'),
      data: z.object({ outcome: z.enum(SHOWN_RESCHEDULE_OUTCOMES) }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('interview.no_show'),
      data: z.object({ who: z.enum(['CANDIDATE', 'TL']) }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.tl_accepted'),
      data: z.object({ onBehalf: z.boolean() }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.team_lead_changed'),
      data: z
        .object({ from: z.string().nullable(), to: z.string().nullable() })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.vacancy_changed'),
      data: movedVacancyNumbersSchema.optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('candidate.updated'),
      data: z
        .object({ fields: z.array(fieldCode).max(30) })
        .optional()
        .meta({
          description:
            'Field names only; values live in the Admin audit log (D139). Omitted when the stored payload is malformed.',
        }),
    }),
    z.object({
      ...eventBase,
      type: z.enum(['candidate.flag_set', 'candidate.flag_cleared']),
      data: z.object({ flag: z.literal('FORMER_EMPLOYEE') }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(['candidate.file_uploaded', 'candidate.file_removed']),
      data: z.object({ kind: z.string().regex(/^[A-Z_]{1,30}$/) }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(POLYGRAPH_HISTORY_TYPES),
      data: z
        .object({
          attemptNo: z.int().positive(),
          scheduledAt: z.iso.datetime().optional(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(OFFER_HISTORY_TYPES),
      data: z
        .object({
          versionNo: z.int().positive(),
          salaryOutsideRange: z.boolean().optional(),
        })
        .optional(),
    }),
    z.object({ ...eventBase, type: z.enum(BARE_HISTORY_TYPES) }),
  ])
  .meta({ id: 'CandidateHistoryEvent' });
export type CandidateHistoryEvent = z.infer<typeof candidateHistoryEventSchema>;

export const candidateHistoryPageSchema = z
  .object({
    items: z
      .array(candidateHistoryEventSchema)
      .max(CANDIDATE_HISTORY_PAGE_SIZE),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'CandidateHistoryPage' });
export type CandidateHistoryPage = z.infer<typeof candidateHistoryPageSchema>;
