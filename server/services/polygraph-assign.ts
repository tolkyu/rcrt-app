import { and } from 'drizzle-orm';
import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  AssignPolygraphInput,
  PolygraphAssignees,
} from '../../lib/schemas/polygraph';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
} from '../authz/candidate-scope';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError, NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findApplicationVertical,
  liveApplicationWhere,
  updateAttempt,
} from '../repositories/polygraph';
import { listEligiblePolygraphHr } from '../repositories/polygraph-eligibility';
import { addressees } from './shared/addressees';
import { applicationRefOf } from './application-transition';
import { writePolygraph } from './shared/polygraph-write';

export const assignPolygraph = (
  ctx: RequestContext,
  applicationId: string,
  body: AssignPolygraphInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.assign',
    permissions: ['polygraph.assign', 'polygraph.assign.self'],
    body,
    otherUserIds: [body.hrUserId],
    apply: async ({ tx, authors, locked, attempt, plan, now }) => {
      const { auth } = authors;
      const manages = can(auth, 'polygraph.assign', applicationRefOf(locked));
      if (!manages && body.hrUserId !== auth.userId) throw new ForbiddenError();
      const { to } = plan(
        manages
          ? { type: 'assign', handover: body.handover === true }
          : { type: 'take' },
      );
      const vertical = locked.verticalId as VerticalId;
      if (!authors.isEligiblePolygraphHr(body.hrUserId, vertical))
        throw new ValidationError([
          { path: 'body.hrUserId', code: 'not_eligible' },
        ]);
      if (attempt.hrUserId === body.hrUserId)
        throw new ValidationError([
          { path: 'body.hrUserId', code: 'nothing_changed' },
        ]);
      await updateAttempt(
        tx,
        attempt.id,
        { status: to, hrUserId: body.hrUserId },
        now,
      );
      return {
        type: 'polygraph.assigned',
        payload: {
          polygraphId: attempt.id,
          attemptNo: attempt.attemptNo,
          hrUserId: body.hrUserId,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: auth.userId,
            userIds: [body.hrUserId],
          })),
        },
        fields: ['hr_user_id'],
      };
    },
  });

export async function listPolygraphAssignees(
  ctx: RequestContext,
  rawId: string,
): Promise<PolygraphAssignees> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'polygraph.assign')) throw new ForbiddenError();
  const applicationId = uuidOf(rawId);
  if (!applicationId) throw new NotFoundError();
  const application = await findApplicationVertical(ctx.db, applicationId, {
    read: and(applicationReadWhere(ctx.auth), liveApplicationWhere())!,
    write: applicationWriteWhere(ctx.auth, 'polygraph.assign'),
  });
  if (!application) throw new NotFoundError();
  if (!application.canWrite) throw new ForbiddenError();
  return {
    items: await listEligiblePolygraphHr(ctx.db, application.verticalId),
  };
}
