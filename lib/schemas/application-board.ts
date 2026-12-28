import { z } from 'zod';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
} from '../candidate-options';
import { BOARD_COUNT_CAP, BOARD_PAGE_SIZE } from '../application-board-options';
import { blockedActionSchema } from './candidate-card';
import { offerStateSchema } from './offer-state';
import { polygraphStepperSchema } from './polygraph-read';
import { probationProgressSchema } from './probation-progress';
import { BOARD_ACTIONS } from '../application-actions';
import {
  INTERVIEW_STATUSES,
  PENDING_RESCHEDULE_STATUSES,
} from '../interview-options';

export { BOARD_COUNT_CAP, BOARD_PAGE_SIZE };
export const boardStageSchema = z.enum(ACTIVE_APPLICATION_STAGES);
export const boardQuerySchema = z.strictObject({
  verticalId: z.uuid(),
  vacancyId: z.uuid().optional(),
  mine: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export const boardColumnQuerySchema = boardQuerySchema.extend({
  cursor: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,160}$/)
    .optional(),
});
export type BoardQuery = z.output<typeof boardQuerySchema>;
export type BoardColumnQuery = z.output<typeof boardColumnQuerySchema>;
export type BoardStage = z.output<typeof boardStageSchema>;

const person = z.strictObject({ id: z.uuid(), fullName: z.string() });
export const boardCardSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  stage: boardStageSchema,
  candidate: z.strictObject({
    id: z.uuid(),
    fullName: z.string().nullable(),
    initials: z.string(),
  }),
  vacancy: z.strictObject({
    id: z.uuid(),
    number: z.string().regex(/^[1-9]\d*$/),
    title: z.string(),
  }),
  owner: person,
  stageEnteredAt: z.iso.datetime(),
  tlDecision: z.enum(['PENDING', 'ACCEPTED']).nullable(),
  isOwner: z.boolean(),
  teamLeadName: z.string().nullable(),
  screeningAt: z.iso.datetime().nullable(),
  interview: z
    .strictObject({
      status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
      scheduledAt: z.iso.datetime(),
      reschedule: z.enum(PENDING_RESCHEDULE_STATUSES).nullable(),
    })
    .nullable(),
  polygraph: polygraphStepperSchema.nullable(),
  offerState: offerStateSchema.nullable(),
  blocked: z.array(blockedActionSchema),
  actions: z.array(
    z.strictObject({
      action: z.enum(BOARD_ACTIONS),
      to: z.enum(APPLICATION_STAGES),
      onBehalf: z.boolean(),
    }),
  ),
  probation: probationProgressSchema.optional(),
});
export const boardColumnSchema = z.strictObject({
  stage: boardStageSchema,
  count: z.number().int().min(0).max(BOARD_COUNT_CAP),
  countCapped: z.boolean(),
  items: z.array(boardCardSchema).max(BOARD_PAGE_SIZE),
  nextCursor: z.string().nullable(),
});
export const applicationBoardSchema = z.strictObject({
  columns: z.array(boardColumnSchema).length(ACTIVE_APPLICATION_STAGES.length),
});
export type BoardCard = z.output<typeof boardCardSchema>;
export type BoardColumn = z.output<typeof boardColumnSchema>;
export type ApplicationBoard = z.output<typeof applicationBoardSchema>;
