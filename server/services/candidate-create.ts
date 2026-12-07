import { randomUUID } from 'node:crypto';
import { kyivDate } from '../../lib/audit-period';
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
  type SourcerMode,
} from '../authz/candidate-create';
import type { UserId, VerticalId } from '../authz/types';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  CandidateKeyTakenError,
  insertCandidate,
} from '../repositories/candidate';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { verticalExists } from '../repositories/vertical';
import { requestHash } from '../security/idempotency';
import { consumeRateLimit } from '../security/rate-limit';
import { readCandidateCard } from './candidate-card';
import { lockAuthors } from './vacancy';

const CREATE_OPERATION = 'candidate.create';

/** D51, D140: a creator who may be sourcer is the sourcer and sends no `sourcerId`; an Admin must name one. */
function requestedSourcer(
  mode: SourcerMode,
  creatorId: UserId,
  sourcerId: string | undefined,
): string {
  if (mode === 'PICK') {
    if (sourcerId === undefined)
      throw new ValidationError([{ path: 'body.sourcerId', code: 'required' }]);
    return sourcerId;
  }
  if (sourcerId !== undefined)
    throw new ValidationError([
      { path: 'body.sourcerId', code: 'not_allowed' },
    ]);
  return creatorId;
}

/** CAND-01: key, locks and inserts share one transaction; an exact duplicate key rolls back as a neutral 409 until STORY-CAND-02-1 adds HIDDEN/VISIBLE. */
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
  requestedSourcer(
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
  return ctx.db.transaction(async (tx) => {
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
    const sourcerId = requestedSourcer(mode, ctx.auth.userId, body.sourcerId);
    if (!authors.isEligibleSourcer(sourcerId, verticalId)) {
      if (mode === 'SELF') throw new ForbiddenError();
      throw new ValidationError([
        { path: 'body.sourcerId', code: 'not_eligible' },
      ]);
    }

    const { email, phone, telegram, expectedSalary, linkedinUrl } = body;
    try {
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
    } catch (error) {
      if (error instanceof CandidateKeyTakenError)
        throw new ConflictError('DUPLICATE_CANDIDATE');
      throw error;
    }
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
  });
}
