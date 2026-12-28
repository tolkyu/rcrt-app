import type { Stage } from '../../authz/types';
import {
  PIPELINE_TRANSITIONS,
  PROBATION_TRANSITIONS,
  type PipelineTransition,
} from './transitions';

type StageMove = readonly [from: Stage, to: Stage];

const rows: readonly PipelineTransition[] = Object.values(PIPELINE_TRANSITIONS);

const forward: readonly StageMove[] = [
  ...rows.flatMap((row) =>
    row.from.flatMap((from): readonly StageMove[] => {
      if (from === null || row.to === 'CLOSED_FROM_STAGE') return [];
      return [[from, row.toFrom?.[from] ?? row.to]];
    }),
  ),
  ...Object.values(PROBATION_TRANSITIONS).flatMap((row) =>
    row.from.map((from): StageMove => [from, row.to]),
  ),
];

const undone: readonly StageMove[] =
  PIPELINE_TRANSITIONS.UNDO_REJECT.from.flatMap((closed: Stage) =>
    forward
      .filter(([, to]) => to === closed)
      .map(([from]): StageMove => [closed, from]),
  );

const moves: ReadonlySet<string> = new Set(
  [...forward, ...undone]
    .filter(([from, to]) => from !== to)
    .map(([from, to]) => `${from}>${to}`),
);

export const isStageMove = (from: Stage, to: Stage): boolean =>
  moves.has(`${from}>${to}`);
