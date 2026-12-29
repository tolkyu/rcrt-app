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

export function changeRefusal(
  facts: ChangeFacts,
  change: ProposedChange,
  clock: Clock,
): ChangeRefusal | null {
  if (
    facts.target === 'VACANCY' &&
    (facts.deleted || facts.status === 'FILLED' || facts.status === 'CANCELLED')
  )
    return { code: 'VACANCY_NOT_OPEN' };
  if (change.intent === 'REQUEST' && facts.pendingRequest)
    return { code: 'BONUS_REQUEST_PENDING' };
  if (!sameSnapshot(facts.current, change.expected))
    return {
      code: change.intent === 'APPROVE' ? 'BONUS_REQUEST_STALE' : 'STALE_STATE',
    };
  if (facts.target === 'POSITION')
    return change.mode === 'SET' &&
      change.intent !== 'REQUEST' &&
      (change.scheme ?? facts.current.scheme) === null
      ? { code: 'SCHEME_REQUIRED' }
      : null;
  if (change.mode !== 'INHERIT' && facts.positionScheme === null)
    return { code: 'POSITION_SCHEME_MISSING' };
  const nextChangeOn = nextVacancyChangeOn(facts.lastApprovedAt);
  return nextChangeOn !== null && kyivDate(clock.now()) < nextChangeOn
    ? { code: 'BONUS_CHANGE_TOO_SOON', nextChangeOn }
    : null;
}
