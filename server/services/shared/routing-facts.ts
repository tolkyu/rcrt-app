import type { RoutingWarning } from '../../../lib/routing-warnings';
import type { Clock } from '../../domain/clock';
import { pendingWarnings } from '../../domain/routing/warnings';
import type { DbExecutor } from '../../db';
import { ConflictError } from '../../http/errors';
import {
  findCooldownDays,
  hasActiveElsewhere,
} from '../../repositories/routing-submit';
import { listTlRejections } from '../../repositories/tl-rejection';

export async function warningsFor(
  db: Pick<DbExecutor, 'select'>,
  clock: Clock,
  facts: {
    readonly candidateId: string;
    readonly positionId: string | null;
    readonly teamLeadId: string | null;
    readonly acknowledged: readonly RoutingWarning[];
  },
) {
  const { candidateId, positionId } = facts;
  const [rejections, cooldownDays, activeElsewhere] = await Promise.all([
    positionId ? listTlRejections(db, { candidateId, positionId }) : [],
    findCooldownDays(db),
    hasActiveElsewhere(db, candidateId, positionId),
  ]);
  return pendingWarnings(
    {
      teamLeadId: facts.teamLeadId,
      acknowledged: facts.acknowledged,
      rejections,
      cooldownDays,
      activeElsewhere,
    },
    clock,
  );
}

export async function assertWarningsAcknowledged(
  ...args: Parameters<typeof warningsFor>
) {
  const [warning] = await warningsFor(...args);
  if (!warning) return;
  throw new ConflictError(
    warning.code,
    [],
    'rejectedOn' in warning ? { rejectedOn: warning.rejectedOn } : {},
  );
}
