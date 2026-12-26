import type { ApplicationDto } from '../../lib/schemas/application';
import type { ReturnPolygraphResultInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { InvalidTransitionError } from '../http/errors';
import { markResultReturned, updateAttempt } from '../repositories/polygraph';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const returnPolygraphResult = (
  ctx: RequestContext,
  applicationId: string,
  body: ReturnPolygraphResultInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.return',
    permissions: ['polygraph.review'],
    body,
    apply: async ({ tx, authors, locked, attempt, result, plan, now }) => {
      const { userId } = authors.auth;
      const { to } = plan({ type: 'return', comment: body.comment });
      if (!result) throw new InvalidTransitionError('INVALID_TRANSITION');
      await markResultReturned(tx, result.id, {
        returnedBy: userId,
        returnedAt: now,
        returnComment: body.comment,
      });
      await updateAttempt(tx, attempt.id, { status: to }, now);
      return {
        type: 'polygraph.result_returned',
        payload: {
          polygraphId: attempt.id,
          attemptNo: attempt.attemptNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: userId,
            userIds: [result.recordedBy],
          })),
        },
        fields: ['returned_by', 'returned_at', 'return_comment'],
      };
    },
  });
