import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { appendEvent, emitChange } from '../../events';
import { ConflictError } from '../../http/errors';
import {
  closeApplicationRow,
  touchCandidateActivity,
} from '../../repositories/application';
import { cancelOpenScreening } from '../../repositories/interview';
import { stageAddressees, type ActiveLookup } from './addressees';

export interface ApplicationClose {
  readonly id: string;
  readonly storedVersion: number;
  readonly expectedVersion: number;
  readonly fromStage: 'NEW' | 'IN_WORK';
  readonly stage: 'REJECTED' | 'WITHDRAWN';
  readonly reasonCode: string | null;
  readonly comment: string | undefined;
  readonly now: Date;
  readonly findActive?: ActiveLookup;
}

export async function writeApplicationClose(
  ctx: RequestContext,
  tx: DbExecutor,
  close: ApplicationClose,
  publish: typeof emitChange = emitChange,
) {
  const closed = await closeApplicationRow(tx, {
    id: close.id,
    expectedVersion: close.expectedVersion,
    fromStage: close.fromStage,
    stage: close.stage,
    reasonCode: close.reasonCode,
    closedBy: ctx.auth.userId,
    now: close.now,
  });
  if (!closed) throw new ConflictError('STALE_STATE');
  await touchCandidateActivity(tx, closed.candidateId, close.now);
  if (close.fromStage === 'IN_WORK')
    await cancelOpenScreening(tx, {
      applicationId: closed.id,
      now: close.now,
    });
  const recipients = await stageAddressees(
    tx,
    {
      via: null,
      from: close.fromStage,
      to: close.stage,
      verticalId: closed.verticalId,
      actorId: ctx.auth.userId,
      ownerId: closed.ownerId,
      teamLeadId: null,
      submittedToId: null,
      onBehalf: false,
    },
    close.findActive,
  );
  await appendEvent(tx, ctx, {
    type: 'application.stage_changed',
    subjectType: 'application',
    subjectId: closed.id,
    verticalId: closed.verticalId,
    vacancyId: closed.vacancyId,
    candidateId: closed.candidateId,
    applicationId: closed.id,
    payload: {
      from: close.fromStage,
      to: close.stage,
      ...(close.reasonCode ? { reasonCode: close.reasonCode } : {}),
      ...recipients,
    },
    pii: close.comment ? { comment: close.comment } : null,
  });
  await publish(tx, ctx, {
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
    before: { stage: close.fromStage, version: close.storedVersion },
    after: {
      stage: close.stage,
      version: closed.version,
      ...(close.reasonCode ? { reasonCode: close.reasonCode } : {}),
    },
  });
  return closed;
}
