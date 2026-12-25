import { kyivDate } from '../../../lib/kyiv-date';
import { kyivDayAfter } from '../../../lib/pipeline-dates';
import type { VacancyStatus } from '../../authz/types';
import type { Clock } from '../clock';

export interface RoutingVacancy {
  readonly id: string;
  readonly status: VacancyStatus;
  readonly deleted: boolean;
  readonly teamLeadId: string | null;
  readonly teamLeadEligible: boolean;
  readonly override: number | null;
  readonly leadPriority: number | null;
  readonly headcount: number;
  readonly committedCount: number;
  readonly createdAt: Date;
}

export interface TlRejection {
  readonly teamLeadId: string;
  readonly rejectedAt: Date;
}

export type SkipReason =
  | 'DELETED'
  | 'NOT_OPEN'
  | 'NO_TEAM_LEAD'
  | 'FULL'
  | 'SOURCE_VACANCY'
  | 'REJECTED_RECENTLY';

export interface RankedVacancy {
  readonly id: string;
  readonly priority: number | null;
  readonly skip: SkipReason | null;
}

export interface RoutingInput {
  readonly vacancies: readonly RoutingVacancy[];
  readonly rejections: readonly TlRejection[];
  readonly cooldownDays: number;
  readonly sourceVacancyId: string | null;
}

const priorityOf = (vacancy: RoutingVacancy) =>
  vacancy.override ?? vacancy.leadPriority;

const sortKey = (vacancy: RoutingVacancy) =>
  priorityOf(vacancy) ?? Number.MAX_SAFE_INTEGER;

const compare = (a: RoutingVacancy, b: RoutingVacancy) =>
  sortKey(a) - sortKey(b) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  Number(a.id > b.id) - Number(a.id < b.id);

export const rejectionIsRecent = (
  rejectedAt: Date,
  cooldownDays: number,
  clock: Clock,
) =>
  kyivDate(clock.now()) < kyivDayAfter(rejectedAt.toISOString(), cooldownDays);

function recentlyRejecting(
  { rejections, cooldownDays }: RoutingInput,
  clock: Clock,
): ReadonlySet<string> {
  return new Set(
    rejections
      .filter(({ rejectedAt }) =>
        rejectionIsRecent(rejectedAt, cooldownDays, clock),
      )
      .map(({ teamLeadId }) => teamLeadId),
  );
}

function skipOf(
  vacancy: RoutingVacancy,
  sourceVacancyId: string | null,
  rejecting: ReadonlySet<string>,
): SkipReason | null {
  if (vacancy.deleted) return 'DELETED';
  if (vacancy.status !== 'OPEN') return 'NOT_OPEN';
  if (vacancy.teamLeadId === null || !vacancy.teamLeadEligible)
    return 'NO_TEAM_LEAD';
  if (vacancy.committedCount >= vacancy.headcount) return 'FULL';
  if (vacancy.id === sourceVacancyId) return 'SOURCE_VACANCY';
  return rejecting.has(vacancy.teamLeadId) ? 'REJECTED_RECENTLY' : null;
}

export function rankGroup(
  input: RoutingInput,
  clock: Clock,
): readonly RankedVacancy[] {
  const rejecting = recentlyRejecting(input, clock);
  return [...input.vacancies].sort(compare).map((vacancy) => ({
    id: vacancy.id,
    priority: priorityOf(vacancy),
    skip: skipOf(vacancy, input.sourceVacancyId, rejecting),
  }));
}

export function nextVacancy(
  input: RoutingInput,
  clock: Clock,
): RankedVacancy | null {
  return rankGroup(input, clock).find(({ skip }) => skip === null) ?? null;
}
