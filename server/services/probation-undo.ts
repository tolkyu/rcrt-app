import type { ApplicationDto } from '../../lib/schemas/application';
import type { UndoProbationInput } from '../../lib/schemas/probation-correct';
import { writeAudit } from '../audit';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { PROBATION_TRANSITIONS } from '../domain/pipeline/transitions';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import { uuidOf } from '../http/params';
import { findActiveInGroup } from '../repositories/application';
import { headHrOfVertical } from '../repositories/event-addressees';
import {
  findVacancyTeamLeadId,
  lockProbation,
  reopenProbation,
} from '../repositories/probation';
import { addressees } from './shared/addressees';
import { writeApplicationRecord } from './shared/application-record-write';
import { plannedProbationWrite } from './shared/probation-step';
import { fillIfFull } from './shared/vacancy-fill';

export async function undoProbation(
  ctx: RequestContext,
  applicationId: string,
  body: UndoProbationInput,
  rawKey: string,
): Promise<ApplicationDto> {
  const id = uuidOf(applicationId);
  const leadId = id ? await findVacancyTeamLeadId(ctx.db, id) : null;
  return writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.undo',
    otherUserIds: leadId ? [leadId] : [],
    permissions: ['probation.undo'],
    vacancyLock: 'no key update',
    body,
    write: async (step) => {
      const { tx, at, now, locked, vacancy, subjectRefs } = step;
      const actorId = step.authors.auth.userId;
      const { teamLeadId } = vacancy;
      if (teamLeadId && teamLeadId !== leadId)
        throw new ConflictError('STALE_STATE');
      const eligible =
        teamLeadId !== null &&
        step.authors.isEligibleTeamLead(
          teamLeadId,
          locked.verticalId as VerticalId,
        );
      const current = await lockProbation(tx, locked.id);
      const inGroup = locked.positionId
        ? await findActiveInGroup(tx, locked.candidateId, locked.positionId)
        : null;
      const { comment } = plannedProbationWrite(
        {
          ...step,
          vacancy: eligible ? vacancy : { ...vacancy, teamLeadId: null },
        },
        current,
        { type: 'undo', comment: body.comment },
        { activeInGroup: inGroup !== null },
      );
      if (!current || current.status === 'ACTIVE' || !current.actualEndDate)
        throw new Error('UNEXPECTED_PROBATION_WRITE undo');
      const { status: previousStatus, actualEndDate } = current;
      return {
        to: PROBATION_TRANSITIONS.undo.to,
        columns: {
          teamLeadId,
          closedAt: null,
          closedBy: null,
          closedReasonCode: null,
          closedFromStage: null,
        },
        changeKind: 'stage_changed',
        record: async ({ version }) => {
          const reopened = await reopenProbation(tx, {
            id: current.id,
            from: previousStatus,
            now,
          });
          if (!reopened) throw new ConflictError('STALE_STATE');
          await appendEvent(tx, at, {
            type: 'probation.reopened',
            subjectType: 'probation',
            subjectId: current.id,
            ...subjectRefs,
            pii: { comment },
            payload: {
              probationId: current.id,
              previousStatus,
              previousActualEndDate: actualEndDate,
              ...(await addressees(tx, {
                verticalId: locked.verticalId,
                actorId,
                userIds: [locked.ownerId, teamLeadId],
                among: headHrOfVertical(tx, locked.verticalId, actorId),
              })),
            },
          });
          await appendEvent(tx, at, {
            type: 'application.stage_changed',
            subjectType: 'application',
            subjectId: locked.id,
            ...subjectRefs,
            payload: {
              from: locked.stage,
              to: PROBATION_TRANSITIONS.undo.to,
              via: 'PROBATION_UNDO',
            },
          });
          await writeAudit(tx, at, {
            action: 'probation.reopened',
            entityType: 'application',
            entityId: locked.id,
            candidateId: locked.candidateId,
            before: {
              stage: locked.stage,
              version: locked.version,
              status: previousStatus,
              actualEndDate,
            },
            after: {
              stage: PROBATION_TRANSITIONS.undo.to,
              version,
              status: 'ACTIVE',
            },
          });
          if (previousStatus === 'FAILED')
            await fillIfFull(tx, at, locked.vacancyId);
        },
      };
    },
  });
}
