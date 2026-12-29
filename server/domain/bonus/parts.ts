import { BONUS_PART_KINDS } from '../../../lib/bonus-options';
import { kyivDate } from '../../../lib/kyiv-date';
import type { Stage } from '../../authz/types';
import type { Clock } from '../clock';
import {
  addCalendarDays,
  calendarDaysBetween,
  type KyivDate,
} from '../pipeline/working-days';
import { ownPassFrom } from '../probation/period';
import { isRehireBlocked } from './rehire';
import { splitBonus } from './terms';
import type {
  BonusFacts,
  BonusShare,
  PartKind,
  PartRow,
  PartWrite,
} from './types';

const CLOSED_STAGES: ReadonlySet<Stage> = new Set([
  'REJECTED',
  'WITHDRAWN',
  'PROBATION_FAILED',
]);
const HIRING_STAGES: ReadonlySet<Stage> = new Set([
  'OFFER',
  'PROBATION',
  'PROBATION_PASSED',
]);

const later = (a: KyivDate, b: KyivDate): KyivDate => (a > b ? a : b);

function periodOf({ probation, acceptedOffer }: BonusFacts) {
  if (probation)
    return {
      startDate: probation.startDate,
      plannedEndDate: probation.plannedEndDate,
      days:
        calendarDaysBetween(probation.startDate, probation.plannedEndDate) + 1,
    };
  return acceptedOffer
    ? {
        startDate: acceptedOffer.startOn,
        plannedEndDate: addCalendarDays(
          acceptedOffer.startOn,
          acceptedOffer.days - 1,
        ),
        days: acceptedOffer.days,
      }
    : null;
}

type Period = NonNullable<ReturnType<typeof periodOf>>;

function duePart(
  share: BonusShare,
  facts: BonusFacts,
  period: Period,
  clock: Clock,
): PartRow {
  const { probation, fixedOn } = facts;
  const dueOn = ownPassFrom(period);
  const passed = probation?.status === 'PASSED';
  const endOn = probation?.actualEndDate ?? period.plannedEndDate;
  const expectedOn =
    share.kind === 'DAY_30' || (passed && endOn < dueOn)
      ? dueOn
      : period.plannedEndDate;
  const planned: PartRow = {
    ...share,
    state: 'PLANNED',
    expectedOn,
    earnedOn: null,
    recipientId: null,
    recipientIsAdmin: false,
    cancelledAt: null,
  };
  if (!probation || (share.kind === 'PASS' && !passed)) return planned;
  const closedOn = kyivDate(probation.closedAt ?? clock.now());
  const reachedOn = passed ? kyivDate(clock.now()) : closedOn;
  if (reachedOn < dueOn) return planned;
  const earnedOn = later(
    share.kind === 'DAY_30'
      ? dueOn
      : endOn < dueOn
        ? later(closedOn, dueOn)
        : endOn,
    fixedOn,
  );
  const owner = ownerOn(facts, earnedOn);
  if (owner.isAdmin) return cancelled(planned, owner, clock);
  return { ...planned, state: 'EARNED', earnedOn, recipientId: owner.id };
}

interface Owner {
  readonly id: string;
  readonly isAdmin: boolean;
}

const currentOwner = ({ ownerId, ownerIsAdmin }: BonusFacts): Owner => ({
  id: ownerId,
  isAdmin: ownerIsAdmin,
});

function ownerOn(facts: BonusFacts, day: KyivDate): Owner {
  const next = facts.reassignments.find((change) => change.on > day);
  return next
    ? { id: next.from, isAdmin: next.fromIsAdmin }
    : currentOwner(facts);
}

function cancelled(
  part: PartRow,
  owner: Owner,
  clock: Clock,
): PartRow {
  return {
    ...part,
    state: 'CANCELLED',
    earnedOn: null,
    recipientId: owner.id,
    recipientIsAdmin: owner.isAdmin,
    cancelledAt: clock.now(),
  };
}

const lostByAdmin = (row: PartRow, period: Period) =>
  row.kind === 'DAY_30' &&
  row.state === 'CANCELLED' &&
  row.recipientIsAdmin &&
  row.cancelledAt !== null &&
  kyivDate(row.cancelledAt) >= ownPassFrom(period);

const samePlan = (a: PartRow, b: PartRow) =>
  a.state === b.state &&
  a.amountMinor === b.amountMinor &&
  a.expectedOn === b.expectedOn;

function partWrite(
  kind: PartKind,
  row: PartRow | undefined,
  facts: BonusFacts,
  clock: Clock,
): PartWrite | null {
  const drop: PartWrite | null =
    row?.state === 'PLANNED' ? { type: 'delete', kind } : null;
  if (!facts.terms) return drop;
  const cancel: PartWrite | null =
    row?.state === 'PLANNED'
      ? { type: 'update', part: cancelled(row, currentOwner(facts), clock) }
      : null;
  if (
    isRehireBlocked(
      facts.formerEmployee,
      facts.formerEmployeeLeftOn,
      facts.addedOn,
    ) ||
    isRehireBlocked(
      facts.priorProbationEndedOn !== null,
      facts.priorProbationEndedOn,
      facts.addedOn,
    )
  )
    return cancel;
  const closed = CLOSED_STAGES.has(facts.stage);
  const period = periodOf(facts);
  if (!closed && (!HIRING_STAGES.has(facts.stage) || !period)) return drop;
  const share = splitBonus(facts.terms).find((item) => item.kind === kind);
  if (!share || !period) return closed ? cancel : drop;
  if (row?.state === 'EARNED' || row?.state === 'PAID') return null;
  const next = duePart(share, facts, period, clock);
  if (row && next.state === 'EARNED' && lostByAdmin(row, period)) return null;
  if (closed) {
    const settled = next.state !== 'PLANNED' && kind === 'DAY_30';
    if (!row) return settled ? { type: 'insert', part: next } : null;
    if (row.state === 'CANCELLED')
      return settled && next.state === 'EARNED'
        ? { type: 'update', part: next }
        : null;
    return settled ? { type: 'update', part: next } : cancel;
  }
  if (!row) return { type: 'insert', part: next };
  const stillCancelled =
    row.state === 'CANCELLED' && next.state === 'CANCELLED';
  return stillCancelled || samePlan(row, next)
    ? null
    : { type: 'update', part: next };
}

export function planPartWrites(
  facts: BonusFacts,
  existing: readonly PartRow[],
  clock: Clock,
): readonly PartWrite[] {
  return BONUS_PART_KINDS.flatMap((kind) => {
    const row = existing.find((part) => part.kind === kind);
    const passUndone =
      kind === 'PASS' &&
      row?.state === 'EARNED' &&
      facts.probation?.status === 'ACTIVE';
    if (!passUndone) return partWrite(kind, row, facts, clock) ?? [];
    const reopened: PartRow = {
      ...row,
      state: 'PLANNED',
      earnedOn: null,
      recipientId: null,
      recipientIsAdmin: false,
    };
    const next = partWrite(kind, reopened, facts, clock);
    if (next?.type === 'update' && next.part.state === 'PLANNED') return [next];
    const reopen: PartWrite = { type: 'update', part: reopened };
    return next ? [reopen, next] : [reopen];
  });
}
