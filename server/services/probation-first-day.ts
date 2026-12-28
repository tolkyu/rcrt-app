import { randomUUID } from 'node:crypto';
import type { ApplicationDto } from '../../lib/schemas/application';
import type { ConfirmFirstDayInput } from '../../lib/schemas/probation-first-day';
import { writeAudit } from '../audit';
import type { RequestContext } from '../context/request-context';
import { PROBATION_TRANSITIONS } from '../domain/pipeline/transitions';
import { appendEvent } from '../events';
import { insertProbations } from '../repositories/probation';
import { addressees } from './shared/addressees';
import { writeApplicationRecord } from './shared/application-record-write';
import { plannedFirstDayWrite } from './shared/first-day-plan';
import { fillIfFull } from './shared/vacancy-fill';

export const confirmFirstDay = (
  ctx: RequestContext,
  applicationId: string,
  body: ConfirmFirstDayInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.first_day',
    permissions: ['application.move.probation'],
    vacancyLock: 'no key update',
    body,
    write: async (step) => {
      const { tx, at, now, locked, subjectRefs } = step;
      const actorId = step.authors.auth.userId;
      const { offerId, offerVersionNo, startDate, days, plannedEndDate } =
        await plannedFirstDayWrite(step, {
          type: 'confirmFirstDay',
          startDate: body.startDate,
        });
      return {
        to: PROBATION_TRANSITIONS.confirmFirstDay.to,
        columns: {},
        changeKind: 'stage_changed',
        record: async ({ version }) => {
          const probationId = randomUUID();
          await insertProbations(tx, [
            {
              id: probationId,
              applicationId: locked.id,
              offerId,
              startDate,
              probationDays: days,
              createdBy: actorId,
              createdAt: now,
              updatedAt: now,
            },
          ]);
          await appendEvent(tx, at, {
            type: 'application.stage_changed',
            subjectType: 'application',
            subjectId: locked.id,
            ...subjectRefs,
            payload: {
              from: locked.stage,
              to: PROBATION_TRANSITIONS.confirmFirstDay.to,
              via: 'CONFIRM_FIRST_DAY',
            },
          });
          await appendEvent(tx, at, {
            type: 'probation.started',
            subjectType: 'probation',
            subjectId: probationId,
            ...subjectRefs,
            payload: {
              probationId,
              offerId,
              offerVersionNo,
              startDate,
              days,
              plannedEndDate,
              ownerId: locked.ownerId,
              sourcerId: locked.sourcerId,
              ...(await addressees(tx, {
                verticalId: locked.verticalId,
                actorId,
                userIds: [locked.ownerId, locked.teamLeadId],
              })),
            },
          });
          await writeAudit(tx, at, {
            action: 'probation.started',
            entityType: 'application',
            entityId: locked.id,
            candidateId: locked.candidateId,
            before: { stage: locked.stage, version: locked.version },
            after: {
              stage: PROBATION_TRANSITIONS.confirmFirstDay.to,
              version,
              probationId,
              startDate,
              days,
              plannedEndDate,
            },
          });
          await fillIfFull(tx, at, locked.vacancyId);
        },
      };
    },
  });
