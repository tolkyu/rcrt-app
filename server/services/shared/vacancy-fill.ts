import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { fillsVacancy } from '../../domain/vacancy-status/transitions';
import { appendEvent, emitVacancyChange } from '../../events';
import { ConflictError } from '../../http/errors';
import { supersedePendingChange } from '../../repositories/bonus';
import { listActiveHeadRecruiters } from '../../repositories/event-addressees';
import { lockVacancy, updateVacancy } from '../../repositories/vacancy';
import { listRecruiterIds } from '../../repositories/vacancy-recruiter';
import { readStageCounters } from '../../repositories/vacancy-stage-count';
import { addressees } from './addressees';

export async function fillIfFull(
  tx: DbExecutor,
  ctx: RequestContext,
  vacancyId: string,
): Promise<boolean> {
  const row = await lockVacancy(tx, vacancyId);
  if (!row || row.deletedAt) return false;
  const counters = await readStageCounters(tx, vacancyId);
  if (!fillsVacancy(row, counters)) return false;
  const now = ctx.clock.now();
  const applied = await updateVacancy(
    tx,
    vacancyId,
    { status: row.status, version: row.version },
    { status: 'FILLED', closedAt: now },
    now,
  );
  if (!applied) throw new ConflictError('STALE_STATE');
  await supersedePendingChange(tx, { vacancyId }, ctx.auth.userId, now);
  const { verticalId } = row;
  const [heads, recruiters] = await Promise.all([
    listActiveHeadRecruiters(tx, verticalId),
    listRecruiterIds(tx, vacancyId),
  ]);
  await appendEvent(tx, ctx, {
    type: 'vacancy.status_changed',
    subjectType: 'vacancy',
    subjectId: vacancyId,
    verticalId,
    vacancyId,
    payload: {
      from: row.status,
      to: 'FILLED',
      ...(await addressees(tx, {
        verticalId,
        actorId: ctx.auth.userId,
        userIds: [...heads, ...recruiters, row.teamLeadId],
      })),
    },
  });
  await writeAudit(tx, ctx, {
    action: 'vacancy.status_changed',
    entityType: 'vacancy',
    entityId: vacancyId,
    before: { status: row.status },
    after: { status: 'FILLED' },
  });
  await emitVacancyChange(tx, ctx, vacancyId, { verticalId }, 'updated');
  return true;
}
