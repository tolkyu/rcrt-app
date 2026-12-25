import type { RoutingWarning } from '../../../lib/routing-warnings';
import type { Clock } from '../../domain/clock';
import type { TlRejection } from '../../domain/routing/rank';
import { pendingWarnings } from '../../domain/routing/warnings';
import type { DbExecutor } from '../../db';
import { ConflictError } from '../../http/errors';
import { findRoutingSettings } from '../../repositories/application-routing';
import { hasActiveElsewhere } from '../../repositories/routing-submit';
import { listTlRejections } from '../../repositories/tl-rejection';

async function loadHistory(
  db: DbExecutor,
  facts: {
    readonly candidateId: string;
    readonly positionId: string | null;
    readonly verticalId: string;
  },
) {
  const { candidateId, positionId } = facts;
  const [rejections, { cooldownDays }] = await Promise.all([
    positionId ? listTlRejections(db, { candidateId, positionId }) : [],
    findRoutingSettings(db, facts.verticalId),
  ]);
  return { rejections, cooldownDays };
}

export async function warningsFor(
  db: DbExecutor,
  clock: Clock,
  facts: {
    readonly candidateId: string;
    readonly positionId: string | null;
    readonly verticalId: string;
    readonly teamLeadId: string | null;
    readonly acknowledged: readonly RoutingWarning[];
    readonly history?: {
      readonly rejections: readonly TlRejection[];
      readonly cooldownDays: number;
    };
  },
) {
  const { candidateId, positionId } = facts;
  const [{ rejections, cooldownDays }, activeElsewhere] = await Promise.all([
    facts.history ?? loadHistory(db, facts),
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
  const warnings = await warningsFor(...args);
  const [first] = warnings;
  if (!first) return;
  const rejected = warnings.find((warning) => 'rejectedOn' in warning);
  throw new ConflictError(first.code, [], {
    pending: warnings.map((warning) => warning.code).join(','),
    ...(rejected ? { rejectedOn: rejected.rejectedOn } : {}),
  });
}
