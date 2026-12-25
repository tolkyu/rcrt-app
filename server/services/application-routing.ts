import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  TL_ESCALATE_WORKING_DAYS,
  TL_REMIND_WORKING_DAYS,
} from '../../lib/interview-options';
import { kyivDate } from '../../lib/kyiv-date';
import { writeAudit } from '../audit';
import { stageOrdinal, type VerticalId } from '../authz/types';
import type { WriteContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { addWorkingDays } from '../domain/pipeline/working-days';
import { handoverStep } from '../domain/routing/handover';
import { nextVacancy } from '../domain/routing/rank';
import { appendEvent } from '../events';
import {
  findActiveInGroup,
  touchCandidateActivity,
} from '../repositories/application';
import type { HandoverOffer } from '../repositories/application-handover';
import {
  findRoutingSettings,
  findScreeningData,
  type lockRoutingCandidate,
} from '../repositories/application-routing';
import { listRoutingGroup } from '../repositories/routing-group';
import { listTlRejections } from '../repositories/tl-rejection';
import { addressees } from './shared/addressees';
import { insertPipelineApplication } from './shared/insert-pipeline-application';

export interface RejectedApplication {
  readonly id: string;
  readonly candidateId: string;
  readonly vacancyId: string;
  readonly verticalId: string;
  readonly positionId: string | null;
  readonly ownerId: string;
  readonly sourcerId: string;
  readonly sourceType: 'DIRECT' | 'POSITION' | 'ROUTED';
  readonly teamLeadId: string | null;
  readonly tlRejectedAt: Date | null;
  readonly closedBy: string | null;
}

interface RoutingTarget {
  readonly vacancyId: string;
  readonly fromTeamLeadId: string;
  readonly toTeamLeadId: string;
  readonly positionId: string;
}

export interface RoutingPlan {
  readonly offer: HandoverOffer | null;
  readonly target: RoutingTarget | null;
}

const screeningPii = z.record(z.string(), z.json());
const NOTHING: RoutingPlan = { offer: null, target: null };

export async function loadRouting(
  db: DbExecutor,
  source: {
    readonly candidateId: string;
    readonly vacancyId: string | null;
    readonly verticalId: string;
    readonly positionId: string;
  },
  lockedVacancyIds?: readonly string[],
) {
  const { candidateId, positionId, verticalId } = source;
  const [group, rejections, settings] = await Promise.all([
    listRoutingGroup(db, { positionId, verticalId }),
    listTlRejections(db, { candidateId, positionId }),
    findRoutingSettings(db, verticalId),
  ]);
  const vacancies = lockedVacancyIds
    ? group.filter(({ id }) => lockedVacancyIds.includes(id))
    : group;
  return {
    input: {
      vacancies,
      rejections,
      cooldownDays: settings.cooldownDays,
      sourceVacancyId: source.vacancyId,
    },
    settings,
  };
}

export async function planRouting(
  tx: DbExecutor,
  row: RejectedApplication,
  facts: {
    readonly candidate: Awaited<ReturnType<typeof lockRoutingCandidate>>;
    readonly lockedVacancyIds: readonly string[];
    readonly isEligibleSourcer: (
      userId: string,
      verticalId: VerticalId,
    ) => boolean;
  },
  now: Date,
): Promise<RoutingPlan> {
  const { positionId, teamLeadId: fromTeamLeadId } = row;
  if (row.tlRejectedAt === null || !positionId || !fromTeamLeadId)
    return NOTHING;
  const source = { ...row, positionId };
  const [{ input, settings }, active] = await Promise.all([
    loadRouting(tx, source, facts.lockedVacancyIds),
    findActiveInGroup(tx, row.candidateId, positionId),
  ]);
  const next = nextVacancy(input, { now: () => now });
  const { candidate } = facts;
  const step = handoverStep({
    teamLeadRejected: true,
    candidateAvailable:
      candidate !== null &&
      candidate.deletedAt === null &&
      candidate.mergedIntoId === null &&
      candidate.verticalId === row.verticalId,
    activeInGroup: active !== null,
    hasNext: next !== null,
    ownerEligible: facts.isEligibleSourcer(
      row.ownerId,
      row.verticalId as VerticalId,
    ),
    autoRouting: settings.autoRouting,
    sourceType: row.sourceType,
  });
  if (step === 'NONE') return NOTHING;
  if (step !== 'ROUTE') return { offer: step, target: null };
  const target = input.vacancies.find(({ id }) => id === next?.id);
  if (!target?.teamLeadId) return NOTHING;
  return {
    offer: null,
    target: {
      vacancyId: target.id,
      fromTeamLeadId,
      toTeamLeadId: target.teamLeadId,
      positionId,
    },
  };
}

export async function routeToSuccessor(
  tx: DbExecutor,
  writer: WriteContext,
  row: RejectedApplication,
  target: RoutingTarget,
  now: Date,
  manual?: { readonly id: string; readonly actorId: string },
) {
  const today = kyivDate(now);
  const screening = await findScreeningData(tx, row.id);
  const successor = await insertPipelineApplication(tx, writer, {
    id: manual?.id ?? randomUUID(),
    createdBy: manual?.actorId ?? null,
    candidateId: row.candidateId,
    vacancyId: target.vacancyId,
    verticalId: row.verticalId,
    positionId: target.positionId,
    teamLeadId: target.toTeamLeadId,
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: stageOrdinal('SUBMITTED_TO_TL') + 1,
    tlDecision: 'PENDING',
    ownerId: row.ownerId,
    sourcerId: row.sourcerId,
    sourceType: 'ROUTED',
    routedFromApplicationId: row.id,
    submittedAt: now,
    tlRemindOn: addWorkingDays(today, TL_REMIND_WORKING_DAYS),
    tlEscalateOn: addWorkingDays(today, TL_ESCALATE_WORKING_DAYS),
    stageEnteredAt: now,
    lastActivityAt: now,
    createdAt: now,
    updatedAt: now,
  });
  const subject = {
    subjectType: 'application',
    subjectId: successor.id,
    verticalId: successor.verticalId,
    vacancyId: successor.vacancyId,
    candidateId: successor.candidateId,
    applicationId: successor.id,
  } as const;
  const hop = {
    fromTeamLeadId: target.fromTeamLeadId,
    toTeamLeadId: target.toTeamLeadId,
    mode: manual ? 'MANUAL' : 'AUTO',
  } as const;
  const recipients = await addressees(tx, {
    verticalId: row.verticalId,
    actorId: manual?.actorId ?? row.closedBy,
    userIds: [row.ownerId, target.toTeamLeadId],
  });
  await appendEvent(tx, writer, {
    ...subject,
    type: 'application.routed',
    payload: { ...hop, ...recipients },
  });
  if (screening)
    await appendEvent(tx, writer, {
      ...subject,
      type: 'application.screening_carried',
      payload: {},
      pii: screeningPii.parse(screening),
    });
  await writeAudit(tx, writer, {
    action: 'application.routed',
    entityType: 'application',
    entityId: row.id,
    candidateId: row.candidateId,
    after: hop,
  });
  await touchCandidateActivity(tx, row.candidateId, now);
  return successor;
}
