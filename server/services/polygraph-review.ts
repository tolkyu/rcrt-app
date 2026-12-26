import type { ApplicationDto } from '../../lib/schemas/application';
import type { ReviewPolygraphInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { headHrOfVertical } from '../repositories/event-addressees';
import { updateAttempt } from '../repositories/polygraph';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const reviewPolygraph = (
  ctx: RequestContext,
  applicationId: string,
  body: ReviewPolygraphInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.review',
    permissions: ['polygraph.review'],
    body,
    apply: async ({ tx, authors, locked, attempt, plan, now }) => {
      const { userId } = authors.auth;
      const { to, stage } = plan(
        body.decision === 'CONFIRM'
          ? { type: 'confirm' }
          : { type: 'notConfirm', comment: body.comment },
      );
      await updateAttempt(
        tx,
        attempt.id,
        {
          status: to,
          reviewedBy: userId,
          reviewedAt: now,
          reviewComment: body.comment ?? null,
        },
        now,
      );
      const passed = stage === 'OFFER';
      return {
        type: 'polygraph.reviewed',
        payload: {
          polygraphId: attempt.id,
          attemptNo: attempt.attemptNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: userId,
            userIds: [locked.ownerId, locked.teamLeadId, attempt.hrUserId],
            ...(passed
              ? { among: headHrOfVertical(tx, locked.verticalId, userId) }
              : {}),
          })),
        },
        fields: [
          'reviewed_by',
          'reviewed_at',
          ...(body.comment ? ['review_comment'] : []),
        ],
        ...(passed
          ? {
              move: {
                action: 'POLYGRAPH_CONFIRM' as const,
                recipientIds: [],
              },
            }
          : {}),
      };
    },
  });
