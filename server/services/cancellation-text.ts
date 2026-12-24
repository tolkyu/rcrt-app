import { createTranslator } from 'use-intl/core';
import { LINE_BREAKING_CHARS } from '../../lib/visible-text';
import messages from '../../messages/uk.json';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError, NotFoundError } from '../http/errors';
import {
  findApplicationWriteAccess,
  findLatestCancelledInterview,
  liveApplicationWhere,
} from '../repositories/cancellation-text';

const MANAGE = 'application.interview.manage';

const t = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'candidateMessage',
  timeZone: 'Europe/Kyiv',
});

const lineBreaks = new RegExp(`[${LINE_BREAKING_CHARS}]+`, 'gu');

export async function getCancellationText(
  ctx: RequestContext,
  applicationId: string,
) {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, MANAGE)) throw new ForbiddenError();
  const readable = liveApplicationWhere(
    applicationReadWhere(ctx.auth),
    candidateRowReadWhere(ctx.auth),
  );
  const access = await findApplicationWriteAccess(ctx.db, applicationId, {
    read: readable,
    write: applicationWriteWhere(ctx.auth, MANAGE),
  });
  if (!access) throw new NotFoundError();
  if (!access.canWrite) throw new ForbiddenError();
  const row = await findLatestCancelledInterview(
    ctx.db,
    applicationId,
    readable,
  );
  if (
    row?.status !== 'CANCELLED' ||
    !row.candidateName ||
    row.startsAt.getTime() <= ctx.clock.now().getTime()
  )
    return { text: null };
  return {
    text: t('cancelled', {
      name: row.candidateName.replace(lineBreaks, ' ').trim(),
      at: row.startsAt,
    }),
  };
}
