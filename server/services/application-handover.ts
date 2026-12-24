import type { ApplicationDto } from '../../lib/schemas/application';
import { requirePermission } from '../authz/can';
import { applicationReadWhere } from '../authz/candidate-scope';
import type { RequestContext, SystemContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent, emitChange } from '../events';
import { NotFoundError } from '../http/errors';
import {
  findHandoverRefs,
  lockApplicationForHandover,
  markHandedOver,
} from '../repositories/application-handover';
import {
  findReadableApplication,
  lockCandidateRow,
  lockVacancyForTransition,
} from '../repositories/application';
import { addressees } from './shared/addressees';
import { toApplicationDto } from './shared/application-dto';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

type HandoverRow = NonNullable<
  Awaited<ReturnType<typeof lockApplicationForHandover>>
>;

export const systemContextOf = (
  ctx: Pick<
    RequestContext,
    'requestId' | 'ip' | 'userAgent' | 'mutationId' | 'clock'
  >,
  db: DbExecutor,
): SystemContext => ({
  auth: null,
  db,
  clock: ctx.clock,
  requestId: ctx.requestId,
  ip: ctx.ip,
  userAgent: ctx.userAgent,
  mutationId: ctx.mutationId,
});

async function completeHandover(
  tx: DbExecutor,
  system: SystemContext,
  row: HandoverRow,
  now: Date,
): Promise<boolean> {
  if (
    row.stage !== 'REJECTED' ||
    row.deletedAt !== null ||
    row.handoverAt !== null ||
    row.handoverDueAt === null ||
    row.handoverDueAt.getTime() > now.getTime()
  )
    return false;
  if (!(await markHandedOver(tx, row.id, now))) return false;
  const recipients = await addressees(tx, {
    verticalId: row.verticalId,
    actorId: row.closedBy,
    userIds: [row.ownerId],
  });
  await appendEvent(tx, system, {
    type: 'application.handed_over',
    subjectType: 'application',
    subjectId: row.id,
    verticalId: row.verticalId,
    vacancyId: row.vacancyId,
    candidateId: row.candidateId,
    applicationId: row.id,
    payload: recipients,
  });
  await emitChange(tx, system, {
    entityType: 'application',
    entityId: row.id,
    kind: 'handed_over',
    topic: { verticalId: row.verticalId },
  });
  return true;
}

export async function finalizeHandover(
  ctx: RequestContext,
  applicationId: string,
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const { auth } = await lockAuthors(ctx, tx, []);
    const readable = applicationReadWhere(auth);
    const refs = await findHandoverRefs(tx, applicationId, readable);
    if (!refs) throw new NotFoundError();
    if (!(await lockCandidateRow(tx, refs.candidateId)))
      throw new NotFoundError();
    if (!(await lockVacancyForTransition(tx, refs.vacancyId)))
      throw new NotFoundError();
    const row = await lockApplicationForHandover(tx, applicationId, {
      scope: readable,
      skipLocked: false,
    });
    if (!row) throw new NotFoundError();
    await completeHandover(tx, systemContextOf(ctx, tx), row, now);
    const stored = await findReadableApplication(tx, readable, applicationId);
    if (!stored) throw new NotFoundError();
    return toApplicationDto(stored);
  });
}

export async function finalizeDueHandover(
  system: SystemContext,
  applicationId: string,
): Promise<boolean> {
  const now = system.clock.now();
  return system.db.transaction(async (tx) => {
    const refs = await findHandoverRefs(tx, applicationId, null);
    if (!refs) return false;
    if (!(await lockCandidateRow(tx, refs.candidateId))) return false;
    if (!(await lockVacancyForTransition(tx, refs.vacancyId))) return false;
    const row = await lockApplicationForHandover(tx, applicationId, {
      scope: null,
      skipLocked: true,
    });
    if (!row) return false;
    return completeHandover(tx, { ...system, db: tx }, row, now);
  });
}
