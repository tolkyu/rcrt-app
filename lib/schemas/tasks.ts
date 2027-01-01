import { z } from 'zod';
import { PROBATION_ENDING_DAYS, TASK_LIST_CAP } from '../task-options';

const base = {
  applicationId: z.uuid(),
  candidateId: z.uuid(),
  candidateName: z.string().nullable(),
  vacancyId: z.uuid(),
  vacancyTitle: z.string(),
  source: z.literal('SYSTEM'),
};
const at = { at: z.iso.datetime() };

export const taskItemSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      ...at,
      kind: z.literal('BONUS_REQUEST'),
      source: z.literal('SYSTEM'),
      changeId: z.uuid(),
      targetName: z.string(),
      requestedByName: z.string(),
    }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('TL_DECISION'),
      overdue: z.boolean(),
      recruiterName: z.string().nullable(),
      recruiterSummary: z.string().nullable(),
    }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('TL_RECORDED'),
      outcome: z.enum(['ACCEPTED', 'DECLINED']),
      actorName: z.string().nullable(),
    }),
    z.strictObject({ ...base, ...at, kind: z.literal('START_SCREENING') }),
    z.strictObject({ ...base, ...at, kind: z.literal('CHOOSE_NEXT_TL') }),
    z.strictObject({ ...base, ...at, kind: z.literal('MENTION') }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('OFFER_ACCEPTED_ELSEWHERE'),
    }),
    z.strictObject({
      ...base,
      at: z.iso.datetime().nullable(),
      kind: z.literal('HAND_OVER'),
      meetMissing: z.boolean(),
    }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('TL_SILENT'),
      teamLeadName: z.string().nullable(),
    }),
    ...(
      [
        'SCHEDULE_INTERVIEW',
        'CONFIRM_TIME',
        'REVIEW_TIME',
        'POLYGRAPH_ASSIGN',
        'POLYGRAPH_SCHEDULE',
        'POLYGRAPH_UPLOAD',
        'POLYGRAPH_RESCHEDULE',
        'POLYGRAPH_REVIEW',
        'POLYGRAPH_AFTER_FAIL',
        'OFFER_CREATE',
        'OFFER_SEND',
        'OFFER_ANSWER',
        'OFFER_RENEW',
        'VACANCY_REOPEN',
        'VACANCY_FILLED_CHECK',
      ] as const
    ).map((kind) => z.strictObject({ ...base, ...at, kind: z.literal(kind) })),
    ...(
      [
        'ANSWER_RESCHEDULE',
        'MARK_ATTENDANCE',
        'ENTER_RESULT',
        'REPEAT_RESCHEDULE',
        'PROBATION_FIRST_DAY',
        'PROBATION_OVERDUE',
      ] as const
    ).map((kind) =>
      z.strictObject({
        ...base,
        ...at,
        kind: z.literal(kind),
        overdue: z.boolean(),
      }),
    ),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('PROBATION_ENDING'),
      daysLeft: z.number().int().min(0).max(PROBATION_ENDING_DAYS),
    }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('REAPPOINT'),
      noShowBy: z.enum(['CANDIDATE', 'TL']),
    }),
    z.strictObject({
      ...base,
      ...at,
      kind: z.literal('RESULT_RECORDED'),
      outcome: z.enum(['PASS', 'REJECT']),
      actorName: z.string().nullable(),
    }),
  ])
  .meta({ id: 'TaskItem' });
export type TaskItem = z.output<typeof taskItemSchema>;
export type TaskKind = TaskItem['kind'];

export const myTasksSchema = z
  .strictObject({
    items: z.array(taskItemSchema).max(TASK_LIST_CAP),
    total: z
      .number()
      .int()
      .min(0)
      .max(TASK_LIST_CAP)
      .meta({
        description: `Number of open tasks, capped at ${TASK_LIST_CAP}. Items are sorted overdue first, then oldest first.`,
      }),
  })
  .meta({ id: 'MyTasks' });
export type MyTasks = z.output<typeof myTasksSchema>;
