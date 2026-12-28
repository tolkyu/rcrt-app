import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { VacancyDetail } from '../../lib/schemas/vacancy';
import { requirePermission, hasAnyGrant } from '../authz/can';
import { grantCovers } from '../authz/vacancy-author';
import { vacancyReadWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import { cloneFields } from '../domain/vacancy-clone';
import { appendEvent, emitVacancyChange } from '../events';
import { ConflictError, ForbiddenError, NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { findVacancyContent, insertVacancy } from '../repositories/vacancy';
import { requestHash } from '../security/idempotency';
import { assertDraftCapacity } from './shared/draft-capacity';
import {
  appendAuthorAssigned,
  assignAuthor,
  authorizeAuthoring,
  consumeVacancyCreateLimits,
  lockAuthors,
  readVacancy,
} from './vacancy';

const CLONE_OPERATION = 'vacancy.clone';

export async function cloneVacancy(
  ctx: RequestContext,
  rawId: string,
  rawKey: string,
): Promise<VacancyDetail> {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!hasAnyGrant(ctx.auth, 'vacancy.create')) throw new ForbiddenError();
  const sourceId = uuidOf(rawId);
  if (!sourceId) throw new NotFoundError();
  await consumeVacancyCreateLimits(ctx);
  const key = idempotencyKeySchema.parse(rawKey);
  const now = ctx.clock.now();
  const vacancyId = randomUUID();
  const hash = requestHash({ sourceId });
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: CLONE_OPERATION,
      key,
      requestHash: hash,
      resourceId: vacancyId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      return readVacancy(ctx, tx, claim.resourceId);
    }
    const source = await readVacancy(ctx, tx, sourceId, { forCheck: true });
    const content = await findVacancyContent(
      tx,
      vacancyReadWhere(ctx.auth),
      sourceId,
    );
    if (!content) throw new NotFoundError();
    const verticalId = source.vertical.id;
    const authors = await lockAuthors(ctx, tx, []);
    const kind = authorizeAuthoring(authors.auth, verticalId, {
      setsTeamLead: false,
      setsProbation: false,
    });
    await assertDraftCapacity(tx, ctx.auth.userId);
    const created = await insertVacancy(tx, {
      id: vacancyId,
      verticalId,
      clonedFromVacancyId: sourceId,
      ...cloneFields(
        { ...source, ...content },
        grantCovers(authors.auth, 'vacancy.probation_length.set', verticalId),
      ),
      createdBy: ctx.auth.userId,
      createdAt: now,
    });
    const subject = {
      subjectType: 'vacancy',
      subjectId: vacancyId,
      verticalId: null,
      vacancyId,
    } as const;
    await appendEvent(tx, ctx, {
      ...subject,
      type: 'vacancy.created',
      payload: {
        number: created.publicNo.toString(),
        status: 'DRAFT',
        source: 'APP',
        recruiterInitiated: true,
      },
    });
    await appendEvent(tx, ctx, {
      ...subject,
      type: 'vacancy.cloned',
      payload: { sourceVacancyId: sourceId },
    });
    if (kind === 'SELF_ASSIGNER') {
      await assignAuthor(ctx, tx, vacancyId, now);
      await appendAuthorAssigned(ctx, tx, subject);
    }
    await emitVacancyChange(
      tx,
      ctx,
      vacancyId,
      { userId: ctx.auth.userId },
      'draft_changed',
    );
    return readVacancy(ctx, tx, vacancyId);
  });
}
