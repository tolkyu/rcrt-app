import { z } from 'zod';
import type { APPLICATION_STAGES } from '../../../lib/candidate-options';
import type { DbExecutor } from '../../db';
import {
  findHandedOverPayload,
  listActiveInVertical,
} from '../../repositories/event-addressees';

export interface Addressed {
  readonly recipientUserIds?: string[];
}

export async function addressees(
  tx: DbExecutor,
  input: {
    readonly verticalId: string;
    readonly actorId: string | null;
    readonly userIds: readonly (string | null)[];
  },
): Promise<Addressed> {
  const wanted = input.userIds.filter(
    (id): id is string => id !== null && id !== input.actorId,
  );
  if (wanted.length === 0) return {};
  const recipientUserIds = await listActiveInVertical(
    tx,
    input.verticalId,
    wanted,
  );
  return recipientUserIds.length > 0 ? { recipientUserIds } : {};
}

type Stage = (typeof APPLICATION_STAGES)[number];

const TEAM_LEAD_STAGES: readonly Stage[] = [
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
];

export function stageAddressees(
  tx: DbExecutor,
  change: {
    readonly via: string | null;
    readonly from: Stage;
    readonly to: Stage;
    readonly verticalId: string;
    readonly actorId: string;
    readonly ownerId: string;
    readonly teamLeadId: string | null;
    readonly submittedToId: string | null;
    readonly onBehalf: boolean;
  },
): Promise<Addressed> {
  const userIds =
    change.via === 'SUBMIT_TO_TL'
      ? [change.submittedToId]
      : change.via === 'TL_DECLINE'
        ? [change.onBehalf ? change.teamLeadId : null]
        : change.via !== null
          ? []
          : change.to === 'REJECTED'
            ? [change.ownerId]
            : change.to === 'WITHDRAWN' &&
                TEAM_LEAD_STAGES.includes(change.from)
              ? [change.teamLeadId]
              : [];
  return addressees(tx, {
    verticalId: change.verticalId,
    actorId: change.actorId,
    userIds,
  });
}

const stored = z.object({ recipientUserIds: z.array(z.uuid()).optional() });

export async function handedOverAddressees(
  tx: DbExecutor,
  applicationId: string,
): Promise<Addressed> {
  const payload = await findHandedOverPayload(tx, applicationId);
  const { recipientUserIds } = stored.parse(payload ?? {});
  return recipientUserIds ? { recipientUserIds } : {};
}
