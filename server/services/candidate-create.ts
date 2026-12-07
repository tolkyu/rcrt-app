import { randomUUID } from 'node:crypto';
import { kyivDate } from '../../lib/kyiv-date';
import { candidateSearchKeys } from '../../lib/candidate-search';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import {
  CANDIDATE_WRITE_RATE_LIMIT,
  type CreateCandidateInput,
} from '../../lib/schemas/candidate-create';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  authorizeCandidateCreate,
  resolveSourcer,
} from '../authz/candidate-create';
import type { VerticalId } from '../authz/types';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { insertCandidate, type CandidateKeys } from '../repositories/candidate';
import {
  claimIdempotencyKey,
  findIdempotencyKey,
} from '../repositories/idempotency';
import { verticalExists } from '../repositories/vertical';
import { requestHash } from '../security/idempotency';
import { consumeRateLimit } from '../security/rate-limit';
import { readCandidateCard } from './candidate-card';
import {
  DuplicateFound,
  findDuplicate,
  refuseFailedCreate,
  releaseSlot,
  reserveDuplicateSlot,
} from './candidate-duplicate';
import { lockAuthors } from './shared/lock-authors';

const CREATE_OPERATION = 'candidate.create';

export async function createCandidate(
  ctx: RequestContext,
  body: CreateCandidateInput,
  rawKey: string,
): Promise<CandidateCard> {
  requirePermission(ctx.auth, 'candidate.read');
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) throw new ForbiddenError();
  const key = idempotencyKeySchema.parse(rawKey);
  const verticalId = body.verticalId as VerticalId;
  const now = ctx.clock.now();
  resolveSourcer(
    authorizeCandidateCreate(ctx.auth, verticalId),
    ctx.auth.userId,
    body.sourcerId,
  );
  if (body.consentGivenOn && body.consentGivenOn > kyivDate(now))
    throw new ValidationError([
      { path: 'body.consentGivenOn', code: 'future_date' },
    ]);
  await consumeRateLimit(
    ctx.db,
    now,
    rateLimitSecret(),
    [
      {
        namespace: 'candidate:write:user',
        value: ctx.auth.userId,
        limit: CANDIDATE_WRITE_RATE_LIMIT.perUser,
      },
    ],
    CANDIDATE_WRITE_RATE_LIMIT.windowSeconds,
  );

  const candidateId = randomUUID();
  const hash = requestHash(body);
  const { email, phone, telegram, expectedSalary, linkedinUrl } = body;
  const keys: CandidateKeys = {
    emailNormalized: email?.key ?? null,
    phoneE164: phone?.key ?? null,
    telegramNormalized: telegram?.key ?? null,
    linkedinNormalized: linkedinUrl?.key ?? null,
  };
  const replay = await findIdempotencyKey(ctx.db, {
    userId: ctx.auth.userId,
    operation: CREATE_OPERATION,
    key,
    liveAfter: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
  });
  if (replay) {
    if (replay.requestHash !== hash)
      throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
    return readCandidateCard(ctx, ctx.db, replay.resourceId);
  }
  const slot = await reserveDuplicateSlot(ctx, keys);
  return ctx.db
    .transaction(async (tx) => {
      const claim = await claimIdempotencyKey(tx, {
        userId: ctx.auth.userId,
        operation: CREATE_OPERATION,
        key,
        requestHash: hash,
        resourceId: candidateId,
        now,
        expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
      });
      if (claim.replayed) {
        if (claim.requestHash !== hash)
          throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
        return readCandidateCard(ctx, tx, claim.resourceId);
      }
      if (!(await verticalExists(tx, verticalId))) throw new NotFoundError();
      const authors = await lockAuthors(
        ctx,
        tx,
        body.sourcerId ? [body.sourcerId] : [],
      );
      const mode = authorizeCandidateCreate(authors.auth, verticalId);
      const sourcerId = resolveSourcer(mode, ctx.auth.userId, body.sourcerId);
      if (!authors.isEligibleSourcer(sourcerId, verticalId)) {
        if (mode === 'SELF') throw new ForbiddenError();
        throw new ValidationError([
          { path: 'body.sourcerId', code: 'not_eligible' },
        ]);
      }

      const duplicate = await findDuplicate(ctx, tx, keys);
      if (duplicate) throw new DuplicateFound(duplicate);
      await insertCandidate(tx, {
        id: candidateId,
        verticalId,
        fullName: body.fullName,
        email: email?.value ?? null,
        emailNormalized: email?.key ?? null,
        phone: phone?.value ?? null,
        phoneE164: phone?.key ?? null,
        telegram: telegram?.value ?? null,
        telegramNormalized: telegram?.key ?? null,
        linkedinUrl: linkedinUrl?.value ?? null,
        linkedinNormalized: linkedinUrl?.key ?? null,
        portfolioUrls: body.portfolioUrls ?? [],
        location: body.location ?? null,
        currentCompany: body.currentCompany ?? null,
        currentTitle: body.currentTitle ?? null,
        expectedSalaryMinor: expectedSalary
          ? BigInt(expectedSalary.amountMinor)
          : null,
        expectedSalaryCurrency: expectedSalary?.currency ?? null,
        summaryDoc: body.summaryDoc ?? null,
        tags: body.tags ?? [],
        sourceChannel: body.sourceChannel ?? null,
        consentGivenOn: body.consentGivenOn ?? null,
        sourcerId,
        ownerId: sourcerId,
        sourcerSince: now,
        lastActivityAt: now,
        ...candidateSearchKeys({
          fullName: body.fullName,
          emailNormalized: email?.key ?? null,
          phoneE164: phone?.key ?? null,
          telegramNormalized: telegram?.key ?? null,
        }),
        createdBy: ctx.auth.userId,
        createdAt: now,
        updatedAt: now,
      });
      await appendEvent(tx, ctx, {
        type: 'candidate.created',
        subjectType: 'candidate',
        subjectId: candidateId,
        verticalId,
        candidateId,
        payload: {
          verticalId,
          sourceChannel: body.sourceChannel ?? null,
          sourcerId,
        },
      });
      await writeAudit(tx, ctx, {
        action: 'candidate.created',
        entityType: 'candidate',
        entityId: candidateId,
        candidateId,
        after: {
          verticalId,
          sourcerId,
          fullName: body.fullName,
          email: email?.value ?? null,
          phone: phone?.value ?? null,
          telegram: telegram?.value ?? null,
          linkedinUrl: linkedinUrl?.value ?? null,
          portfolioUrls: body.portfolioUrls ?? [],
          location: body.location ?? null,
          currentCompany: body.currentCompany ?? null,
          currentTitle: body.currentTitle ?? null,
          expectedSalary: expectedSalary ?? null,
          tags: body.tags ?? [],
          sourceChannel: body.sourceChannel ?? null,
          consentGivenOn: body.consentGivenOn ?? null,
        },
      });
      return readCandidateCard(ctx, tx, candidateId);
    })
    .then(
      async (card) => {
        await releaseSlot(slot);
        return card;
      },
      (error: unknown) => refuseFailedCreate(ctx, keys, slot, error),
    );
}
