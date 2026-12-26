import type { ApplicationDto } from '../../lib/schemas/application';
import type { RejectAfterPolygraphInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { rejectReasonRefusal } from '../domain/pipeline/close-application';
import { ValidationError } from '../http/errors';
import { findOfferedRejectionReason } from '../repositories/application';
import { writePolygraph } from './shared/polygraph-write';

export const rejectAfterPolygraph = (
  ctx: RequestContext,
  applicationId: string,
  body: RejectAfterPolygraphInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.reject',
    permissions: ['polygraph.review'],
    body,
    apply: async ({ tx, locked, attempt, plan }) => {
      plan({ type: 'reject', comment: body.comment });
      const reason = await findOfferedRejectionReason(tx, body.reasonCode, {
        afterPolygraphReview: true,
      });
      const refused = rejectReasonRefusal(
        {
          exists: reason !== null,
          active: reason?.isActive ?? false,
          requiresComment: reason?.requiresComment ?? false,
        },
        body.comment,
      );
      if (refused) throw new ValidationError([refused]);
      return {
        type: null,
        move: {
          action: 'POLYGRAPH_REJECT',
          reasonCode: body.reasonCode,
          comment: body.comment,
          recipientIds: [locked.ownerId, locked.teamLeadId, attempt.hrUserId],
        },
      };
    },
  });
