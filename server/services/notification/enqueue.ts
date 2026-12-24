import type { CandidateEmailType } from '../../../lib/interview-options';
import type { DbExecutor } from '../../db';
import type { Clock } from '../../domain/clock';
import {
  inviteType,
  reminderTimes,
  sendDecision,
  sinceLastLetter,
  type ImmediateEmailType,
} from '../../domain/notification/candidate-email';
import { candidateEmailConfig } from '../../integrations/email/transport';
import {
  cancelDeliveries,
  findLastReceivedLetter,
  insertDeliveries,
  readLetterContext,
} from '../../repositories/notification-delivery';
import {
  countInterviewLetters,
  findLatestImmediateLetter,
} from '../../repositories/candidate-email';
import { findCurrentInterview } from '../../repositories/interview-change';

type Env = Record<string, string | undefined>;
type LetterContext = NonNullable<Awaited<ReturnType<typeof readLetterContext>>>;

const canBeReached = (context: LetterContext, env: Env) =>
  candidateEmailConfig(env) !== null &&
  context.hasEmail &&
  context.hasConsent &&
  !context.candidateGone;

const letterRow = (
  context: LetterContext,
  interviewId: string,
  type: CandidateEmailType,
  now: Date,
  suffix = '',
) => ({
  type,
  recipientKind: 'CANDIDATE' as const,
  recipientCandidateId: context.candidateId,
  entityType: 'interview',
  entityId: interviewId,
  applicationId: context.applicationId,
  revision: context.revision,
  params: { startsAt: context.startsAt.toISOString() },
  dedupeKey: `candidate:${type}:${interviewId}:${context.revision}${suffix}`,
  createdAt: now,
  updatedAt: now,
});

const reminderRows = (context: LetterContext, interviewId: string, now: Date) =>
  reminderTimes(context.startsAt, now).map(({ type, dueAt }) => ({
    ...letterRow(context, interviewId, type, now),
    nextAttemptAt: dueAt,
  }));

export async function enqueueCandidateLetter(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  letter: {
    readonly interviewId: string;
    readonly type: ImmediateEmailType;
    readonly resend?: number;
  },
  env: Record<string, string | undefined> = process.env,
): Promise<readonly string[]> {
  const context = await readLetterContext(tx, letter.interviewId);
  if (!context) return [];
  if (letter.type.startsWith('SCREENING_') !== (context.kind === 'SCREENING'))
    throw new Error('CANDIDATE_LETTER_KIND_MISMATCH');
  const now = ctx.clock.now();
  const { startsAt, revision } = context;
  const configured = candidateEmailConfig(env) !== null;
  const decision = sendDecision(
    {
      type: letter.type,
      revision,
      configured,
      interview: { status: context.status, revision, startsAt },
      applicationActive: context.applicationActive,
      recruiterActive: true,
      vacancy: {
        status: context.vacancyStatus,
        deleted: context.vacancyDeleted,
      },
      candidate: {
        gone: context.candidateGone,
        hasEmail: context.hasEmail,
        hasConsent: context.hasConsent,
      },
    },
    now,
  );
  const manual =
    !decision.send &&
    ['NOT_CONFIGURED', 'NO_EMAIL', 'NO_CONSENT'].includes(decision.reason);
  const reminders =
    canBeReached(context, env) && letter.type.startsWith('TL_')
      ? reminderRows(context, letter.interviewId, now)
      : [];

  await cancelDeliveries(
    tx,
    { interviewId: letter.interviewId, beforeRevision: revision },
    now,
  );
  const inserted = await insertDeliveries(tx, [
    {
      ...letterRow(
        context,
        letter.interviewId,
        letter.type,
        now,
        letter.resend === undefined ? '' : `:r${letter.resend}`,
      ),
      ...(decision.send
        ? { status: 'PENDING' as const, nextAttemptAt: now }
        : {
            status: manual
              ? ('MANUAL_REQUIRED' as const)
              : ('SKIPPED' as const),
            reasonCode: decision.reason,
          }),
    },
    ...reminders,
  ]);
  return inserted
    .filter(
      ({ nextAttemptAt }) =>
        nextAttemptAt !== null && nextAttemptAt.getTime() <= now.getTime(),
    )
    .map(({ id }) => id);
}

export async function queueInterviewLetter(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  interviewId: string,
  env: Env = process.env,
): Promise<readonly string[]> {
  const context = await readLetterContext(tx, interviewId);
  if (!context) return [];
  const now = ctx.clock.now();
  const type = inviteType({
    kind: context.kind,
    ...sinceLastLetter(await findLastReceivedLetter(tx, interviewId), context),
    startsAt: context.startsAt,
    meetUrl: context.meetUrl,
    now,
  });
  if (type) return enqueueCandidateLetter(tx, ctx, { interviewId, type }, env);
  await cancelDeliveries(
    tx,
    { interviewId, beforeRevision: context.revision },
    now,
  );
  return [];
}

export async function requeueSkippedLetter(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  interviewId: string,
  env: Env = process.env,
): Promise<readonly string[]> {
  const context = await readLetterContext(tx, interviewId);
  if (context?.status !== 'SCHEDULED') return [];
  const letter = {
    applicationId: context.applicationId,
    interviewId,
    revision: context.revision,
  };
  const latest = await findLatestImmediateLetter(tx, letter);
  if (latest?.status !== 'SKIPPED' || latest.reasonCode !== 'STALE') return [];
  const now = ctx.clock.now();
  const type = inviteType({
    kind: context.kind,
    ...sinceLastLetter(await findLastReceivedLetter(tx, interviewId), context),
    startsAt: context.startsAt,
    meetUrl: context.meetUrl,
    now,
  });
  if (!type) return [];
  const resend = await countInterviewLetters(tx, letter);
  return enqueueCandidateLetter(tx, ctx, { interviewId, type, resend }, env);
}

export async function queueRestoredReminders(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  applicationId: string,
  env: Env = process.env,
): Promise<void> {
  const current = await findCurrentInterview(tx, applicationId, 'TL_INTERVIEW');
  if (current?.status !== 'SCHEDULED') return;
  const context = await readLetterContext(tx, current.id);
  if (!context || !context.applicationActive || !canBeReached(context, env))
    return;
  const rows = reminderRows(context, current.id, ctx.clock.now());
  if (rows.length > 0) await insertDeliveries(tx, rows);
}

export async function closeInterviewLetters(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  interviewId: string,
): Promise<void> {
  await cancelDeliveries(tx, { interviewId }, ctx.clock.now());
}

export async function closeApplicationLetters(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  applicationId: string,
): Promise<void> {
  await cancelDeliveries(tx, { applicationId }, ctx.clock.now());
}
