import {
  VACANCY_DELETE_ACTIVE_MAX,
  type VacancyDeleteDecision,
} from '../../../lib/schemas/vacancy-delete';
import { STAGES, type Stage } from '../../authz/types';

export const VACANCY_DELETED_REASON = 'VACANCY_DELETED';

export interface LockedApplication {
  readonly id: string;
  readonly version: number;
  readonly stage: Stage;
  readonly visible: boolean;
  readonly decidable: boolean;
}

export interface ListedApplication {
  readonly applicationId: string;
  readonly expectedVersion: number;
}

export interface SubmittedDecision extends ListedApplication {
  readonly decision: VacancyDeleteDecision;
}

export interface SubmittedList {
  readonly applications: readonly SubmittedDecision[];
  readonly readOnlyApplications: readonly ListedApplication[];
}

export type MovableStage = Extract<Stage, 'NEW' | 'IN_WORK'>;

export interface PlannedClose {
  readonly applicationId: string;
  readonly storedVersion: number;
  readonly fromStage: MovableStage;
  readonly reasonCode: string;
  readonly comment: string | undefined;
}

export interface PlannedMove {
  readonly applicationId: string;
  readonly fromStage: MovableStage;
  readonly targetVacancyId: string;
}

export type DeletePlan =
  | {
      readonly refusal:
        | 'VACANCY_HAS_ACTIVE_APPLICATIONS'
        | 'VACANCY_DELETE_TOO_MANY'
        | 'STALE_STATE';
    }
  | {
      readonly refusal: null;
      readonly closes: readonly PlannedClose[];
      readonly moves: readonly PlannedMove[];
    };

function matches(
  stored: readonly LockedApplication[],
  submitted: readonly ListedApplication[],
) {
  const versions = new Map(
    submitted.map((item) => [item.applicationId, item.expectedVersion]),
  );
  return (
    versions.size === submitted.length &&
    versions.size === stored.length &&
    stored.every(({ id, version }) => versions.get(id) === version)
  );
}

const isMovable = <T extends LockedApplication>(
  application: T,
): application is T & { readonly stage: MovableStage } =>
  application.stage === 'NEW' || application.stage === 'IN_WORK';

export function planVacancyDelete(
  applications: readonly LockedApplication[],
  submitted: SubmittedList,
): DeletePlan {
  const movable = applications.filter(isMovable);
  if (movable.length !== applications.length)
    return { refusal: 'VACANCY_HAS_ACTIVE_APPLICATIONS' };
  if (movable.length > VACANCY_DELETE_ACTIVE_MAX)
    return { refusal: 'VACANCY_DELETE_TOO_MANY' };
  const listed = movable.filter(({ visible }) => visible);
  if (
    !matches(
      listed.filter(({ decidable }) => decidable),
      submitted.applications,
    ) ||
    !matches(
      listed.filter(({ decidable }) => !decidable),
      submitted.readOnlyApplications,
    )
  )
    return { refusal: 'STALE_STATE' };
  const decisions = new Map(
    submitted.applications.map((item) => [item.applicationId, item.decision]),
  );
  const closes: PlannedClose[] = [];
  const moves: PlannedMove[] = [];
  for (const { id, version, stage } of movable) {
    const decision = decisions.get(id);
    if (decision?.action === 'MOVE') {
      moves.push({
        applicationId: id,
        fromStage: stage,
        targetVacancyId: decision.targetVacancyId,
      });
      continue;
    }
    closes.push({
      applicationId: id,
      storedVersion: version,
      fromStage: stage,
      ...(decision?.action === 'REJECT'
        ? { reasonCode: decision.reasonCode, comment: decision.comment }
        : { reasonCode: VACANCY_DELETED_REASON, comment: undefined }),
    });
  }
  return { refusal: null, closes, moves };
}

export function stageDeltas(
  sourceId: string,
  plan: {
    readonly closes: readonly Pick<PlannedClose, 'fromStage'>[];
    readonly moves: readonly Pick<
      PlannedMove,
      'fromStage' | 'targetVacancyId'
    >[];
  },
) {
  const totals = new Map<string, Map<Stage, number>>();
  const add = (vacancyId: string, stage: Stage, delta: number) => {
    const stages = totals.get(vacancyId) ?? new Map<Stage, number>();
    totals.set(vacancyId, stages.set(stage, (stages.get(stage) ?? 0) + delta));
  };
  for (const { fromStage } of plan.closes) {
    add(sourceId, fromStage, -1);
    add(sourceId, 'REJECTED', 1);
  }
  for (const { fromStage, targetVacancyId } of plan.moves) {
    add(sourceId, fromStage, -1);
    add(targetVacancyId, fromStage, 1);
  }
  return [...totals.keys()].sort().map((vacancyId) => ({
    vacancyId,
    deltas: STAGES.flatMap((stage) => {
      const delta = totals.get(vacancyId)!.get(stage);
      return delta ? [{ stage, delta }] : [];
    }),
  }));
}
