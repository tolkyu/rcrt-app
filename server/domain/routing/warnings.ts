import type { RoutingWarning } from '../../../lib/routing-warnings';
import { kyivDate } from '../../../lib/kyiv-date';
import type { Clock } from '../clock';
import { rejectionIsRecent, type TlRejection } from './rank';

export type PendingWarning =
  | { readonly code: 'TL_REJECTED_RECENTLY'; readonly rejectedOn: string }
  | { readonly code: 'ACTIVE_IN_OTHER_GROUP' };

export function pendingWarnings(
  facts: {
    readonly teamLeadId: string | null;
    readonly rejections: readonly TlRejection[];
    readonly cooldownDays: number;
    readonly activeElsewhere: boolean;
    readonly acknowledged: readonly RoutingWarning[];
  },
  clock: Clock,
): readonly PendingWarning[] {
  const latest = facts.rejections
    .filter(
      (row) =>
        row.teamLeadId === facts.teamLeadId &&
        rejectionIsRecent(row.rejectedAt, facts.cooldownDays, clock),
    )
    .map((row) => row.rejectedAt)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const warnings: PendingWarning[] = [];
  if (latest)
    warnings.push({
      code: 'TL_REJECTED_RECENTLY',
      rejectedOn: kyivDate(latest),
    });
  if (facts.activeElsewhere) warnings.push({ code: 'ACTIVE_IN_OTHER_GROUP' });
  return warnings.filter(
    (warning) => !facts.acknowledged.includes(warning.code),
  );
}
