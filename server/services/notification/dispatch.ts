import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  CANDIDATE_EMAIL_TYPES,
  DELIVERY_ATTEMPTS_MAX,
  isUncertainDelivery,
  type CandidateEmailType,
} from '../../../lib/interview-options';
import type { DbExecutor } from '../../db';
import type { Clock } from '../../domain/clock';
import {
  firstDueAt,
  retryAt,
  sendDecision,
} from '../../domain/notification/candidate-email';
import { appendEvent, emitChange } from '../../events';
import { candidateLetter } from '../../integrations/email/candidate-templates';
import {
  candidateEmailConfig,
  createEmailSender,
  type EmailMessage,
  type SendErrorCode,
  type SendResult,
} from '../../integrations/email/transport';
import { describeError, logger } from '../../observability/logger';
import {
  lockDueDelivery,
  lockLetterParents,
  readDeliveryFacts,
  updateDelivery,
} from '../../repositories/notification-delivery';
import { systemContextOf } from '../application-handover';

const MINUTE = 60_000;
const LEASE_MS = 2 * MINUTE;
const BATCH = 50;
const RESEND_SAFE_MS = 23 * 60 * MINUTE;

const POSTPONE_MINUTES: Partial<Record<SendErrorCode, number>> = {
  RATE_LIMITED: 1,
  MISCONFIGURED: 15,
  QUOTA: 60,
};

const emailType = z.enum(CANDIDATE_EMAIL_TYPES);

export interface DispatchDependencies {
  readonly db: DbExecutor;
  readonly clock: Clock;
  readonly requestId: string;
  readonly env?: Record<string, string | undefined>;
  readonly send?: (message: EmailMessage) => Promise<SendResult>;
}

export interface DispatchStats {
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
}

interface Claim {
  readonly id: string;
  readonly type: CandidateEmailType;
  readonly attempts: number;
  readonly lease: Date;
  readonly priorCode: string | null;
  readonly exhausted: boolean;
}

type Facts = NonNullable<Awaited<ReturnType<typeof readDeliveryFacts>>>;

function claimNext(
  deps: DispatchDependencies,
  first: readonly string[],
): Promise<Claim | null> {
  return deps.db.transaction(async (tx) => {
    const now = deps.clock.now();
    const row = await lockDueDelivery(tx, { now, first });
    if (!row) return null;
    const exhausted = row.attempts >= DELIVERY_ATTEMPTS_MAX;
    const lease = new Date(now.getTime() + LEASE_MS);
    const attempts = exhausted ? row.attempts : row.attempts + 1;
    await updateDelivery(
      tx,
      row.id,
      {
        attempts,
        nextAttemptAt: lease,
        lastErrorCode: isUncertainDelivery(row.lastErrorCode)
          ? row.lastErrorCode
          : 'IN_FLIGHT',
        updatedAt: now,
      },
      'UNSENT',
    );
    return {
      id: row.id,
      type: emailType.parse(row.type),
      attempts,
      lease,
      priorCode: row.lastErrorCode,
      exhausted,
    };
  });
}

async function record(
  deps: DispatchDependencies,
  claim: Claim,
  facts: Facts,
  values: Parameters<typeof updateDelivery>[2],
  event: 'candidate_email.sent' | 'candidate_email.failed' | null,
): Promise<boolean> {
  return deps.db.transaction(async (tx) => {
    const current = await lockLetterParents(tx, facts);
    if (values.reasonCode === 'STALE') {
      const fresh = await readDeliveryFacts(tx, claim.id);
      if (
        fresh?.status === 'SCHEDULED' &&
        fresh.revision === fresh.deliveryRevision
      ) {
        const now = deps.clock.now();
        await updateDelivery(
          tx,
          claim.id,
          {
            nextAttemptAt: now,
            attempts: claim.attempts - 1,
            lastErrorCode: claim.priorCode,
            updatedAt: now,
          },
          { lease: claim.lease },
        );
        return false;
      }
    }
    const applied = await updateDelivery(
      tx,
      claim.id,
      { ...values, updatedAt: deps.clock.now() },
      values.status === 'SENT' ? 'UNSENT' : { lease: claim.lease },
    );
    if (!applied) return false;
    const system = systemContextOf(
      {
        clock: deps.clock,
        requestId: deps.requestId,
        ip: null,
        userAgent: null,
        mutationId: null,
      },
      tx,
    );
    if (event)
      await appendEvent(tx, system, {
        type: event,
        subjectType: 'application',
        subjectId: current.applicationId,
        verticalId: current.verticalId,
        vacancyId: current.vacancyId,
        candidateId: current.candidateId,
        applicationId: current.applicationId,
        payload: { type: claim.type, interviewId: facts.interviewId },
      });
    await emitChange(tx, system, {
      entityType: 'application',
      entityId: current.applicationId,
      kind: 'interview_changed',
      topic: { verticalId: current.verticalId },
    });
    return true;
  });
}

function outcomeOf(claim: Claim, result: SendResult, now: Date) {
  const uncertainBefore = isUncertainDelivery(claim.priorCode);
  if (result.ok)
    return {
      values: {
        status: 'SENT' as const,
        providerMessageId: result.providerMessageId,
        sentAt: now,
        nextAttemptAt: null,
        lastErrorCode: null,
        reasonCode: null,
      },
      event: 'candidate_email.sent' as const,
      stat: 'sent' as const,
    };
  const { errorCode } = result;
  const lastErrorCode = uncertainBefore ? claim.priorCode : errorCode;
  const postpone = POSTPONE_MINUTES[errorCode];
  const next =
    postpone !== undefined
      ? new Date(now.getTime() + postpone * MINUTE)
      : result.retryable
        ? retryAt(claim.attempts, now)
        : null;
  if (next)
    return {
      values: {
        status: 'RETRY' as const,
        nextAttemptAt: next,
        lastErrorCode,
        ...(postpone === undefined ? {} : { attempts: claim.attempts - 1 }),
      },
      event: null,
      stat: 'retried' as const,
    };
  return {
    values: {
      status: 'FAILED' as const,
      nextAttemptAt: null,
      lastErrorCode,
    },
    event: isUncertainDelivery(lastErrorCode)
      ? null
      : ('candidate_email.failed' as const),
    stat: 'failed' as const,
  };
}

const idempotencyKey = (deliveryId: string, to: string) =>
  `${deliveryId}:${createHash('sha256').update(to).digest('hex').slice(0, 12)}`;

function senderFor(env: DispatchDependencies['env']) {
  return async (message: EmailMessage): Promise<SendResult> => {
    let send: (message: EmailMessage) => Promise<SendResult>;
    try {
      send = createEmailSender(env);
    } catch {
      return { ok: false, errorCode: 'MISCONFIGURED', retryable: true };
    }
    return send(message);
  };
}

async function deliver(
  deps: DispatchDependencies,
  claim: Claim,
  send: (message: EmailMessage) => Promise<SendResult>,
  stats: DispatchStats,
): Promise<'next' | 'stop'> {
  const facts = await readDeliveryFacts(deps.db, claim.id);
  if (
    !facts ||
    facts.lease?.getTime() !== claim.lease.getTime() ||
    (facts.deliveryStatus !== 'PENDING' && facts.deliveryStatus !== 'RETRY')
  )
    return 'next';
  const env = deps.env ?? process.env;
  const config = candidateEmailConfig(env);
  const uncertain = isUncertainDelivery(claim.priorCode);
  const due = firstDueAt(claim.type, facts.createdAt, facts.startsAt);
  const unsafeToRepeat =
    uncertain && deps.clock.now().getTime() - due.getTime() >= RESEND_SAFE_MS;
  if (claim.exhausted || unsafeToRepeat) {
    const applied = await record(
      deps,
      claim,
      facts,
      {
        status: 'FAILED',
        nextAttemptAt: null,
        lastErrorCode: claim.priorCode,
      },
      uncertain ? null : 'candidate_email.failed',
    );
    if (applied) stats.failed += 1;
    return 'next';
  }
  const now = deps.clock.now();
  const decision = sendDecision(
    {
      type: claim.type,
      revision: facts.deliveryRevision,
      configured: config !== null,
      interview: {
        status: facts.status,
        revision: facts.revision,
        startsAt: facts.startsAt,
      },
      applicationActive: facts.applicationActive,
      recruiterActive: facts.recruiterActive,
      vacancy: { status: facts.vacancyStatus, deleted: facts.vacancyDeleted },
      candidate: {
        gone: facts.candidateGone,
        hasEmail: facts.hasEmail,
        hasConsent: facts.hasConsent,
      },
    },
    now,
  );
  const { to, meetUrl, candidateName } = facts;
  if (!decision.send || !config || !to || !meetUrl || !candidateName) {
    const reason = decision.send ? 'STALE' : decision.reason;
    const manual =
      !claim.type.startsWith('TL_REMINDER') &&
      ['NOT_CONFIGURED', 'NO_EMAIL', 'NO_CONSENT'].includes(reason);
    const applied = await record(
      deps,
      claim,
      facts,
      {
        status: manual ? 'MANUAL_REQUIRED' : 'SKIPPED',
        reasonCode: reason,
        nextAttemptAt: null,
        lastErrorCode: uncertain ? claim.priorCode : null,
      },
      null,
    );
    if (applied) stats.skipped += 1;
    return 'next';
  }
  const result = await send({
    ...candidateLetter({
      type: claim.type,
      to,
      replyTo: facts.replyTo,
      sender: config,
      candidateName,
      startsAt: facts.startsAt,
      durationMinutes: facts.durationMinutes,
      meetUrl,
      interviewId: facts.interviewId,
      revision: facts.deliveryRevision,
      issuedAt: facts.createdAt,
    }),
    idempotencyKey: idempotencyKey(claim.id, to),
  });
  if (!result.ok && POSTPONE_MINUTES[result.errorCode] !== undefined)
    logger.warn(
      { deliveryId: claim.id, errorCode: result.errorCode },
      'candidate email postponed',
    );
  const outcome = outcomeOf(claim, result, deps.clock.now());
  if (await record(deps, claim, facts, outcome.values, outcome.event))
    stats[outcome.stat] += 1;
  return !result.ok && POSTPONE_MINUTES[result.errorCode] !== undefined
    ? 'stop'
    : 'next';
}

export async function dispatchDueDeliveries(
  deps: DispatchDependencies,
  options: {
    readonly first?: readonly string[];
    readonly limit?: number;
    readonly until?: Date;
    readonly onError?: () => void;
  } = {},
): Promise<DispatchStats> {
  const stats: DispatchStats = { sent: 0, retried: 0, failed: 0, skipped: 0 };
  const send = deps.send ?? senderFor(deps.env);
  const limit = Math.min(options.limit ?? BATCH, BATCH);
  for (let count = 0; count < limit; count += 1) {
    if (options.until && deps.clock.now() >= options.until) break;
    let claim: Claim | null = null;
    try {
      claim = await claimNext(deps, options.first ?? []);
      if (!claim) break;
      if ((await deliver(deps, claim, send, stats)) === 'stop') break;
    } catch (error) {
      logger.warn(
        { deliveryId: claim?.id, err: describeError(error) },
        'candidate email dispatch failed',
      );
      options.onError?.();
      if (!claim) break;
    }
  }
  return stats;
}
