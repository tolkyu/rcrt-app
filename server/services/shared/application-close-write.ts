import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { appendEvent, emitChange } from '../../events';
import { ConflictError } from '../../http/errors';
import {
  closeApplicationRow,
  touchCandidateActivity,
} from '../../repositories/application';
import {
  decrementStageCount,
  incrementStageCount,
} from '../../repositories/vacancy-stage-count';

export interface ApplicationClose {
  readonly id: string;
  readonly storedVersion: number;
  readonly expectedVersion: number;
  readonly stage: 'REJECTED' | 'WITHDRAWN';
  readonly reasonCode: string | null;
  readonly comment: string | undefined;
  readonly now: Date;
}

export async function writeApplicationClose(
  ctx: RequestContext,
  tx: DbExecutor,
  close: ApplicationClose,
) {
  const closed = await closeApplicationRow(tx, {
    id: close.id,
    expectedVersion: close.expectedVersion,
    stage: close.stage,
    reasonCode: close.reasonCode,
    closedBy: ctx.auth.userId,
    now: close.now,
  });
  if (!closed) throw new ConflictError('STALE_STATE');
  await touchCandidateActivity(tx, closed.candidateId, close.now);
  await decrementStageCount(tx, closed.vacancyId, 'NEW');
  await incrementStageCount(tx, closed.vacancyId, close.stage);
  await appendEvent(tx, ctx, {
    type: 'application.stage_changed',
    subjectType: 'application',
    subjectId: closed.id,
    verticalId: closed.verticalId,
    vacancyId: closed.vacancyId,
    candidateId: closed.candidateId,
    applicationId: closed.id,
    payload: {
      from: 'NEW',
      to: close.stage,
      ...(close.reasonCode ? { reasonCode: close.reasonCode } : {}),
    },
    pii: close.comment ? { comment: close.comment } : null,
  });
  await emitChange(tx, ctx, {
    entityType: 'application',
    entityId: closed.id,
    kind: 'stage_changed',
    topic: { verticalId: closed.verticalId },
  });
  await writeAudit(tx, ctx, {
    action: 'application.stage_changed',
    entityType: 'application',
    entityId: closed.id,
    candidateId: closed.candidateId,
    before: { stage: 'NEW', version: close.storedVersion },
    after: {
      stage: close.stage,
      version: closed.version,
      ...(close.reasonCode ? { reasonCode: close.reasonCode } : {}),
    },
  });
  return closed;
}
