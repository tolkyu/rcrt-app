import type { CandidateEmailType } from '../../../lib/interview-options';
import type { DbExecutor } from '../../db';
import type { Clock } from '../../domain/clock';
import {
  reminderTimes,
  sendDecision,
} from '../../domain/notification/candidate-email';
import { candidateEmailConfig } from '../../integrations/email/transport';
import {
  cancelDeliveries,
  insertDeliveries,
  readLetterContext,
} from '../../repositories/notification-delivery';

type ImmediateType = Exclude<
  CandidateEmailType,
  'TL_REMINDER_24H' | 'TL_REMINDER_1H'
>;

export async function enqueueCandidateLetter(
  tx: DbExecutor,
  ctx: { readonly clock: Clock },
  letter: {
    readonly interviewId: string;
    readonly type: ImmediateType;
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
  const reachable =
    configured &&
    context.hasEmail &&
    context.hasConsent &&
    !context.candidateGone;
  const manual =
    !decision.send &&
    ['NOT_CONFIGURED', 'NO_EMAIL', 'NO_CONSENT'].includes(decision.reason);

  const row = (type: CandidateEmailType, suffix = '') => ({
    type,
    recipientKind: 'CANDIDATE' as const,
    recipientCandidateId: context.candidateId,
    entityType: 'interview',
    entityId: letter.interviewId,
    applicationId: context.applicationId,
    revision,
    params: { startsAt: startsAt.toISOString() },
    dedupeKey: `candidate:${type}:${letter.interviewId}:${revision}${suffix}`,
    createdAt: now,
    updatedAt: now,
  });
  const reminders =
    reachable && letter.type.startsWith('TL_')
      ? reminderTimes(startsAt, now).map(({ type, dueAt }) => ({
          ...row(type),
          nextAttemptAt: dueAt,
        }))
      : [];

  await cancelDeliveries(
    tx,
    { interviewId: letter.interviewId, beforeRevision: revision },
    now,
  );
  const inserted = await insertDeliveries(tx, [
    {
      ...row(
        letter.type,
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
