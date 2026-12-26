import type { ApplicationDto } from '../../lib/schemas/application';
import type { RetakePolygraphInput } from '../../lib/schemas/polygraph';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { ValidationError } from '../http/errors';
import { insertRetakeAttempt } from '../repositories/polygraph';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const retakePolygraph = (
  ctx: RequestContext,
  applicationId: string,
  body: RetakePolygraphInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.retake',
    permissions: ['polygraph.review'],
    body,
    otherUserIds: [body.hrUserId],
    apply: async ({ tx, authors, locked, attempt, plan, now }) => {
      plan({ type: 'retake', comment: body.comment });
      const vertical = locked.verticalId as VerticalId;
      if (!authors.isEligiblePolygraphHr(body.hrUserId, vertical))
        throw new ValidationError([
          { path: 'body.hrUserId', code: 'not_eligible' },
        ]);
      const attemptNo = attempt.attemptNo + 1;
      const id = await insertRetakeAttempt(tx, {
        applicationId: locked.id,
        attemptNo,
        hrUserId: body.hrUserId,
        now,
      });
      return {
        type: 'polygraph.retake_requested',
        attempt: { id, attemptNo },
        payload: {
          polygraphId: id,
          attemptNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: authors.auth.userId,
            userIds: [body.hrUserId, locked.ownerId],
          })),
        },
        pii: { comment: body.comment },
        fields: ['hr_user_id'],
      };
    },
  });
