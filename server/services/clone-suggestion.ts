import {
  CLONE_SUGGESTION_PAGE_SIZE,
  type CloneSuggestionPage,
  type CloneSuggestionQuery,
} from '../../lib/schemas/clone-suggestion';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  candidatePoolVisibleWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import { vacancyReadWhere, vacancyWorkWhere } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { offersCloneSuggestions } from '../domain/vacancy-clone';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { findAddTarget } from '../repositories/application';
import {
  findCloneSource,
  listCloneSuggestionRows,
  sourceOfClone,
} from '../repositories/clone-suggestion';
import {
  openCloneSuggestionCursor,
  sealCloneSuggestionCursor,
} from '../security/candidate-cursor';
import { mayAddToVacancy } from './shared/vacancy-add-access';

export async function cloneSourceOf(
  ctx: RequestContext,
  db: DbExecutor,
  sourceId: string,
) {
  const source = await findCloneSource(
    db,
    vacancyReadWhere(ctx.auth),
    sourceId,
  );
  if (!source) return null;
  return {
    number: formatVacancyNumber(BigInt(source.publicNo)),
    vacancyId: source.readable ? source.id : null,
  };
}

export async function listCloneSuggestions(
  ctx: RequestContext,
  rawId: string,
  { cursor: cursorText }: CloneSuggestionQuery,
): Promise<CloneSuggestionPage> {
  requirePermission(ctx.auth, 'vacancy.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const target = await findAddTarget(ctx.db, vacancyReadWhere(ctx.auth), id);
  if (!target) throw new NotFoundError();
  if (
    !hasAnyGrant(ctx.auth, 'application.create') ||
    !(await mayAddToVacancy(
      ctx.db,
      ctx.auth,
      target,
      vacancyWorkWhere(ctx.auth),
    ))
  )
    throw new ForbiddenError();
  if (!offersCloneSuggestions(target.status))
    throw new ConflictError('VACANCY_NOT_OPEN');
  const secret = rateLimitSecret();
  const cursor = cursorText
    ? openCloneSuggestionCursor(cursorText, id, ctx.auth.userId, secret)
    : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const source = await findCloneSource(
    ctx.db,
    vacancyReadWhere(ctx.auth),
    sourceOfClone(id),
  );
  if (!source) return { items: [], nextCursor: null };
  const rows = await listCloneSuggestionRows(ctx.db, {
    sourceId: source.id,
    cloneId: id,
    verticalId: target.verticalId,
    readable: candidateRowReadWhere(ctx.auth),
    applications: applicationReadWhere(ctx.auth),
    poolVisible: candidatePoolVisibleWhere(ctx.auth),
    cursor,
    limit: CLONE_SUGGESTION_PAGE_SIZE + 1,
  });
  const items = rows.slice(0, CLONE_SUGGESTION_PAGE_SIZE);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > CLONE_SUGGESTION_PAGE_SIZE && last
        ? sealCloneSuggestionCursor(
            { rejectedOn: last.rejectedOn, candidateId: last.id },
            id,
            ctx.auth.userId,
            secret,
          )
        : null,
  };
}
