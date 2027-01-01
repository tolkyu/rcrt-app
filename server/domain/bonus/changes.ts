import { kyivDate } from '../../../lib/kyiv-date';
import type { Clock } from '../clock';
import type { KyivDate } from '../pipeline/working-days';
import { addCalendarMonths } from './months';
import type {
  BonusSnapshot,
  ChangeFacts,
  ChangeRefusal,
  ProposedChange,
} from './types';

const MONTHS_BETWEEN_VACANCY_CHANGES = 2;
const CORRECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface LatestVacancyChange {
  readonly id: string;
  readonly direct: boolean;
  readonly anchorAt: Date;
}

export const isCorrectable = (
  latest: LatestVacancyChange | null,
  now: Date,
): latest is LatestVacancyChange =>
  latest !== null &&
  latest.direct &&
  now.getTime() - latest.anchorAt.getTime() < CORRECTION_WINDOW_MS;

export function nextVacancyChangeOn(
  lastApprovedAt: Date | null,
): KyivDate | null {
  return lastApprovedAt === null
    ? null
    : addCalendarMonths(
        kyivDate(lastApprovedAt),
        MONTHS_BETWEEN_VACANCY_CHANGES,
      );
}

const sameSnapshot = (a: BonusSnapshot, b: BonusSnapshot) =>
  a.override === b.override &&
  a.amountMinor === b.amountMinor &&
  a.scheme === b.scheme;

function changesNothing(
  { target, current }: ChangeFacts,
  change: ProposedChange,
): boolean {
  switch (change.mode) {
    case 'SET':
      return (
        (target === 'POSITION' || current.override) &&
        current.amountMinor === change.amountMinor &&
        (change.scheme ?? current.scheme) === current.scheme
      );
    case 'REMOVE':
      return (
        (target === 'POSITION' || current.override) &&
        current.amountMinor === null
      );
    case 'INHERIT':
      return !current.override;
  }
}

export function changeRefusal(
  facts: ChangeFacts,
  change: ProposedChange,
  clock: Clock,
): ChangeRefusal | null {
  if (
    facts.target === 'VACANCY' &&
    (facts.deleted || (facts.status !== 'OPEN' && facts.status !== 'ON_HOLD'))
  )
    return { code: 'VACANCY_NOT_OPEN' };
  if (change.intent === 'REQUEST' && change.scheme !== null)
    return { code: 'SCHEME_NOT_ALLOWED' };
  if (change.intent === 'REQUEST' && facts.pendingRequest)
    return { code: 'BONUS_REQUEST_PENDING' };
  if (!sameSnapshot(facts.current, change.expected))
    return {
      code: change.intent === 'APPROVE' ? 'BONUS_REQUEST_STALE' : 'STALE_STATE',
    };
  if (
    facts.target === 'POSITION' &&
    change.mode === 'SET' &&
    change.intent !== 'REQUEST' &&
    (change.scheme ?? facts.current.scheme) === null
  )
    return { code: 'SCHEME_REQUIRED' };
  if (
    facts.target === 'VACANCY' &&
    change.mode !== 'INHERIT' &&
    facts.positionScheme === null
  )
    return { code: 'POSITION_SCHEME_MISSING' };
  if (changesNothing(facts, change)) return { code: 'NOTHING_CHANGED' };
  if (facts.target === 'POSITION') return null;
  const nextChangeOn = nextVacancyChangeOn(facts.lastApprovedAt);
  return nextChangeOn !== null && kyivDate(clock.now()) < nextChangeOn
    ? { code: 'BONUS_CHANGE_TOO_SOON', nextChangeOn }
    : null;
}
