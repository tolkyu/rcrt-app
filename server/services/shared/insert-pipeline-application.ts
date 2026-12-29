import { writeAudit } from '../../audit';
import type { WriteContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import type { application } from '../../db/schema';
import { appendEvent, emitChange } from '../../events';
import { ConflictError } from '../../http/errors';
import {
  ActiveApplicationInGroupError,
  insertApplication,
} from '../../repositories/application';
import { incrementStageCount } from '../../repositories/vacancy-stage-count';
import { fixedBonusFor } from './fixed-bonus';

export async function insertPipelineApplication(
  tx: DbExecutor,
  ctx: WriteContext,
  values: typeof application.$inferInsert,
) {
  const bonus = await fixedBonusFor(tx, values.vacancyId, ctx.clock.now());
  const created = await insertApplication(tx, { ...values, ...bonus }).catch(
    (error: unknown) => {
      if (error instanceof ActiveApplicationInGroupError)
        throw new ConflictError('ACTIVE_APPLICATION_IN_GROUP');
      throw error;
    },
  );
  await incrementStageCount(tx, created.vacancyId, created.stage);
  await appendEvent(tx, ctx, {
    type: 'application.created',
    subjectType: 'application',
    subjectId: created.id,
    verticalId: created.verticalId,
    vacancyId: created.vacancyId,
    candidateId: created.candidateId,
    applicationId: created.id,
    payload: {
      vacancyId: created.vacancyId,
      sourceType: created.sourceType,
      ownerId: created.ownerId,
    },
  });
  await emitChange(tx, ctx, {
    entityType: 'application',
    entityId: created.id,
    kind: 'created',
    topic: { verticalId: created.verticalId },
  });
  await writeAudit(tx, ctx, {
    action: 'application.created',
    entityType: 'application',
    entityId: created.id,
    candidateId: created.candidateId,
    after: {
      vacancyId: created.vacancyId,
      stage: created.stage,
      ownerId: created.ownerId,
      sourcerId: created.sourcerId,
      sourceType: created.sourceType,
    },
  });
  return created;
}
