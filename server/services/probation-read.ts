import { and } from 'drizzle-orm';
import { kyivDate } from '../../lib/kyiv-date';
import type { ProbationView } from '../../lib/schemas/probation';
import { can, requirePermission } from '../authz/can';
import { applicationReadWhere } from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { probationProgress } from '../domain/probation/period';
import { isOwnPass, probationActions } from '../domain/probation/plan';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import { liveApplicationWhere } from '../repositories/polygraph';
import { findProbationCase } from '../repositories/probation';
import { actorOf } from './shared/actor';
import { applicationRef } from './shared/application-ref';
import { acceptedOfferOf } from './shared/probation-step';

const ACTION_PERMISSIONS = [
  'application.move.probation',
  'application.reject.hr',
  'probation.pass',
  'probation.pass.override',
  'probation.fail',
  'probation.fail.after_end',
  'probation.correct',
  'probation.undo',
] as const;

export async function getApplicationProbation(
  ctx: RequestContext,
  rawId: string,
): Promise<ProbationView> {
  requirePermission(ctx.auth, 'application.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const found = await findProbationCase(
    ctx.db,
    id,
    and(applicationReadWhere(ctx.auth), liveApplicationWhere())!,
  );
  if (!found) throw new NotFoundError();
  const { probation: current, application: facts } = found;
  const acceptedOffer = acceptedOfferOf(found.offer);
  const ref = applicationRef(id, facts);
  const ownPass = isOwnPass(actorOf(ctx.auth), facts.ownerId);
  const granted = new Set(
    ACTION_PERMISSIONS.filter(
      (code) =>
        can(ctx.auth, code, ref) &&
        !(ownPass && code.startsWith('probation.pass')),
    ),
  );
  const actions = probationActions(
    current,
    {
      stage: facts.stage,
      vacancyStatus: found.vacancyStatus,
      vacancyDeleted: false,
      vacancyTeamLeadId: found.vacancyTeamLeadId,
      acceptedOffer,
      activeInGroup: found.activeInGroup,
      applicationCreatedAt: found.createdAt,
    },
    granted,
    ctx.clock,
  );
  return {
    applicationVersion: found.applicationVersion,
    plannedFirstDay: acceptedOffer?.confirmedStartDate ?? null,
    acceptedOn: acceptedOffer?.answeredOn ?? null,
    createdOn: kyivDate(found.createdAt),
    plannedDays: acceptedOffer?.days ?? null,
    probation: current && {
      status: current.status,
      startDate: current.startDate,
      days: current.days,
      plannedEndDate: current.plannedEndDate,
      actualEndDate: current.actualEndDate,
      progress:
        current.status === 'ACTIVE'
          ? probationProgress(current, ctx.clock)
          : null,
    },
    reason: found.reason,
    comment: found.comment,
    actions: [...actions],
    placesTaken: found.placesTaken,
  };
}
