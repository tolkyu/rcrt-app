import { kyivDate } from '../../../lib/kyiv-date';
import type { WriteContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { planPartWrites } from '../../domain/bonus/parts';
import { partSteps, type StoredPart } from '../../domain/bonus/part-events';
import type { BonusFacts, PartKind } from '../../domain/bonus/types';
import { appendEvent } from '../../events';
import {
  deleteBonusPart,
  findBonusFacts,
  insertBonusPart,
  lockBonusParts,
  updateBonusPart,
} from '../../repositories/bonus-part';

type FactsRow = NonNullable<Awaited<ReturnType<typeof findBonusFacts>>>;

function bonusFacts(row: FactsRow): BonusFacts | null {
  const { amountMinor, scheme, fixedAt } = row;
  const terms =
    amountMinor === null || scheme === null ? null : { amountMinor, scheme };
  if (fixedAt === null || (!terms && !row.hasParts)) return null;
  return {
    stage: row.stage,
    terms,
    reassignments: row.reassignments,
    ownerId: row.ownerId,
    ownerIsAdmin: row.ownerIsAdmin,
    addedOn: kyivDate(row.addedAt),
    fixedOn: kyivDate(fixedAt),
    acceptedOffer:
      row.offerStartOn === null || row.offerDays === null
        ? null
        : { startOn: row.offerStartOn, days: row.offerDays },
    probation:
      row.probationStatus === null
        ? null
        : {
            status: row.probationStatus,
            startDate: row.probationStartDate!,
            plannedEndDate: row.probationPlannedEndDate!,
            actualEndDate: row.probationActualEndDate,
            closedAt: row.probationClosedAt,
          },
    formerEmployee: row.formerEmployee,
    formerEmployeeLeftOn: row.formerEmployeeLeftOn,
    priorProbationEndedOn: row.priorProbationEndedOn,
  };
}

const described = (part: StoredPart) => ({
  partId: part.id,
  kind: part.kind,
  amountMinor: String(part.amountMinor),
});

export async function syncBonusParts(
  tx: DbExecutor,
  ctx: WriteContext,
  applicationId: string,
): Promise<boolean> {
  const row = await findBonusFacts(tx, applicationId);
  const facts = row && bonusFacts(row);
  if (!row || !facts) return false;
  const existing = await lockBonusParts(tx, applicationId);
  const writes = planPartWrites(facts, existing, ctx.clock);
  if (!writes.length) return false;
  const now = ctx.clock.now();
  const inserted = new Map<PartKind, string>();
  for (const write of writes) {
    if (write.type === 'delete')
      await deleteBonusPart(tx, applicationId, write.kind);
    else if (write.type === 'update')
      await updateBonusPart(tx, applicationId, write.part, now);
    else
      inserted.set(
        write.part.kind,
        await insertBonusPart(
          tx,
          { applicationId, verticalId: row.verticalId },
          write.part,
          now,
        ),
      );
  }
  const envelope = {
    subjectType: 'application',
    subjectId: applicationId,
    verticalId: row.verticalId,
    vacancyId: row.vacancyId,
    candidateId: row.candidateId,
    applicationId,
    sensitivity: 'BONUS',
  } as const;
  const { created, changed } = partSteps(existing, writes, inserted);
  if (created.length)
    await appendEvent(tx, ctx, {
      ...envelope,
      type: 'bonus.parts_created',
      payload: {
        parts: created.map((part) => ({
          ...described(part),
          expectedOn: part.expectedOn,
        })),
        recipientUserIds: [row.ownerId],
      },
    });
  for (const { type, part } of changed) {
    const payload = {
      ...described(part),
      recipientUserIds: [part.recipientId ?? row.ownerId],
    };
    await appendEvent(
      tx,
      ctx,
      type === 'bonus.earned'
        ? {
            ...envelope,
            type,
            payload: { ...payload, earnedOn: part.earnedOn! },
          }
        : { ...envelope, type, payload },
    );
  }
  return true;
}
