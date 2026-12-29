import { z } from 'zod';
import { BONUS_CHANGE_MODES } from '../bonus-options';
import { movedVacancyNumbersSchema } from './moved-vacancy';
import { probationFactsSchema } from './probation-history';
import { PROBATION_HISTORY_TYPES } from '../candidate-history';
import { APPLICATION_STAGES } from '../candidate-options';
import { VACANCY_PRIORITIES, VACANCY_STATUSES } from '../vacancy-filters';
import { VACANCY_HISTORY_PAGE_SIZE } from '../vacancy-history-types';
import { vacancyHistoryChangeSchema } from './vacancy-history';

export const vacancyHistoryQuerySchema = z
  .object({ cursor: z.string().min(1).max(200).optional() })
  .strict()
  .meta({ id: 'VacancyHistoryQuery' });
export type VacancyHistoryQuery = z.output<typeof vacancyHistoryQuerySchema>;

const eventBase = {
  id: z.string(),
  occurredAt: z.iso.datetime(),
  actor: z
    .object({ id: z.uuid(), fullName: z.string(), isActive: z.boolean() })
    .nullable(),
};
const candidate = z
  .object({ id: z.uuid(), applicationId: z.uuid(), fullName: z.string() })
  .nullable()
  .meta({
    description:
      'Null when the candidate is removed, merged away or not readable by the caller.',
  });
const userName = z.object({ user: z.string().nullable() });
const stage = z.enum(APPLICATION_STAGES);
const status = z.enum(VACANCY_STATUSES);
const priority = z.enum(VACANCY_PRIORITIES);
const bonusValue = z.object({
  override: z.boolean(),
  amountMinor: z.string().nullable(),
});

export const vacancyHistoryEventSchema = z
  .discriminatedUnion('type', [
    z.object({
      ...eventBase,
      type: z.enum(['vacancy.created', 'vacancy.deleted']),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.updated'),
      data: z
        .object({
          fields: z.array(z.string().max(40)).max(20),
          changes: z.array(vacancyHistoryChangeSchema).max(9).optional(),
          positions: z.record(z.string(), z.string()).optional(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.status_changed'),
      data: z
        .object({ from: status, to: status, reason: z.string().optional() })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.bonus_changed'),
      data: z
        .object({
          from: bonusValue,
          to: bonusValue,
          reason: z.string().optional(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('bonus.change_requested'),
      data: z
        .object({
          mode: z.enum(BONUS_CHANGE_MODES),
          amountMinor: z.string().nullable(),
          reason: z.string().optional(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('bonus.change_declined'),
      data: z.object({ reason: z.string() }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(['bonus.change_approved', 'bonus.change_withdrawn']),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.urgency_changed'),
      data: z.object({ from: priority, to: priority }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.priority_override_changed'),
      data: z
        .object({
          from: z.number().int().nullable(),
          to: z.number().int().nullable(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum([
        'vacancy.team_lead_assigned',
        'vacancy.recruiter_unassigned',
      ]),
      data: userName.optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.team_lead_changed'),
      data: z
        .object({
          from: z.string().nullable(),
          to: z.string().nullable(),
          removed: z.boolean(),
        })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('vacancy.recruiter_assigned'),
      data: userName
        .extend({ how: z.enum(['SELF', 'MANAGER', 'CREATOR']) })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.created'),
      candidate,
      data: z
        .object({ sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']) })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.stage_changed'),
      candidate,
      data: z
        .object({ from: stage, to: stage, noShow: z.literal(true).optional() })
        .optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.force_moved'),
      candidate,
      data: z.object({ from: stage, to: stage }).optional(),
    }),
    z.object({
      ...eventBase,
      type: z.enum(PROBATION_HISTORY_TYPES),
      candidate,
      data: probationFactsSchema.optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.vacancy_changed'),
      candidate,
      data: movedVacancyNumbersSchema.optional(),
    }),
    z.object({
      ...eventBase,
      type: z.literal('application.owner_reassigned'),
      candidate,
    }),
  ])
  .meta({ id: 'VacancyHistoryEvent' });
export type VacancyHistoryEvent = z.infer<typeof vacancyHistoryEventSchema>;

export const vacancyHistoryPageSchema = z
  .object({
    items: z.array(vacancyHistoryEventSchema).max(VACANCY_HISTORY_PAGE_SIZE),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'VacancyHistoryPage' });
export type VacancyHistoryPage = z.infer<typeof vacancyHistoryPageSchema>;
