import type { ApplicationDto } from '../../lib/schemas/application';
import type { FirstDayNoShowInput } from '../../lib/schemas/probation-first-day';
import { writeAudit } from '../audit';
import type { RequestContext } from '../context/request-context';
import { PROBATION_TRANSITIONS } from '../domain/pipeline/transitions';
import { appendEvent } from '../events';
import { stageAddressees } from './shared/addressees';
import { writeApplicationRecord } from './shared/application-record-write';
import { plannedFirstDayWrite } from './shared/first-day-plan';

export const recordFirstDayNoShow = (
  ctx: RequestContext,
  applicationId: string,
  body: FirstDayNoShowInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.first_day_no_show',
    permissions: ['application.reject.hr'],
    body,
    write: async (step) => {
      const { tx, at, now, locked, subjectRefs } = step;
      const actorId = step.authors.auth.userId;
      const { reasonCode, comment } = await plannedFirstDayWrite(step, {
        type: 'noShow',
        comment: body.comment || null,
      });
      const facts = { via: 'FIRST_DAY_NO_SHOW', reasonCode } as const;
      return {
        to: PROBATION_TRANSITIONS.noShow.to,
        columns: {
          closedFromStage: 'OFFER',
          closedAt: now,
          closedBy: actorId,
          closedReasonCode: reasonCode,
        },
        changeKind: 'stage_changed',
        record: async ({ version }) => {
          await appendEvent(tx, at, {
            type: 'application.stage_changed',
            subjectType: 'application',
            subjectId: locked.id,
            ...subjectRefs,
            payload: {
              from: locked.stage,
              to: PROBATION_TRANSITIONS.noShow.to,
              ...facts,
              ...(await stageAddressees(tx, {
                via: facts.via,
                from: locked.stage,
                to: PROBATION_TRANSITIONS.noShow.to,
                verticalId: locked.verticalId,
                actorId,
                ownerId: locked.ownerId,
                teamLeadId: locked.teamLeadId,
                submittedToId: null,
                onBehalf: false,
              })),
            },
            pii: comment ? { comment } : null,
          });
          await writeAudit(tx, at, {
            action: 'application.stage_changed',
            entityType: 'application',
            entityId: locked.id,
            candidateId: locked.candidateId,
            before: { stage: locked.stage, version: locked.version },
            after: {
              stage: PROBATION_TRANSITIONS.noShow.to,
              version,
              ...facts,
            },
          });
        },
      };
    },
  });
