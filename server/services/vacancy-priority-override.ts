import {
  setVacancyTeamLeadPrioritySchema,
  type SetVacancyTeamLeadPriorityInput,
  type VacancyDetail,
} from '../../lib/schemas/vacancy';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { VerticalId } from '../authz/types';
import { hasGrantCovering, isTeamEditable } from '../authz/vacancy-assignment';
import type { RequestContext } from '../context/request-context';
import { appendEvent, emitVacancyChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { lockVacancy, updateVacancy } from '../repositories/vacancy';
import { consumeVacancyWriteLimit, lockAuthors, readVacancy } from './vacancy';

const PERMISSION = 'vacancy.priority.override';

export async function setVacancyTeamLeadPriority(
  ctx: RequestContext,
  rawId: string,
  input: SetVacancyTeamLeadPriorityInput,
): Promise<VacancyDetail> {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!hasAnyGrant(ctx.auth, PERMISSION)) {
    if (ctx.auth.mfaWithheld.has(PERMISSION))
      throw new UnauthenticatedError('MFA_REQUIRED');
    throw new ForbiddenError();
  }
  await consumeVacancyWriteLimit(ctx);
  const body = setVacancyTeamLeadPrioritySchema.parse(input);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  return ctx.db.transaction(async (tx) => {
    const current = await readVacancy(ctx, tx, id, { forCheck: true });
    const verticalId: VerticalId = current.vertical.id;
    const authors = await lockAuthors(ctx, tx, []);
    if (!hasGrantCovering(authors.auth, PERMISSION, verticalId))
      throw new ForbiddenError();
    const row = await lockVacancy(tx, id);
    if (!row || row.deletedAt) throw new NotFoundError();
    if (row.status === 'DRAFT') throw new ConflictError('VACANCY_NOT_OPEN');
    if (!isTeamEditable(row.status)) throw new ConflictError('VACANCY_CLOSED');
    if (row.teamLeadId === null)
      throw new ConflictError('VACANCY_WITHOUT_TEAM_LEAD');
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    const freshCtx = { ...ctx, auth: authors.auth };
    if (row.tlPriorityOverride === body.priority)
      return readVacancy(freshCtx, tx, id);

    const applied = await updateVacancy(
      tx,
      id,
      { status: row.status, version: row.version },
      { tlPriorityOverride: body.priority },
      ctx.clock.now(),
    );
    if (!applied) throw new ConflictError('STALE_STATE');
    await appendEvent(tx, freshCtx, {
      type: 'vacancy.priority_override_changed',
      subjectType: 'vacancy',
      subjectId: id,
      verticalId,
      vacancyId: id,
      payload: { from: row.tlPriorityOverride, to: body.priority },
    });
    await writeAudit(tx, freshCtx, {
      action: 'vacancy.priority_override_changed',
      entityType: 'vacancy',
      entityId: id,
      before: { priority: row.tlPriorityOverride },
      after: { priority: body.priority },
    });
    await emitVacancyChange(tx, freshCtx, id, { verticalId }, 'updated');
    return readVacancy(freshCtx, tx, id);
  });
}
