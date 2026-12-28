import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  VACANCY_APPLICATION_PAGE_SIZE,
  type VacancyApplicationPage,
  type VacancyApplicationQuery,
  type VacancyStageCounts,
} from '../../lib/schemas/vacancy-application';
import { requirePermission } from '../authz/can';
import {
  candidateRowReadWhere,
  readsWholeVacancyApplications,
  vacancyApplicationRowReadWhere,
} from '../authz/candidate-scope';
import { findVisibleVacancyOrThrow } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { stageEntryProgress } from '../domain/probation/stage-entry';
import { NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import { findVacancyHead } from '../repositories/vacancy';
import {
  listVacancyApplications,
  type VacancyApplicationRow,
} from '../repositories/vacancy-application';
import {
  countVisibleByStage,
  readStageCounters,
} from '../repositories/vacancy-stage-count';
import {
  openApplicationCursor,
  sealApplicationCursor,
} from '../security/candidate-cursor';

export async function readableVacancy(ctx: RequestContext, rawId: string) {
  requirePermission(ctx.auth, 'vacancy.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  return findVisibleVacancyOrThrow(ctx.auth, (scope) =>
    findVacancyHead(ctx.db, scope, id),
  );
}

export async function getVacancyStageCounts(
  ctx: RequestContext,
  rawId: string,
): Promise<VacancyStageCounts> {
  const { id, verticalId } = await readableVacancy(ctx, rawId);
  const rows = readsWholeVacancyApplications(ctx.auth, verticalId)
    ? await readStageCounters(ctx.db, id)
    : await countVisibleByStage(
        ctx.db,
        id,
        vacancyApplicationRowReadWhere(ctx.auth),
      );
  const counts = new Map(rows.map(({ stage, count }) => [stage, count]));
  const active = new Set<string>(ACTIVE_APPLICATION_STAGES);
  return {
    stages: ACTIVE_APPLICATION_STAGES.map((stage) => ({
      stage,
      count: counts.get(stage) ?? 0,
    })),
    closed: rows.reduce(
      (sum, { stage, count }) => (active.has(stage) ? sum : sum + count),
      0,
    ),
  };
}

function present(
  ctx: RequestContext,
  probationDays: number,
  row: VacancyApplicationRow,
): VacancyApplicationPage['items'][number] {
  return {
    id: row.id,
    candidate: row.candidate,
    stage: row.stage,
    owner: row.owner,
    lastActivityAt: row.lastActivityAt.toISOString(),
    ...(row.stage === 'PROBATION'
      ? {
          probation: stageEntryProgress(
            { startedAt: row.stageEnteredAt, lengthDays: probationDays },
            ctx.clock,
          ),
        }
      : {}),
  };
}

export async function listVacancyApplicationPage(
  ctx: RequestContext,
  rawId: string,
  { state, cursor: cursorText }: VacancyApplicationQuery,
): Promise<VacancyApplicationPage> {
  const vacancy = await readableVacancy(ctx, rawId);
  const context = { vacancyId: vacancy.id, state, auth: ctx.auth };
  const secret = rateLimitSecret();
  const cursor = cursorText
    ? openApplicationCursor(cursorText, context, secret)
    : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const rows = await listVacancyApplications(ctx.db, {
    vacancyId: vacancy.id,
    scope: vacancyApplicationRowReadWhere(ctx.auth),
    candidateReadable: candidateRowReadWhere(ctx.auth),
    state,
    cursor,
    limit: VACANCY_APPLICATION_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, VACANCY_APPLICATION_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((row) => present(ctx, vacancy.probationDays, row)),
    nextCursor:
      rows.length > VACANCY_APPLICATION_PAGE_SIZE && last
        ? sealApplicationCursor(
            { lastActivityAt: last.cursorTime, id: last.id },
            context,
            secret,
          )
        : null,
  };
}
