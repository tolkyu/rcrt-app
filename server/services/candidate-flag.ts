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
import type { RequestContext } from '../context/request-context';
import { appendEvent, emitCandidateChange } from '../events';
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
import { readCandidateCard } from './candidate-card';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { flagClearTarget } from './shared/flag-clear-target';
import { lockAuthors } from './shared/lock-authors';

const FLAG = 'FORMER_EMPLOYEE';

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
    await emitCandidateChange(tx, ctx, id, row.verticalId, 'flag_changed');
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
    assertCanActOn(
      auth,
      'candidate.bonus_flags.clear',
      await flagClearTarget(tx, {
        id,
        verticalId: row.verticalId,
        sourcerId: row.sourcerId,
        ownerId: row.ownerId,
      }),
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
    await emitCandidateChange(tx, ctx, id, row.verticalId, 'flag_changed');
    return readCandidateCard(scoped, tx, id);
  });
}
