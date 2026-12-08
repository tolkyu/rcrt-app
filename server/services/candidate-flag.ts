import { kyivDate } from '../../lib/kyiv-date';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import type {
  ClearFormerEmployeeInput,
  SetFormerEmployeeInput,
} from '../../lib/schemas/candidate-flag';
import { writeAudit } from '../audit';
import { assertCanActOn, hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateFlagSetWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { STAGES, type UserId, type VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  lockCandidateForEdit,
  updateCandidateRow,
  type CandidateEditRow,
} from '../repositories/candidate-edit';
import { listCandidateApplicationFacts } from '../repositories/candidate-flag';
import { readCandidateCard } from './candidate-card';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const FLAG = 'FORMER_EMPLOYEE';

const stageAt = (rank: number) =>
  STAGES[Math.min(Math.max(rank, 1), STAGES.length) - 1]!;

function eventFor(
  type: 'candidate.flag_set' | 'candidate.flag_cleared',
  id: string,
  row: CandidateEditRow,
) {
  return {
    type,
    subjectType: 'candidate',
    subjectId: id,
    verticalId: row.verticalId,
    candidateId: id,
    payload: { flag: FLAG },
  } as const;
}

export async function setFormerEmployee(
  ctx: RequestContext,
  rawId: string,
  body: SetFormerEmployeeInput,
): Promise<CandidateCard> {
  requirePermission(ctx.auth, 'candidate.read');
  if (!hasAnyGrant(ctx.auth, 'candidate.bonus_flags.set'))
    throw new ForbiddenError();
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const now = ctx.clock.now();
  if (body.leftOn > kyivDate(now))
    throw new ValidationError([{ path: 'body.leftOn', code: 'future_date' }]);
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const { auth } = await lockAuthors(ctx, tx, []);
    const scoped = { ...ctx, auth };
    const row = await lockCandidateForEdit(tx, id, {
      read: candidateReadWhere(auth),
      edit: candidateFlagSetWhere(auth),
    });
    if (!row) throw new NotFoundError();
    if (!row.canEdit) throw new ForbiddenError();
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (row.formerEmployee) {
      if (row.formerEmployeeLeftOn === body.leftOn)
        return readCandidateCard(scoped, tx, id);
      throw new ConflictError('FORMER_EMPLOYEE_ALREADY_SET');
    }
    const changes = { formerEmployee: true, formerEmployeeLeftOn: body.leftOn };
    if (!(await updateCandidateRow(tx, id, row.version, changes, now)))
      throw new ConflictError('STALE_STATE');
    await appendEvent(tx, ctx, eventFor('candidate.flag_set', id, row));
    await writeAudit(tx, ctx, {
      action: 'candidate.flag_set',
      entityType: 'candidate',
      entityId: id,
      candidateId: id,
      before: {
        formerEmployee: false,
        formerEmployeeLeftOn: null,
        version: row.version,
      },
      after: {
        formerEmployee: true,
        formerEmployeeLeftOn: body.leftOn,
        version: row.version + 1,
      },
      details: { flag: FLAG },
    });
    return readCandidateCard(scoped, tx, id);
  });
}

export async function clearFormerEmployee(
  ctx: RequestContext,
  rawId: string,
  body: ClearFormerEmployeeInput,
): Promise<CandidateCard> {
  requirePermission(ctx.auth, 'candidate.read');
  if (!hasAnyGrant(ctx.auth, 'candidate.bonus_flags.clear')) {
    if (ctx.auth.mfaWithheld.has('candidate.bonus_flags.clear'))
      throw new UnauthenticatedError('MFA_REQUIRED');
    throw new ForbiddenError();
  }
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const { auth } = await lockAuthors(ctx, tx, []);
    const scoped = { ...ctx, auth };
    const row = await lockCandidateForEdit(tx, id, {
      read: candidateReadWhere(auth),
      edit: candidateFlagSetWhere(auth),
    });
    if (!row) throw new NotFoundError();
    const applications = await listCandidateApplicationFacts(tx, id);
    assertCanActOn(
      auth,
      'candidate.bonus_flags.clear',
      {
        type: 'candidate',
        id,
        verticalId: row.verticalId as VerticalId,
        sourcerId: row.sourcerId as UserId,
        ownerId: row.ownerId as UserId,
        applications: applications.map((app) => ({
          id: app.id,
          verticalId: app.verticalId as VerticalId,
          stage: app.stage,
          maxStageReached: stageAt(app.maxStageReached),
          ownerId: app.ownerId as UserId,
          sourcerId: app.sourcerId as UserId,
          teamLeadId: app.teamLeadId as UserId | null,
          splitRecipientIds: [],
        })),
      },
      [],
    );
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (!row.formerEmployee) return readCandidateCard(scoped, tx, id);
    const changes = { formerEmployee: false, formerEmployeeLeftOn: null };
    if (!(await updateCandidateRow(tx, id, row.version, changes, now)))
      throw new ConflictError('STALE_STATE');
    await appendEvent(tx, ctx, {
      ...eventFor('candidate.flag_cleared', id, row),
      pii: { reason: body.reason },
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.flag_cleared',
      entityType: 'candidate',
      entityId: id,
      candidateId: id,
      before: {
        formerEmployee: true,
        formerEmployeeLeftOn: row.formerEmployeeLeftOn,
        version: row.version,
      },
      after: {
        formerEmployee: false,
        formerEmployeeLeftOn: null,
        reason: body.reason,
        version: row.version + 1,
      },
      details: { flag: FLAG },
    });
    return readCandidateCard(scoped, tx, id);
  });
}
