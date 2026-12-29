import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  FailProbationInput,
  PassProbationInput,
} from '../../lib/schemas/probation-close';
import { writeAudit } from '../audit';
import { can } from '../authz/can';
import { applicationWriteWhere } from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { PROBATION_TRANSITIONS } from '../domain/pipeline/transitions';
import { isOwnPass, type ProbationCommand } from '../domain/probation/plan';
import { appendEvent } from '../events';
import { ConflictError, ForbiddenError, ValidationError } from '../http/errors';
import { probationError } from '../http/probation-errors';
import { listOfferedRejectionReasons } from '../repositories/application';
import {
  headHrOfVertical,
  listActiveHeadRecruiters,
} from '../repositories/event-addressees';
import {
  closeActiveProbation,
  isApplicationInWriteScope,
  lockProbation,
} from '../repositories/probation';
import { applicationRefOf } from './application-transition';
import { actorOf } from './shared/actor';
import { addressees } from './shared/addressees';
import {
  writeApplicationRecord,
  type ApplicationRecordChange,
  type ApplicationRecordStep,
} from './shared/application-record-write';
import { plannedProbationWrite } from './shared/probation-step';

const ON_ROW = [
  'probation.pass',
  'probation.pass.override',
  'probation.fail',
  'probation.fail.after_end',
] as const;

type CloseCommand = Extract<ProbationCommand, { type: 'pass' | 'fail' }>;

async function assertFailReason(
  step: ApplicationRecordStep,
  reasonCode: string,
  comment: string | null,
) {
  const offered = await listOfferedRejectionReasons(step.tx, 'PROBATION_FAIL');
  const reason = offered.find(({ code }) => code === reasonCode);
  if (!reason)
    throw new ValidationError([
      { path: 'body.reasonCode', code: 'unknown_reason' },
    ]);
  if (reason.requiresComment && !comment?.trim())
    throw probationError('COMMENT_REQUIRED');
}

async function closeProbation(
  step: ApplicationRecordStep,
  command: CloseCommand,
): Promise<ApplicationRecordChange> {
  const { tx, locked, at, now } = step;
  const { auth } = step.authors;
  const current = await lockProbation(tx, locked.id);
  const resource = applicationRefOf(locked);
  const grants = new Set(ON_ROW.filter((code) => can(auth, code, resource)));
  if (
    command.type === 'pass' &&
    (grants.has('probation.pass') || grants.has('probation.pass.override')) &&
    isOwnPass(actorOf(auth), locked.ownerId)
  )
    throw new ForbiddenError('SELF_BENEFIT_FORBIDDEN');
  const write = plannedProbationWrite(step, current, command, { grants });
  if (!current || (write.type !== 'pass' && write.type !== 'fail'))
    throw new Error(`UNEXPECTED_PROBATION_WRITE ${write.type}`);
  const overridden = write.type === 'pass' && write.passedByOverride;
  const permission =
    write.type === 'fail'
      ? 'probation.fail'
      : overridden
        ? 'probation.pass.override'
        : 'probation.pass';
  const writeScope = applicationWriteWhere(auth, permission);
  if (!(await isApplicationInWriteScope(tx, locked.id, writeScope)))
    throw new ForbiddenError();
  if (write.type === 'fail')
    await assertFailReason(step, write.failReasonCode, write.comment);

  const reasonCode = write.type === 'fail' ? write.failReasonCode : null;
  const { to } = PROBATION_TRANSITIONS[write.type];
  return {
    to,
    columns: {
      closedAt: now,
      closedBy: auth.userId,
      closedReasonCode: reasonCode,
      closedFromStage: write.type === 'fail' ? 'PROBATION' : null,
    },
    changeKind: 'stage_changed',
    record: async ({ version }) => {
      const closed = await closeActiveProbation(tx, {
        id: current.id,
        status: write.status,
        actualEndDate: write.actualEndDate,
        passedByOverride: overridden,
        failReasonCode: reasonCode,
        closedAt: write.closedAt,
        closedBy: auth.userId,
      });
      if (!closed) throw new ConflictError('STALE_STATE');

      const { verticalId, ownerId, teamLeadId } = locked;
      const recipients = await addressees(tx, {
        verticalId,
        actorId: auth.userId,
        userIds: [
          ownerId,
          teamLeadId,
          ...(write.type === 'fail'
            ? await listActiveHeadRecruiters(tx, verticalId)
            : []),
        ],
        ...(write.type === 'pass'
          ? { among: headHrOfVertical(tx, verticalId, auth.userId) }
          : {}),
      });
      const dates = {
        startDate: current.startDate,
        actualEndDate: write.actualEndDate,
        plannedEndDate: current.plannedEndDate,
      };
      const event = {
        subjectType: 'probation',
        subjectId: current.id,
        ...step.subjectRefs,
        pii: write.comment ? { comment: write.comment } : null,
      };
      const facts = {
        probationId: current.id,
        ...dates,
        ownerId,
        ...recipients,
      };
      if (write.type === 'pass')
        await appendEvent(tx, at, {
          ...event,
          type: 'probation.passed',
          payload: { ...facts, early: write.early, override: overridden },
        });
      else
        await appendEvent(tx, at, {
          ...event,
          type: 'probation.failed',
          payload: {
            ...facts,
            reasonCode: write.failReasonCode,
            daysWorked: write.daysWorked,
          },
        });
      await appendEvent(tx, at, {
        type: 'application.stage_changed',
        subjectType: 'application',
        subjectId: locked.id,
        ...step.subjectRefs,
        payload: {
          from: locked.stage,
          to,
          via: write.type === 'pass' ? 'PROBATION_PASS' : 'PROBATION_FAIL',
          ...(reasonCode ? { reasonCode } : {}),
        },
      });
      await writeAudit(tx, at, {
        action: write.type === 'pass' ? 'probation.passed' : 'probation.failed',
        entityType: 'application',
        entityId: locked.id,
        candidateId: locked.candidateId,
        before: { stage: locked.stage, version: locked.version },
        after: {
          stage: to,
          version,
          ...dates,
          ...(reasonCode ? { reasonCode } : { override: overridden }),
        },
      });
    },
  };
}

export const passProbation = (
  ctx: RequestContext,
  applicationId: string,
  body: PassProbationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.pass',
    permissions: ['probation.pass', 'probation.pass.override'],
    body,
    write: (step) =>
      closeProbation(step, { type: 'pass', comment: body.comment || null }),
  });

export const failProbation = (
  ctx: RequestContext,
  applicationId: string,
  body: FailProbationInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writeApplicationRecord(ctx, applicationId, rawKey, {
    operation: 'probation.fail',
    permissions: ['probation.fail'],
    body,
    write: (step) =>
      closeProbation(step, {
        type: 'fail',
        reasonCode: body.reasonCode,
        comment: body.comment || null,
      }),
  });
