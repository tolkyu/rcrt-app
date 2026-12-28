import type { SQLWrapper } from 'drizzle-orm';
import { z } from 'zod';
import {
  isHrStage,
  type APPLICATION_STAGES,
} from '../../../lib/candidate-options';
import type { DbExecutor } from '../../db';
import {
  findHandedOverPayload,
  hrOfVertical,
  listActiveInVertical,
} from '../../repositories/event-addressees';

export interface Addressed {
  readonly recipientUserIds?: string[];
}

export type ActiveLookup = typeof listActiveInVertical;

export async function preloadedLookup(
  tx: DbExecutor,
  verticalId: string,
  userIds: readonly string[],
): Promise<ActiveLookup> {
  const active =
    userIds.length === 0
      ? []
      : await listActiveInVertical(tx, verticalId, [...new Set(userIds)]);
  return async (...[, , wanted]) => active.filter((id) => wanted.includes(id));
}

export async function addressees(
  tx: DbExecutor,
  input: {
    readonly verticalId: string;
    readonly actorId: string | null;
    readonly userIds: readonly (string | null)[];
    readonly among?: SQLWrapper;
  },
  find: ActiveLookup = listActiveInVertical,
): Promise<Addressed> {
  const wanted = input.userIds.filter(
    (id): id is string => id !== null && id !== input.actorId,
  );
  if (wanted.length === 0 && !input.among) return {};
  const recipientUserIds = await find(
    tx,
    input.verticalId,
    wanted,
    input.among,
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
    readonly cancelledHrId?: string | null;
  },
  find?: ActiveLookup,
): Promise<Addressed> {
  const result =
    change.via === 'TL_INTERVIEW_PASS' || change.via === 'TL_INTERVIEW_REJECT';
  const userIds = result
    ? [change.ownerId, change.onBehalf ? change.teamLeadId : null]
    : change.via === 'SUBMIT_TO_TL'
      ? [change.submittedToId]
      : change.via === 'SCHEDULE_TL_INTERVIEW'
        ? [change.teamLeadId]
        : change.via === 'TL_DECLINE'
          ? [change.onBehalf ? change.teamLeadId : null]
          : isHrStage(change.from) &&
              (change.via === null ||
                change.via === 'MOVE_BACK' ||
                change.via === 'FIRST_DAY_NO_SHOW')
            ? [change.ownerId, change.teamLeadId, change.cancelledHrId ?? null]
            : change.via !== null
              ? []
              : change.to === 'REJECTED'
                ? [change.ownerId]
                : change.to === 'WITHDRAWN' &&
                    TEAM_LEAD_STAGES.includes(change.from)
                  ? [change.teamLeadId]
                  : [];
  return addressees(
    tx,
    {
      verticalId: change.verticalId,
      actorId: change.actorId,
      userIds,
      ...(change.via === 'TL_INTERVIEW_PASS'
        ? { among: hrOfVertical(tx, change.verticalId, change.actorId) }
        : {}),
    },
    find,
  );
}

const stored = z.object({ recipientUserIds: z.array(z.uuid()).optional() });

export async function handedOverAddressees(
  tx: DbExecutor,
  applicationId: string,
  actorId: string,
): Promise<Addressed> {
  const payload = await findHandedOverPayload(tx, applicationId);
  const { recipientUserIds } = stored.parse(payload ?? {});
  const others = recipientUserIds?.filter((id) => id !== actorId) ?? [];
  return others.length > 0 ? { recipientUserIds: others } : {};
}
