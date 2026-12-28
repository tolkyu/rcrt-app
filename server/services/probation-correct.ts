import type { ApplicationDto } from '../../lib/schemas/application';
import type { CorrectProbationInput } from '../../lib/schemas/probation-correct';
import { writeAudit } from '../audit';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import { ConflictError } from '../http/errors';
import {
  correctProbationStart,
  lockAcceptedOffer,
  lockProbation,
} from '../repositories/probation';
import { addressees } from './shared/addressees';
import { writeApplicationRecord } from './shared/application-record-write';
import {
  acceptedOfferOf,
  plannedProbationWrite,
} from './shared/probation-step';

export const correctProbation = (
  ctx: RequestContext,
  applicationId: string,
  body: CorrectProbationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.correct',
    permissions: ['probation.correct'],
    body,
    write: async (step) => {
      const { tx, at, now, locked, subjectRefs } = step;
      const offer = await lockAcceptedOffer(tx, locked.id);
      const current = await lockProbation(tx, locked.id);
      const { startDate, plannedEndDate, comment } = plannedProbationWrite(
        step,
        current,
        {
          type: 'correct',
          startDate: body.startDate,
          comment: body.comment,
        },
        { acceptedOffer: acceptedOfferOf(offer) },
      );
      if (!current) throw new Error('UNEXPECTED_PROBATION_WRITE correct');
      return {
        to: locked.stage,
        columns: {},
        changeKind: 'updated',
        record: async ({ version }) => {
          const corrected = await correctProbationStart(tx, {
            id: current.id,
            startDate,
            plannedEndDate,
            now,
          });
          if (!corrected) throw new ConflictError('STALE_STATE');
          const dates = {
            previousStartDate: current.startDate,
            startDate,
            previousPlannedEndDate: current.plannedEndDate,
            plannedEndDate,
          };
          await appendEvent(tx, at, {
            type: 'probation.corrected',
            subjectType: 'probation',
            subjectId: current.id,
            ...subjectRefs,
            pii: { comment },
            payload: {
              probationId: current.id,
              ...dates,
              ...(await addressees(tx, {
                verticalId: locked.verticalId,
                actorId: step.authors.auth.userId,
                userIds: [locked.ownerId, locked.teamLeadId],
              })),
            },
          });
          await writeAudit(tx, at, {
            action: 'probation.corrected',
            entityType: 'application',
            entityId: locked.id,
            candidateId: locked.candidateId,
            before: {
              stage: locked.stage,
              version: locked.version,
              startDate: current.startDate,
              plannedEndDate: current.plannedEndDate,
            },
            after: {
              stage: locked.stage,
              version,
              startDate,
              plannedEndDate,
            },
          });
        },
      };
    },
  });
