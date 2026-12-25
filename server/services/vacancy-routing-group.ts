import {
  ROUTING_GROUP_SKIP_REASONS,
  type RoutingGroup,
} from '@/lib/schemas/routing-group';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  addsApplicationsIn,
  findVisibleVacancyOrThrow,
  vacancyReadWhere,
} from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import { rankGroup } from '../domain/routing/rank';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findRoutingSettings,
  listVacancyLabels,
} from '../repositories/application-routing';
import {
  findRoutingGroupKey,
  listReadableVacancyIds,
  listRoutingGroup,
  onlyPublished,
} from '../repositories/routing-group';

const skipReason = (skip: string | null) =>
  ROUTING_GROUP_SKIP_REASONS.find((reason) => reason === skip) ?? null;

export async function getRoutingGroup(
  ctx: RequestContext,
  rawId: string,
): Promise<RoutingGroup> {
  requirePermission(ctx.auth, 'vacancy.read');
  const id = uuidOf(rawId);
  if (!id || !hasAnyGrant(ctx.auth, 'application.create'))
    throw new NotFoundError();
  const key = await findVisibleVacancyOrThrow(ctx.auth, (scope) =>
    findRoutingGroupKey(ctx.db, scope, id),
  );
  if (!addsApplicationsIn(ctx.auth, key.verticalId)) throw new NotFoundError();
  const { positionId, verticalId } = key;
  const [{ autoRouting }, group] = await Promise.all([
    findRoutingSettings(ctx.db, verticalId),
    positionId === null
      ? []
      : listRoutingGroup(ctx.db, { positionId, verticalId }),
  ]);
  const open = onlyPublished(group).filter(({ status }) => status === 'OPEN');
  const ids = open.map((row) => row.id);
  const [labels, readable] = await Promise.all([
    listVacancyLabels(ctx.db, ids),
    listReadableVacancyIds(ctx.db, vacancyReadWhere(ctx.auth), ids),
  ]);
  const ranked = rankGroup(
    {
      vacancies: open,
      rejections: [],
      cooldownDays: 0,
      sourceVacancyId: null,
    },
    { now: () => ctx.clock.now() },
  );
  return {
    autoRouting,
    items: ranked.map((row) => {
      const vacancy = open.find((item) => item.id === row.id)!;
      const label = labels.find((item) => item.id === row.id)!;
      return {
        vacancyId: row.id,
        publicNo: Number(label.publicNo),
        title: label.title,
        teamLeadName: label.teamLeadName,
        priority: row.priority,
        prioritySource:
          row.priority === null
            ? null
            : vacancy.override === null
              ? 'VERTICAL'
              : 'VACANCY',
        skip: skipReason(row.skip),
        canOpen: readable.has(row.id),
      };
    }),
  };
}
