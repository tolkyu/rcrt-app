import { stepperSteps } from '../../../lib/candidate-card-view';
import { APPLICATION_STAGES } from '../../../lib/candidate-options';
import type { Stage } from '../../authz/types';

export type StageEventFact<Actor> = {
  readonly id: bigint;
  readonly occurredAt: Date;
  readonly to: string | null;
  readonly sourceType: string | null;
  readonly actor: Actor | null;
} & {
  readonly type:
    | 'application.created'
    | 'application.stage_changed'
    | 'application.force_moved';
};

export interface StageEntry<Actor> {
  readonly stage: Stage;
  readonly enteredAt: Date;
  readonly actor: Actor | null;
}

const enteredStage = ({ type, to, sourceType }: StageEventFact<unknown>) => {
  if (type === 'application.created')
    return sourceType === 'ROUTED' ? 'SUBMITTED_TO_TL' : 'NEW';
  return APPLICATION_STAGES.find((stage) => stage === to);
};

const isLater = (
  a: StageEventFact<unknown>,
  b: StageEventFact<unknown>,
): boolean =>
  a.occurredAt.getTime() === b.occurredAt.getTime()
    ? a.id > b.id
    : a.occurredAt > b.occurredAt;

export function stageEntries<Actor>(
  application: { readonly stage: Stage; readonly reachedStage: Stage },
  events: readonly StageEventFact<Actor>[],
): StageEntry<Actor>[] {
  const latest = new Map<Stage, StageEventFact<Actor>>();
  for (const event of events) {
    const stage = enteredStage(event);
    if (!stage) continue;
    const known = latest.get(stage);
    if (!known || isLater(event, known)) latest.set(stage, event);
  }
  const steps = stepperSteps(application);
  const shown: Stage[] = steps
    .filter(({ state }) => state === 'done' || state === 'current')
    .map(({ stage }) => stage);
  if (!steps.some(({ stage }) => stage === application.stage))
    shown.push(application.stage);
  return shown.flatMap((stage) => {
    const event = latest.get(stage);
    return event
      ? [{ stage, enteredAt: event.occurredAt, actor: event.actor }]
      : [];
  });
}
