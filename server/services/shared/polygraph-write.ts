import type { ApplicationDto } from '../../../lib/schemas/application';
import { writeAudit } from '../../audit';
import { can } from '../../authz/can';
import type { ApplicationWritePermission } from '../../authz/candidate-scope';
import type { Stage } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  polygraphPlan,
  type PolygraphCommand,
  type PolygraphRefusal,
} from '../../domain/polygraph/plan';
import { activeStageOf } from '../../domain/pipeline/close-application';
import { appendEvent, type EventDraft } from '../../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  ValidationError,
} from '../../http/errors';
import type { LockedApplication } from '../../repositories/application-transition';
import {
  findLatestResult,
  lockLatestAttempt,
  type LatestResult,
  type LockedAttempt,
} from '../../repositories/polygraph';
import { applicationRefOf, UNDO_POLICY } from '../application-transition';
import { addressees } from './addressees';
import {
  writeApplicationRecord,
  type ApplicationRecordStep,
} from './application-record-write';
import { polygraphStagePlan } from './pipeline-release';

export type PolygraphOperation =
  | 'polygraph.assign'
  | 'polygraph.schedule'
  | 'polygraph.no_show'
  | 'polygraph.result'
  | 'polygraph.return'
  | 'polygraph.review'
  | 'polygraph.retake'
  | 'polygraph.reject';

export interface PolygraphStep {
  readonly tx: DbExecutor;
  readonly authors: ApplicationRecordStep['authors'];
  readonly locked: LockedApplication;
  readonly attempt: LockedAttempt;
  readonly result: LatestResult | null;
  readonly now: Date;
  readonly plan: (command: PolygraphCommand) => PolygraphPlanned;
}

type PolygraphStageAction = Parameters<typeof polygraphStagePlan>[1];

export interface PolygraphStageMove {
  readonly action: PolygraphStageAction;
  readonly reasonCode?: string;
  readonly comment?: string;
  readonly recipientIds: readonly (string | null)[];
}

type PolygraphPlanned = Extract<ReturnType<typeof polygraphPlan>, { ok: true }>;

type PolygraphEventType = Extract<
  EventDraft['type'],
  | 'polygraph.assigned'
  | 'polygraph.scheduled'
  | 'polygraph.rescheduled'
  | 'polygraph.no_show'
  | 'polygraph.result_recorded'
  | 'polygraph.result_returned'
  | 'polygraph.reviewed'
  | 'polygraph.retake_requested'
>;

type PolygraphTrail = {
  [T in PolygraphEventType]: {
    readonly type: T;
    readonly payload: EventDraft<T>['payload'];
    readonly fields: readonly string[];
    readonly revisionNo?: number;
    readonly attempt?: { readonly id: string; readonly attemptNo: number };
    readonly pii?: { readonly comment: string };
    readonly move?: PolygraphStageMove;
  };
}[PolygraphEventType];

export type PolygraphWritten =
  PolygraphTrail | { readonly type: null; readonly move: PolygraphStageMove };

function refuse(code: PolygraphRefusal): never {
  switch (code) {
    case 'INVALID_TRANSITION':
      throw new InvalidTransitionError(code);
    case 'TIME_IN_PAST':
      throw new ValidationError([
        { path: 'body.scheduledAt', code: 'time_in_past' },
      ]);
    case 'NOTHING_CHANGED':
      throw new ValidationError([
        { path: 'body.scheduledAt', code: 'nothing_changed' },
      ]);
    case 'FILE_REQUIRED':
      throw new ValidationError([
        { path: 'body.fileId', code: 'FILE_REQUIRED' },
      ]);
    case 'INPUT_REQUIRED':
      throw new Error(`Schema let through ${code}`);
    default:
      throw new ConflictError(code);
  }
}

export function writePolygraph(
  ctx: RequestContext,
  rawId: string,
  rawKey: string,
  definition: {
    readonly operation: PolygraphOperation;
    readonly permissions: readonly ApplicationWritePermission[];
    readonly body: { readonly expectedVersion: number };
    readonly otherUserIds?: readonly string[];
    readonly apply: (step: PolygraphStep) => Promise<PolygraphWritten>;
  },
): Promise<ApplicationDto> {
  return writeApplicationRecord(ctx, rawId, rawKey, {
    operation: definition.operation,
    permissions: definition.permissions,
    body: definition.body,
    otherUserIds: definition.otherUserIds,
    write: async ({ tx, authors, locked, vacancy, at, now, subjectRefs }) => {
      const { auth } = authors;
      const { expectedVersion } = definition.body;
      const attempt = await lockLatestAttempt(tx, locked.id);
      if (!attempt) throw new InvalidTransitionError('INVALID_TRANSITION');
      const result =
        attempt.status === 'PENDING_REVIEW' ||
        attempt.status === 'RESULT_RETURNED'
          ? await findLatestResult(tx, attempt.id)
          : null;
      const written = await definition.apply({
        tx,
        authors,
        locked,
        attempt,
        result,
        now,
        plan: (command) => {
          const planned = polygraphPlan(
            { ...attempt, result },
            command,
            {
              stage: locked.stage,
              vacancyStatus: vacancy.status,
              vacancyDeleted: vacancy.deleted,
            },
            { now: () => now },
          );
          return planned.ok ? planned : refuse(planned.code);
        },
      });

      const { move } = written;
      let to: Stage = locked.stage;
      if (move) {
        const planned = polygraphStagePlan(
          {
            stage: locked.stage,
            version: locked.version,
            vacancyStatus: vacancy.status,
            vacancyDeleted: vacancy.deleted,
            teamLeadId: locked.teamLeadId,
            vacancyTeamLeadId: vacancy.teamLeadId,
            tlDecision: locked.tlDecision,
            meetUrl: null,
            undo: null,
            systemRejection: false,
            activeInGroup: false,
            polygraph: {
              status: attempt.status,
              outcome: result?.outcome ?? null,
            },
          },
          move.action,
          {
            actorId: auth.userId,
            permissions: new Set(
              can(auth, 'polygraph.review', applicationRefOf(locked))
                ? (['polygraph.review'] as const)
                : [],
            ),
            clock: at.clock,
            undoPolicy: UNDO_POLICY,
            canUndoClose: false,
          },
          expectedVersion,
        );
        if (!planned.ok) {
          if (planned.code === 'FORBIDDEN') throw new ForbiddenError();
          refuse(
            planned.code === 'VACANCY_ON_HOLD' ||
              planned.code === 'VACANCY_NOT_OPEN'
              ? planned.code
              : 'INVALID_TRANSITION',
          );
        }
        to = planned.to;
      }

      return {
        to,
        columns:
          to === 'REJECTED'
            ? {
                closedFromStage: activeStageOf(locked.stage),
                closedAt: now,
                closedBy: auth.userId,
                closedReasonCode: move?.reasonCode ?? null,
              }
            : {},
        changeKind: move ? 'stage_changed' : 'polygraph_changed',
        record: async (applied) => {
          if (written.type) {
            const subject = written.attempt ?? attempt;
            await appendEvent(tx, at, {
              type: written.type,
              subjectType: 'polygraph',
              subjectId: subject.id,
              ...subjectRefs,
              payload: written.payload,
              pii: written.pii ?? null,
            });
            await writeAudit(tx, at, {
              action: written.type,
              entityType: 'polygraph',
              entityId: subject.id,
              candidateId: locked.candidateId,
              details: {
                attemptNo: subject.attemptNo,
                ...(written.revisionNo
                  ? { revisionNo: written.revisionNo }
                  : {}),
                fields: [...written.fields],
              },
            });
          }
          if (move) {
            const facts = {
              via: 'POLYGRAPH_REVIEW' as const,
              ...(move.reasonCode ? { reasonCode: move.reasonCode } : {}),
            };
            await appendEvent(tx, at, {
              type: 'application.stage_changed',
              subjectType: 'application',
              subjectId: locked.id,
              ...subjectRefs,
              payload: {
                from: locked.stage,
                to,
                ...facts,
                ...(await addressees(tx, {
                  verticalId: locked.verticalId,
                  actorId: auth.userId,
                  userIds: move.recipientIds,
                })),
              },
              pii: move.comment ? { comment: move.comment } : null,
            });
            await writeAudit(tx, at, {
              action: 'application.stage_changed',
              entityType: 'application',
              entityId: locked.id,
              candidateId: locked.candidateId,
              before: { stage: locked.stage, version: locked.version },
              after: { stage: to, version: applied.version, ...facts },
            });
          }
        },
      };
    },
  });
}
