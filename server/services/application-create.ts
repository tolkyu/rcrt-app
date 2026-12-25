import { randomUUID } from 'node:crypto';
import { and } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type {
  ApplicationDto,
  CreateApplicationInput,
} from '../../lib/schemas/application';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { stageOrdinal, type VerticalId } from '../authz/types';
import { vacancyReadWhere, vacancyWorkWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import {
  addToVacancyRefusal,
  chooseApplicationOwner,
  type AddToVacancyRefusal,
} from '../domain/pipeline/add-to-vacancy';
import { transitionFor } from '../domain/pipeline/transitions';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  findActiveInGroup,
  findApplicationCreatedBy,
  findCandidateParties,
  lockReadableCandidate,
  lockReadableVacancy,
  touchCandidateActivity,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { findVacancy } from '../repositories/vacancy';
import { requestHash } from '../security/idempotency';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { toApplicationDto } from './shared/application-dto';
import { insertPipelineApplication } from './shared/insert-pipeline-application';
import { mayAddToVacancy } from './shared/vacancy-add-access';
import { assertWarningsAcknowledged } from './shared/routing-facts';
import { lockAuthors } from './shared/lock-authors';

const CREATE_OPERATION = 'application.create';

export async function createApplication(
  ctx: RequestContext,
  body: CreateApplicationInput,
  rawKey: string,
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'application.create')) throw new ForbiddenError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash(body);
  const now = ctx.clock.now();
  const applicationId = randomUUID();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: CREATE_OPERATION,
      key,
      requestHash: hash,
      resourceId: applicationId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await findApplicationCreatedBy(
        tx,
        claim.resourceId,
        ctx.auth.userId,
      );
      if (!stored) throw new NotFoundError();
      return toApplicationDto(stored);
    }

    const parties = await findCandidateParties(tx, body.candidateId);
    if (!parties) throw new NotFoundError();
    const authors = await lockAuthors(ctx, tx, [
      parties.sourcerId,
      parties.ownerId,
      ...(body.ownerId ? [body.ownerId] : []),
    ]);
    const candidateRow = await lockReadableCandidate(
      tx,
      and(
        candidateReadWhere(authors.auth),
        candidatePoolVisibleWhere(authors.auth),
      )!,
      body.candidateId,
    );
    if (!candidateRow) throw new NotFoundError();
    if (
      candidateRow.sourcerId !== parties.sourcerId ||
      candidateRow.ownerId !== parties.ownerId
    )
      throw new ConflictError('STALE_STATE');
    const vacancyRow = await lockReadableVacancy(
      tx,
      vacancyReadWhere(authors.auth),
      body.vacancyId,
    );
    if (!vacancyRow) throw new NotFoundError();
    if (
      !(await mayAddToVacancy(
        tx,
        authors.auth,
        vacancyRow,
        vacancyWorkWhere(authors.auth),
      ))
    )
      throw new ForbiddenError();

    const eligible = (userId: string) =>
      authors.isEligibleSourcer(userId, candidateRow.verticalId as VerticalId);
    const owner = chooseApplicationOwner({
      sourcerId: candidateRow.sourcerId,
      sourcerEligible: eligible(candidateRow.sourcerId),
      candidateOwnerId: candidateRow.ownerId,
      candidateOwnerEligible: eligible(candidateRow.ownerId),
      requestedOwnerId: body.ownerId,
      requestedOwnerEligible: body.ownerId ? eligible(body.ownerId) : false,
    });
    if (owner.kind === 'REFUSED')
      throw new ValidationError(
        [{ path: 'body.ownerId', code: owner.code }],
        owner.code === 'not_eligible'
          ? 'OWNER_NOT_ELIGIBLE'
          : 'VALIDATION_FAILED',
      );

    const existing = vacancyRow.positionId
      ? await findActiveInGroup(tx, candidateRow.id, vacancyRow.positionId)
      : null;
    const refusal = addToVacancyRefusal({
      vacancyStatus: vacancyRow.status,
      vacancyVerticalId: vacancyRow.verticalId,
      candidateVerticalId: candidateRow.verticalId,
      activeInGroup: existing !== null,
    });
    if (refusal)
      throw await refusalError(tx, authors.auth, refusal, existing?.vacancyId);

    if (body.acknowledged)
      await assertWarningsAcknowledged(tx, ctx.clock, {
        candidateId: candidateRow.id,
        positionId: vacancyRow.positionId,
        verticalId: vacancyRow.verticalId,
        teamLeadId: vacancyRow.teamLeadId,
        acknowledged: body.acknowledged,
      });

    const transition = transitionFor('ADD_TO_VACANCY', null);
    if (!transition) throw new InvalidTransitionError('INVALID_TRANSITION');
    const created = await insertPipelineApplication(tx, ctx, {
      id: applicationId,
      candidateId: candidateRow.id,
      vacancyId: vacancyRow.id,
      verticalId: vacancyRow.verticalId,
      positionId: vacancyRow.positionId,
      teamLeadId: vacancyRow.teamLeadId,
      stage: transition.to,
      maxStageReached: stageOrdinal(transition.to) + 1,
      ownerId: owner.ownerId,
      sourcerId: candidateRow.sourcerId,
      sourceType: transition.sourceType,
      stageEnteredAt: now,
      lastActivityAt: now,
      createdBy: ctx.auth.userId,
      createdAt: now,
      updatedAt: now,
    });
    await touchCandidateActivity(tx, candidateRow.id, now);
    return toApplicationDto(created);
  });
}

export async function refusalError(
  tx: RequestContext['db'],
  auth: RequestContext['auth'],
  refusal: AddToVacancyRefusal,
  existingVacancyId: string | undefined,
): Promise<ConflictError> {
  if (refusal !== 'ACTIVE_APPLICATION_IN_GROUP' || !existingVacancyId)
    return new ConflictError(refusal);
  const visible = await findVacancy(
    tx,
    vacancyReadWhere(auth),
    existingVacancyId,
  );
  return new ConflictError(
    refusal,
    [],
    visible ? { vacancyId: existingVacancyId } : {},
  );
}
