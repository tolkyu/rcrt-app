import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type {
  OpenApplications,
  OpenApplicationsQuery,
  ReassignApplicationOwnersInput,
  ReassignedApplications,
} from '../../lib/schemas/open-applications';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { OPEN_APPLICATIONS_LIMIT } from '../../lib/user-constants';
import { writeAudit } from '../audit';
import { assertCanActOn, hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationReassignWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { STAGES, type UserId, type VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { reassignRefusal } from '../domain/pipeline/reassign-owner';
import { appendEvent, emitChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  listApplicationParties,
  lockApplicationsForReassign,
  lockCandidateRows,
  setApplicationOwner,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  listOpenApplications,
  listReplacementOwners,
  userExists,
} from '../repositories/open-work';
import { requestHash } from '../security/idempotency';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';
import { syncBonusParts } from './shared/sync-bonus-parts';

const REASSIGN_OPERATION = 'application.reassign_owner';

function requireReassignGrant(auth: RequestContext['auth']) {
  requirePermission(auth, 'application.read');
  if (!hasAnyGrant(auth, 'application.reassign_owner'))
    throw new ForbiddenError();
}

export async function listOpenApplicationsOfUser(
  ctx: RequestContext,
  rawUserId: string,
  query: OpenApplicationsQuery,
): Promise<OpenApplications> {
  requireReassignGrant(ctx.auth);
  const userId = uuidOf(rawUserId);
  if (!userId || !(await userExists(ctx.db, userId))) throw new NotFoundError();
  const { items, total } = await listOpenApplications(ctx.db, {
    userId,
    scope: applicationReadWhere(ctx.auth),
    reassignScope: applicationReassignWhere(ctx.auth),
    candidateRead: candidateReadWhere(ctx.auth),
    keptVerticalIds: query.keepVerticalIds ?? [],
    limit: OPEN_APPLICATIONS_LIMIT,
  });
  const replacements = await listReplacementOwners(
    ctx.db,
    [...new Set(items.map((item) => item.verticalId))],
    [userId, ctx.auth.userId],
  );
  return {
    total,
    items: items.map((item) => ({
      ...item,
      vacancyNumber: formatVacancyNumber(BigInt(item.vacancyNumber)),
    })),
    replacements: replacements.map((row) => ({
      ...row,
      verticalId: row.verticalId!,
    })),
  };
}

export async function reassignApplicationOwners(
  ctx: RequestContext,
  body: ReassignApplicationOwnersInput,
  rawKey: string,
): Promise<ReassignedApplications> {
  requireReassignGrant(ctx.auth);
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash(body);
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);
  const ids = body.items.map((item) => item.applicationId).sort();

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: REASSIGN_OPERATION,
      key,
      requestHash: hash,
      resourceId: ids[0]!,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const authors = await lockAuthors(
      ctx,
      tx,
      body.items.map((item) => item.ownerId),
    );
    requireReassignGrant(authors.auth);
    const readable = applicationReadWhere(authors.auth);
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await lockApplicationsForReassign(tx, readable, ids);
      if (stored.length !== ids.length) throw new NotFoundError();
      return {
        items: stored.map((row) => ({
          applicationId: row.id,
          ownerId: row.ownerId,
          version: row.version,
        })),
      };
    }

    const parties = await listApplicationParties(tx, readable, ids);
    if (parties.length !== ids.length) throw new NotFoundError();
    await lockCandidateRows(tx, [
      ...new Set(parties.map((party) => party.candidateId)),
    ]);
    const locked = new Map(
      (await lockApplicationsForReassign(tx, readable, ids)).map((row) => [
        row.id,
        row,
      ]),
    );
    if (locked.size !== ids.length) throw new NotFoundError();
    if (
      parties.some(
        (party) => locked.get(party.id)!.candidateId !== party.candidateId,
      )
    )
      throw new ConflictError('STALE_STATE');

    const changes = body.items.map((item) => ({
      item,
      row: locked.get(item.applicationId)!,
    }));
    for (const { item, row } of changes)
      assertCanActOn(
        authors.auth,
        'application.reassign_owner',
        {
          type: 'application',
          id: row.id,
          verticalId: row.verticalId as VerticalId,
          stage: row.stage,
          maxStageReached: STAGES[row.maxStageReached - 1]!,
          ownerId: row.ownerId as UserId,
          sourcerId: row.sourcerId as UserId,
          teamLeadId: row.teamLeadId as UserId | null,
        },
        [item.ownerId as UserId],
      );
    const ineligible = body.items.flatMap((item, index) =>
      authors.isEligibleSourcer(
        item.ownerId,
        locked.get(item.applicationId)!.verticalId as VerticalId,
      )
        ? []
        : [{ path: `body.items.${index}.ownerId`, code: 'not_eligible' }],
    );
    if (ineligible.length > 0)
      throw new ValidationError(ineligible, 'OWNER_NOT_ELIGIBLE');
    for (const [index, { item, row }] of changes.entries()) {
      const refusal = reassignRefusal({
        storedVersion: row.version,
        expectedVersion: item.expectedVersion,
        stage: row.stage,
        currentOwnerId: row.ownerId,
        nextOwnerId: item.ownerId,
      });
      if (refusal === 'STALE_STATE') throw new ConflictError(refusal);
      if (refusal === 'INVALID_TRANSITION')
        throw new InvalidTransitionError(refusal);
      if (refusal)
        throw new ValidationError([
          { path: `body.items.${index}.ownerId`, code: 'unchanged' },
        ]);
    }

    const written: ReassignedApplications['items'] = [];
    for (const { item, row } of changes) {
      await syncBonusParts(tx, ctx, row.id);
      const updated = await setApplicationOwner(tx, {
        id: row.id,
        expectedVersion: item.expectedVersion,
        ownerId: item.ownerId,
        now,
      });
      if (!updated) throw new ConflictError('STALE_STATE');
      await appendEvent(tx, ctx, {
        type: 'application.owner_reassigned',
        subjectType: 'application',
        subjectId: row.id,
        verticalId: row.verticalId,
        vacancyId: row.vacancyId,
        candidateId: row.candidateId,
        applicationId: row.id,
        payload: { from: row.ownerId, to: item.ownerId },
        pii: { reason: body.reason },
      });
      await emitChange(tx, ctx, {
        entityType: 'application',
        entityId: row.id,
        kind: 'owner_reassigned',
        topic: { verticalId: row.verticalId },
      });
      await writeAudit(tx, ctx, {
        action: 'application.owner_reassigned',
        entityType: 'application',
        entityId: row.id,
        candidateId: row.candidateId,
        before: { ownerId: row.ownerId, version: row.version },
        after: {
          ownerId: item.ownerId,
          version: updated.version,
          reason: body.reason,
        },
      });
      written.push({
        applicationId: row.id,
        ownerId: item.ownerId,
        version: updated.version,
      });
    }
    return { items: written };
  });
}
