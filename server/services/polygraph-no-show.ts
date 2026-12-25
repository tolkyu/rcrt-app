import type { ApplicationDto } from '../../lib/schemas/application';
import type { PolygraphNoShowInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { headHrOfVertical } from '../repositories/event-addressees';
import { updateAttempt } from '../repositories/polygraph';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const recordPolygraphNoShow = (
  ctx: RequestContext,
  applicationId: string,
  body: PolygraphNoShowInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.no_show',
    permissions: ['polygraph.no_show.record'],
    body,
    apply: async ({ tx, authors, locked, attempt, plan, now }) => {
      const { to } = plan({ type: 'noShow', comment: body.comment });
      await updateAttempt(
        tx,
        attempt.id,
        { status: to, noShowComment: body.comment },
        now,
      );
      return {
        type: 'polygraph.no_show',
        payload: {
          polygraphId: attempt.id,
          attemptNo: attempt.attemptNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: authors.auth.userId,
            userIds: [locked.ownerId],
            among: headHrOfVertical(tx, locked.verticalId, authors.auth.userId),
          })),
        },
        fields: ['comment'],
      };
    },
  });
