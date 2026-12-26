import type { ApplicationDto } from '../../lib/schemas/application';
import type { PolygraphResultInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { ConflictError } from '../http/errors';
import { headHrOfVertical } from '../repositories/event-addressees';
import { updateAttempt } from '../repositories/polygraph';
import {
  appendResultRevision,
  lockUnusedResultFile,
} from '../repositories/polygraph-file';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const recordPolygraphResult = (
  ctx: RequestContext,
  applicationId: string,
  body: PolygraphResultInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.result',
    permissions: ['polygraph.result.record'],
    body,
    apply: async ({ tx, authors, locked, attempt, result, plan, now }) => {
      const { fileId, outcome, comment } = body;
      const { to } = plan({
        type: 'result',
        comment,
        hasFile: fileId !== undefined,
      });
      const { userId } = authors.auth;
      if (
        fileId &&
        !(await lockUnusedResultFile(tx, {
          fileId,
          attemptId: attempt.id,
          userId,
        }))
      )
        throw new ConflictError('FILE_NOT_READY');
      const revisionFileId = fileId ?? result?.fileId;
      if (!revisionFileId) throw new ConflictError('FILE_NOT_READY');
      const revisionNo = await appendResultRevision(tx, {
        polygraphId: attempt.id,
        outcome,
        comment,
        fileId: revisionFileId,
        recordedBy: userId,
        recordedAt: now,
      });
      await updateAttempt(tx, attempt.id, { status: to }, now);
      return {
        type: 'polygraph.result_recorded',
        payload: {
          polygraphId: attempt.id,
          attemptNo: attempt.attemptNo,
          ...(await addressees(tx, {
            verticalId: locked.verticalId,
            actorId: userId,
            userIds: [],
            among: headHrOfVertical(tx, locked.verticalId, userId),
          })),
        },
        fields: ['outcome', 'comment', ...(fileId ? ['file_id'] : [])],
        revisionNo,
      };
    },
  });
