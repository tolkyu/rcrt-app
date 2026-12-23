import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import {
  CANDIDATE_EMAIL_TYPES,
  isUncertainDelivery,
  type CandidateEmailType,
} from '../../lib/interview-options';
import { kyivDate } from '../../lib/kyiv-date';
import { companyNameSchema } from '../../lib/env';
import {
  CANDIDATE_EMAIL_REASONS,
  type CandidateEmailDto,
  type CandidateEmailList,
  type CandidateEmailState,
  type MarkEmailSentInput,
  type ResendEmailInput,
} from '../../lib/schemas/candidate-email';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import {
  inviteType,
  sendDecision,
  sinceLastLetter,
  type NotSendable,
} from '../domain/notification/candidate-email';
import { vacancyPolicy } from '../domain/pipeline/vacancy-policy';
import { appendEvent, emitChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  candidateLetterSubject,
  candidateLetterText,
  cancellationText,
} from '../integrations/email/candidate-templates';
import { candidateEmailConfig } from '../integrations/email/transport';
import {
  lockCandidateRow,
  lockVacancyForTransition,
} from '../repositories/application';
import {
  findApplicationRefs,
  lockApplicationForTransition,
} from '../repositories/application-transition';
import {
  countInterviewLetters,
  findLatestCancelledInterview,
  findLetterAccess,
  liveApplicationWhere,
  listApplicationLetters,
  markDeliverySent,
  type LetterRow,
} from '../repositories/candidate-email';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  findLastReceivedLetter,
  readDeliveryFacts,
} from '../repositories/notification-delivery';
import { requestHash } from '../security/idempotency';
import { enqueueCandidateLetter } from './notification/enqueue';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const MANAGE = 'application.interview.manage';

const readableApplication = (auth: AuthContext) =>
  liveApplicationWhere(applicationReadWhere(auth), candidateRowReadWhere(auth));

type Env = Record<string, string | undefined>;
type Facts = NonNullable<Awaited<ReturnType<typeof readDeliveryFacts>>>;

const isReminder = (type: string) => type.startsWith('TL_REMINDER');

const emailType = (value: string): CandidateEmailType => {
  const type = CANDIDATE_EMAIL_TYPES.find((item) => item === value);
  if (!type) throw new Error('UNKNOWN_CANDIDATE_EMAIL_TYPE');
  return type;
};

function stateOf(row: LetterRow): CandidateEmailState {
  if (row.status === 'PENDING' || row.status === 'RETRY') return 'QUEUED';
  if (
    row.status === 'SENT' ||
    row.status === 'DELIVERED' ||
    row.status === 'SENT_MANUALLY'
  )
    return row.status;
  return isUncertainDelivery(row.lastErrorCode) ? 'UNCERTAIN' : row.status;
}

const isLatestOfOpenInterview = (
  row: LetterRow,
  rows: readonly LetterRow[],
  now: Date,
) =>
  !isReminder(row.type) &&
  !row.applicationClosed &&
  rows.find(
    (other) => other.interviewId === row.interviewId && !isReminder(other.type),
  )?.id === row.id &&
  row.revision === row.interviewRevision &&
  (row.interviewStatus === 'SCHEDULED' ||
    row.interviewStatus === 'RESCHEDULE_PENDING') &&
  row.startsAt.getTime() > now.getTime();

const canBeResent = (row: LetterRow, rows: readonly LetterRow[]) =>
  !rows.some(
    (other) =>
      other.interviewId === row.interviewId &&
      other.revision === row.revision &&
      !isReminder(other.type) &&
      (other.status === 'PENDING' || other.status === 'RETRY'),
  ) &&
  (row.status === 'FAILED' ||
    row.status === 'SKIPPED' ||
    row.status === 'MANUAL_REQUIRED') &&
  row.interviewStatus === 'SCHEDULED';

const canBeMarked = (row: LetterRow) =>
  row.status === 'FAILED' || row.status === 'MANUAL_REQUIRED';

const vacancyRefusal = (status: Facts['vacancyStatus']) =>
  status === 'ON_HOLD' ? 'VACANCY_ON_HOLD' : 'VACANCY_NOT_OPEN';

function refusal(
  type: CandidateEmailType,
  facts: Facts,
  now: Date,
  env: Env,
): NotSendable | null {
  const decision = sendDecision(
    {
      type,
      revision: facts.revision,
      configured: candidateEmailConfig(env) !== null,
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
  return decision.send ? null : decision.reason;
}

async function present(
  db: DbExecutor,
  applicationId: string,
  canWrite: boolean,
  now: Date,
  env: Env,
): Promise<CandidateEmailList> {
  const rows = await listApplicationLetters(db, applicationId);
  const items = await Promise.all(
    rows.map(async (row): Promise<CandidateEmailDto> => {
      const actionable = canWrite && isLatestOfOpenInterview(row, rows, now);
      const facts =
        actionable && canBeResent(row, rows)
          ? await readDeliveryFacts(db, row.id)
          : null;
      const blockedBy = facts
        ? refusal(emailType(row.type), facts, now, env)
        : null;
      const canMarkSent = actionable && canBeMarked(row);
      return {
        id: row.id,
        interviewId: row.interviewId,
        type: emailType(row.type),
        state: stateOf(row),
        reason:
          CANDIDATE_EMAIL_REASONS.find((item) => item === row.reasonCode) ??
          null,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
        manualSentOn: row.manualSentOn,
        manualBy:
          row.manualById && row.manualByName
            ? { id: row.manualById, fullName: row.manualByName }
            : null,
        canResend: facts !== null && blockedBy === null,
        resendBlockedBy: blockedBy,
        canMarkSent,
        markSentFrom: canMarkSent ? kyivDate(row.createdAt) : null,
      };
    }),
  );
  return { items };
}

function requireManager(auth: AuthContext): void {
  requirePermission(auth, 'application.read');
  if (!hasAnyGrant(auth, MANAGE)) throw new ForbiddenError();
}

async function accessOf(ctx: RequestContext, applicationId: string) {
  requireManager(ctx.auth);
  const access = await findLetterAccess(ctx.db, applicationId, {
    read: readableApplication(ctx.auth),
    write: applicationWriteWhere(ctx.auth, MANAGE),
    userId: ctx.auth.userId,
  });
  if (!access) throw new NotFoundError();
  return access;
}

export async function listCandidateEmails(
  ctx: RequestContext,
  applicationId: string,
  env: Env = process.env,
): Promise<CandidateEmailList> {
  const access = await accessOf(ctx, applicationId);
  if (!access.canWrite && !access.sourced) throw new ForbiddenError();
  return present(ctx.db, applicationId, access.canWrite, ctx.clock.now(), env);
}

async function writerOf(ctx: RequestContext, applicationId: string) {
  const access = await accessOf(ctx, applicationId);
  if (!access.canWrite) throw new ForbiddenError();
}

export async function getCandidateEmailText(
  ctx: RequestContext,
  applicationId: string,
  deliveryId: string,
  env: Env = process.env,
) {
  await writerOf(ctx, applicationId);
  const rows = await listApplicationLetters(ctx.db, applicationId);
  const row = rows.find((item) => item.id === deliveryId);
  if (!row) throw new NotFoundError();
  if (!isLatestOfOpenInterview(row, rows, ctx.clock.now()) || !canBeMarked(row))
    throw new ConflictError('STALE_STATE');
  const facts = await readDeliveryFacts(ctx.db, row.id);
  if (!facts?.candidateName || !facts.meetUrl)
    throw new ConflictError('STALE_STATE');
  if (!vacancyPolicy(facts.vacancyStatus).sendLetters)
    throw new ConflictError(vacancyRefusal(facts.vacancyStatus));
  const type = emailType(row.type);
  const company = companyNameSchema.parse(env.COMPANY_NAME);
  return {
    subject: company ? candidateLetterSubject(type, company) : null,
    body: candidateLetterText(type, {
      candidateName: facts.candidateName,
      startsAt: facts.startsAt,
      durationMinutes: facts.durationMinutes,
      meetUrl: facts.meetUrl,
    }),
  };
}

export async function getCancellationText(
  ctx: RequestContext,
  applicationId: string,
) {
  await writerOf(ctx, applicationId);
  const row = await findLatestCancelledInterview(
    ctx.db,
    applicationId,
    readableApplication(ctx.auth),
  );
  if (
    row?.status !== 'CANCELLED' ||
    !row.candidateName ||
    row.startsAt.getTime() <= ctx.clock.now().getTime()
  )
    return { text: null };
  return {
    text: cancellationText({
      candidateName: row.candidateName,
      startsAt: row.startsAt,
    }),
  };
}

interface LetterWrite {
  readonly ctx: RequestContext;
  readonly tx: DbExecutor;
  readonly now: Date;
  readonly row: LetterRow;
  readonly rows: readonly LetterRow[];
  readonly locked: NonNullable<
    Awaited<ReturnType<typeof lockApplicationForTransition>>
  >;
}

async function writeLetter(
  ctx: RequestContext,
  request: {
    readonly operation: 'delivery.mark_sent' | 'delivery.resend';
    readonly applicationId: string;
    readonly deliveryId: string;
    readonly rawKey: string;
    readonly body: { readonly expectedVersion: number };
    readonly env: Env;
  },
  work: (write: LetterWrite) => Promise<readonly string[]>,
) {
  requireManager(ctx.auth);
  const { applicationId, deliveryId } = request;
  const key = idempotencyKeySchema.parse(request.rawKey);
  const hash = requestHash({ applicationId, deliveryId, ...request.body });
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);

  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: request.operation,
      key,
      requestHash: hash,
      resourceId: applicationId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const { auth } = await lockAuthors(ctx, tx, []);
    const readable = readableApplication(auth);
    const write = applicationWriteWhere(auth, MANAGE);
    const respond = async (dueIds: readonly string[]) => ({
      list: await present(tx, applicationId, true, now, request.env),
      dueIds,
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const access = await findLetterAccess(tx, applicationId, {
        read: readable,
        write,
        userId: ctx.auth.userId,
      });
      if (!access) throw new NotFoundError();
      if (!access.canWrite) throw new ForbiddenError();
      return respond([]);
    }

    const refs = await findApplicationRefs(tx, readable, applicationId);
    if (!refs) throw new NotFoundError();
    if (!(await lockCandidateRow(tx, refs.candidateId)))
      throw new NotFoundError();
    if (!(await lockVacancyForTransition(tx, refs.vacancyId)))
      throw new NotFoundError();
    const locked = await lockApplicationForTransition(tx, applicationId, {
      read: readable,
      write,
    });
    if (!locked) throw new NotFoundError();
    if (!locked.canWrite) throw new ForbiddenError();
    if (locked.version !== request.body.expectedVersion)
      throw new ConflictError('STALE_STATE');

    const rows = await listApplicationLetters(tx, applicationId);
    const row = rows.find((item) => item.id === deliveryId);
    if (!row) throw new NotFoundError();
    if (!isLatestOfOpenInterview(row, rows, now))
      throw new ConflictError('STALE_STATE');
    return respond(await work({ ctx, tx, now, row, rows, locked }));
  });
}

async function recordLetterWrite(
  { ctx, tx, row, locked }: LetterWrite,
  action:
    | 'application.candidate_email_marked_sent'
    | 'application.candidate_email_resent',
) {
  await writeAudit(tx, ctx, {
    action,
    entityType: 'application',
    entityId: locked.id,
    candidateId: locked.candidateId,
    after: { type: row.type, interviewId: row.interviewId },
  });
  await emitChange(tx, ctx, {
    entityType: 'application',
    entityId: locked.id,
    kind: 'interview_changed',
    topic: { verticalId: locked.verticalId },
  });
}

export async function markCandidateEmailSent(
  ctx: RequestContext,
  applicationId: string,
  deliveryId: string,
  body: MarkEmailSentInput,
  rawKey: string,
  env: Env = process.env,
): Promise<CandidateEmailList> {
  const { list } = await writeLetter(
    ctx,
    {
      operation: 'delivery.mark_sent',
      applicationId,
      deliveryId,
      rawKey,
      body,
      env,
    },
    async (write) => {
      const { tx, now, row, locked } = write;
      if (!canBeMarked(row)) throw new ConflictError('STALE_STATE');
      if (body.sentOn < kyivDate(row.createdAt) || body.sentOn > kyivDate(now))
        throw new ValidationError([
          { path: 'body.sentOn', code: 'out_of_range' },
        ]);
      const marked = await markDeliverySent(tx, row.id, {
        sentOn: body.sentOn,
        userId: ctx.auth.userId,
        now,
      });
      if (!marked) throw new ConflictError('STALE_STATE');
      await appendEvent(tx, ctx, {
        type: 'candidate_email.sent_manually',
        subjectType: 'application',
        subjectId: locked.id,
        verticalId: locked.verticalId,
        vacancyId: locked.vacancyId,
        candidateId: locked.candidateId,
        applicationId: locked.id,
        payload: { type: emailType(row.type), interviewId: row.interviewId },
      });
      await recordLetterWrite(write, 'application.candidate_email_marked_sent');
      return [];
    },
  );
  return list;
}

export async function resendCandidateEmail(
  ctx: RequestContext,
  applicationId: string,
  deliveryId: string,
  body: ResendEmailInput,
  rawKey: string,
  env: Env = process.env,
) {
  return writeLetter(
    ctx,
    {
      operation: 'delivery.resend',
      applicationId,
      deliveryId,
      rawKey,
      body,
      env,
    },
    async (write) => {
      const { tx, now, row, rows, locked } = write;
      if (!canBeResent(row, rows)) throw new ConflictError('STALE_STATE');
      const facts = await readDeliveryFacts(tx, row.id);
      if (!facts) throw new ConflictError('STALE_STATE');
      const [last, previous] = await Promise.all([
        findLastReceivedLetter(tx, row.interviewId),
        countInterviewLetters(tx, {
          applicationId: locked.id,
          interviewId: row.interviewId,
          revision: row.revision,
        }),
      ]);
      const type =
        inviteType({
          kind: facts.kind,
          ...sinceLastLetter(last, facts),
          startsAt: facts.startsAt,
          meetUrl: facts.meetUrl,
          now,
        }) ?? emailType(row.type);
      if (type === 'TL_REMINDER_24H' || type === 'TL_REMINDER_1H')
        throw new ConflictError('STALE_STATE');
      const blockedBy = refusal(type, facts, now, env);
      if (blockedBy === 'VACANCY_ON_HOLD' || blockedBy === 'VACANCY_NOT_OPEN')
        throw new ConflictError(blockedBy);
      if (blockedBy)
        throw new ConflictError('LETTER_NOT_SENDABLE', [], {
          reason: blockedBy,
        });
      const dueIds = await enqueueCandidateLetter(
        tx,
        ctx,
        { interviewId: row.interviewId, type, resend: previous },
        env,
      );
      await recordLetterWrite(write, 'application.candidate_email_resent');
      return dueIds;
    },
  );
}
