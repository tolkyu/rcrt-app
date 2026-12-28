import type { VacancyDetail } from '../../lib/schemas/vacancy';
import {
  ACTIVE_APPLICATION_STAGES,
  TEAM_LEAD_MOVABLE_STAGES,
} from '../../lib/candidate-options';
import {
  setVacancyTeamLeadSchema,
  type SetVacancyTeamLeadInput,
} from '../../lib/schemas/vacancy-team-lead';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { VerticalId } from '../authz/types';
import {
  hasGrantCovering,
  isTeamLeadChangeable,
} from '../authz/vacancy-assignment';
import type { RequestContext } from '../context/request-context';
import { appendEvent, emitChange, emitVacancyChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  lockVacancyForTeamLead,
  lockVacancyTeamLeadApplications,
  updateVacancy,
  updateVacancyApplicationTeamLead,
} from '../repositories/vacancy';
import { recruiterIdsExcept } from '../repositories/vacancy-recruiter';
import { addressees } from './shared/addressees';
import { consumeVacancyWriteLimit, lockAuthors, readVacancy } from './vacancy';

const PERMISSION = 'vacancy.team_lead.set';

export async function setVacancyTeamLead(
  ctx: RequestContext,
  rawId: string,
  input: SetVacancyTeamLeadInput,
): Promise<VacancyDetail> {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!hasAnyGrant(ctx.auth, PERMISSION)) throw new ForbiddenError();
  await consumeVacancyWriteLimit(ctx);
  const body = setVacancyTeamLeadSchema.parse(input);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  return ctx.db.transaction(async (tx) => {
    const current = await readVacancy(ctx, tx, id, { forCheck: true });
    const verticalId: VerticalId = current.vertical.id;
    if (!hasGrantCovering(ctx.auth, PERMISSION, verticalId))
      throw new ForbiddenError();
    const authors = await lockAuthors(
      ctx,
      tx,
      body.teamLeadId === null ? [] : [body.teamLeadId],
    );
    if (!hasGrantCovering(authors.auth, PERMISSION, verticalId))
      throw new ForbiddenError();
    const row = await lockVacancyForTeamLead(tx, id);
    if (!row || row.deletedAt) throw new NotFoundError();
    const applications = await lockVacancyTeamLeadApplications(tx, id);
    const hasProbation = applications.some(
      ({ stage }) => stage === 'PROBATION',
    );
    if (!isTeamLeadChangeable(row.status, hasProbation))
      throw new ConflictError('VACANCY_CLOSED');
    const freshCtx = { ...ctx, auth: authors.auth };
    if (row.teamLeadId === body.teamLeadId)
      return readVacancy(freshCtx, tx, id);
    if (
      body.teamLeadId !== null &&
      !authors.isEligibleTeamLead(body.teamLeadId, verticalId)
    )
      throw new ValidationError([
        { path: 'body.teamLeadId', code: 'invalid_team_lead' },
      ]);
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');

    const active = applications.filter(({ stage }) =>
      ACTIVE_APPLICATION_STAGES.some((value) => value === stage),
    );
    if (body.teamLeadId === null && active.length > 0)
      throw new ConflictError('TEAM_LEAD_REMOVE_BLOCKED');
    if (
      active.some(
        ({ stage }) =>
          !TEAM_LEAD_MOVABLE_STAGES.some((value) => value === stage),
      )
    )
      throw new ConflictError('TEAM_LEAD_CHANGE_BLOCKED');
    const now = ctx.clock.now();

    const applied = await updateVacancy(
      tx,
      id,
      { status: row.status, version: row.version },
      { teamLeadId: body.teamLeadId },
      now,
    );
    if (!applied) throw new ConflictError('STALE_STATE');
    await emitVacancyChange(tx, freshCtx, id, { verticalId }, 'updated');
    const recipients =
      body.teamLeadId === null || body.teamLeadId === authors.auth.userId
        ? {}
        : { recipientUserIds: [body.teamLeadId] };
    if (row.teamLeadId !== null)
      await appendEvent(tx, freshCtx, {
        type: 'vacancy.team_lead_changed',
        subjectType: 'vacancy',
        subjectId: id,
        verticalId,
        vacancyId: id,
        payload: {
          from: row.teamLeadId,
          to: body.teamLeadId,
          by: authors.auth.userId,
          ...recipients,
        },
      });
    else if (body.teamLeadId !== null)
      await appendEvent(tx, freshCtx, {
        type: 'vacancy.team_lead_assigned',
        subjectType: 'vacancy',
        subjectId: id,
        verticalId,
        vacancyId: id,
        payload: {
          teamLeadId: body.teamLeadId,
          by: authors.auth.userId,
          ...(await addressees(tx, {
            verticalId,
            actorId: authors.auth.userId,
            userIds: [body.teamLeadId],
            among: recruiterIdsExcept(tx, id, authors.auth.userId),
          })),
        },
      });
    if (row.tlPriorityOverride !== null) {
      await appendEvent(tx, freshCtx, {
        type: 'vacancy.priority_override_changed',
        subjectType: 'vacancy',
        subjectId: id,
        verticalId,
        vacancyId: id,
        payload: { from: row.tlPriorityOverride, to: null },
      });
      await writeAudit(tx, freshCtx, {
        action: 'vacancy.priority_override_changed',
        entityType: 'vacancy',
        entityId: id,
        before: { priority: row.tlPriorityOverride },
        after: { priority: null },
      });
    }
    await writeAudit(tx, freshCtx, {
      action:
        row.teamLeadId === null
          ? 'vacancy.team_lead_assigned'
          : 'vacancy.team_lead_changed',
      entityType: 'vacancy',
      entityId: id,
      before: { teamLeadId: row.teamLeadId },
      after: { teamLeadId: body.teamLeadId },
    });
    if (body.teamLeadId !== null)
      for (const application of active) {
        if (application.teamLeadId === body.teamLeadId) continue;
        await updateVacancyApplicationTeamLead(
          tx,
          application.id,
          body.teamLeadId,
          now,
        );
        await appendEvent(tx, freshCtx, {
          type: 'application.team_lead_changed',
          subjectType: 'application',
          subjectId: application.id,
          verticalId,
          vacancyId: id,
          candidateId: application.candidateId,
          applicationId: application.id,
          payload: {
            from: application.teamLeadId,
            to: body.teamLeadId,
            by: authors.auth.userId,
          },
        });
        await emitChange(tx, freshCtx, {
          entityType: 'application',
          entityId: application.id,
          kind: 'team_lead_changed',
          topic: { verticalId },
        });
        await writeAudit(tx, freshCtx, {
          action: 'application.team_lead_changed',
          entityType: 'application',
          entityId: application.id,
          candidateId: application.candidateId,
          before: {
            teamLeadId: application.teamLeadId,
            version: application.version,
          },
          after: {
            teamLeadId: body.teamLeadId,
            version: application.version + 1,
          },
        });
      }
    return readVacancy(freshCtx, tx, id);
  });
}
