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
import { writeAudit } from '../audit';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import {
  stageOrdinal,
  type UserId,
  type VacancyRef,
  type VerticalId,
} from '../authz/types';
import { vacancyReadWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import {
  addToVacancyRefusal,
  chooseApplicationOwner,
  type AddToVacancyRefusal,
} from '../domain/pipeline/add-to-vacancy';
import { transitionFor } from '../domain/pipeline/transitions';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  ActiveApplicationInGroupError,
  findActiveInGroup,
  findApplicationCreatedBy,
  findCandidateParties,
  insertApplication,
  lockReadableCandidate,
  lockReadableVacancy,
  touchCandidateActivity,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { findVacancy } from '../repositories/vacancy';
import { incrementStageCount } from '../repositories/vacancy-stage-count';
import { requestHash } from '../security/idempotency';
import { lockAuthors } from './shared/lock-authors';

const CREATE_OPERATION = 'application.create';

type StoredApplication = NonNullable<
  Awaited<ReturnType<typeof findApplicationCreatedBy>>
>;

const toDto = (row: StoredApplication): ApplicationDto => ({
  ...row,
  stageEnteredAt: row.stageEnteredAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

const vacancyRef = (
  row: NonNullable<Awaited<ReturnType<typeof lockReadableVacancy>>>,
): VacancyRef => ({
  type: 'vacancy',
  id: row.id,
  verticalId: row.verticalId as VerticalId,
  status: row.status,
  teamLeadId: row.teamLeadId as UserId | null,
  createdBy: row.createdBy as UserId,
  neverOpened: row.openedAt === null,
  recruiterInitiated: row.recruiterInitiated,
  assignedRecruiterIds: [],
  maxApplicationStage: null,
});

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
      return toDto(stored);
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
    if (!can(authors.auth, 'application.create', vacancyRef(vacancyRow)))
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

    const transition = transitionFor('ADD_TO_VACANCY', null);
    if (!transition) throw new InvalidTransitionError('INVALID_TRANSITION');
    const created = await insertApplication(tx, {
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
    }).catch((error: unknown) => {
      if (error instanceof ActiveApplicationInGroupError)
        throw new ConflictError('ACTIVE_APPLICATION_IN_GROUP');
      throw error;
    });
    await touchCandidateActivity(tx, candidateRow.id, now);
    await incrementStageCount(tx, vacancyRow.id, transition.to);
    await appendEvent(tx, ctx, {
      type: 'application.created',
      subjectType: 'application',
      subjectId: created.id,
      verticalId: created.verticalId,
      vacancyId: created.vacancyId,
      candidateId: created.candidateId,
      applicationId: created.id,
      payload: {
        vacancyId: created.vacancyId,
        sourceType: created.sourceType,
        ownerId: created.ownerId,
      },
    });
    await writeAudit(tx, ctx, {
      action: 'application.created',
      entityType: 'application',
      entityId: created.id,
      candidateId: created.candidateId,
      after: {
        vacancyId: created.vacancyId,
        stage: created.stage,
        ownerId: created.ownerId,
        sourcerId: created.sourcerId,
        sourceType: created.sourceType,
      },
    });
    return toDto(created);
  });
}

async function refusalError(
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
