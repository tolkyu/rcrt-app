import type { APPLICATION_STAGES } from '../../../lib/candidate-options';
import type { VACANCY_STATUSES } from '../../../lib/vacancy-filters';

export type VacancyStatus = (typeof VACANCY_STATUSES)[number];
export const VACANCY_STATUS_ACTIONS = [
  'HOLD',
  'RESUME',
  'CANCEL',
  'REOPEN',
] as const;
export type VacancyStatusAction = (typeof VACANCY_STATUS_ACTIONS)[number];

export interface VacancyTransition {
  readonly from: readonly VacancyStatus[];
  readonly to: VacancyStatus;
  readonly permission:
    'vacancy.hold' | 'vacancy.resume' | 'vacancy.cancel' | 'vacancy.reopen';
  readonly repeatOn: readonly VacancyStatus[];
}
export const VACANCY_TRANSITIONS: Readonly<
  Record<VacancyStatusAction, VacancyTransition>
> = {
  HOLD: {
    from: ['OPEN'],
    to: 'ON_HOLD',
    permission: 'vacancy.hold',
    repeatOn: ['ON_HOLD'],
  },
  RESUME: {
    from: ['ON_HOLD'],
    to: 'OPEN',
    permission: 'vacancy.resume',
    repeatOn: ['OPEN'],
  },
  CANCEL: {
    from: ['OPEN', 'ON_HOLD'],
    to: 'CANCELLED',
    permission: 'vacancy.cancel',
    repeatOn: [],
  },
  REOPEN: {
    from: ['FILLED'],
    to: 'OPEN',
    permission: 'vacancy.reopen',
    repeatOn: ['OPEN'],
  },
};
export function transitionTarget(
  status: VacancyStatus,
  action: VacancyStatusAction,
): VacancyStatus | null {
  const transition = VACANCY_TRANSITIONS[action];
  return transition.from.includes(status) ? transition.to : null;
}
export const actionsFrom = (
  status: VacancyStatus,
): readonly VacancyStatusAction[] =>
  VACANCY_STATUS_ACTIONS.filter(
    (action) => transitionTarget(status, action) !== null,
  );
export const isRepeat = (
  status: VacancyStatus,
  action: VacancyStatusAction,
): boolean => VACANCY_TRANSITIONS[action].repeatOn.includes(status);

const FILLABLE_STATUSES: readonly VacancyStatus[] = ['OPEN', 'ON_HOLD'];
const PLACE_STAGES: readonly (typeof APPLICATION_STAGES)[number][] = [
  'PROBATION',
  'PROBATION_PASSED',
];

type StageCounters = readonly {
  readonly stage: (typeof APPLICATION_STAGES)[number];
  readonly count: number;
}[];

export const allPlacesTaken = (
  headcount: number,
  counters: StageCounters,
): boolean =>
  counters
    .filter(({ stage }) => PLACE_STAGES.includes(stage))
    .reduce((taken, { count }) => taken + count, 0) >= headcount;

export const fillsVacancy = (
  vacancy: { readonly status: VacancyStatus; readonly headcount: number },
  counters: StageCounters,
): boolean =>
  FILLABLE_STATUSES.includes(vacancy.status) &&
  allPlacesTaken(vacancy.headcount, counters);
