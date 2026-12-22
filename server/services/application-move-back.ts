import type {
  ApplicationDto,
  MoveApplicationBackInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import { reopenCompletedScreening } from '../repositories/interview';
import { applyTransition } from './application-transition';

export const moveApplicationBack = (
  ctx: RequestContext,
  applicationId: string,
  body: MoveApplicationBackInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'MOVE_BACK',
    operation: 'application.move_back',
    permissions: ['application.move_back.recruiting'],
    via: 'MOVE_BACK',
    recomputesMaxStage: true,
    body,
    prepare: async () => ({ state: {} }),
    columns: () => ({
      tlDecision: null,
      tlDecidedAt: null,
      tlDecidedBy: null,
      tlRemindOn: null,
      tlEscalateOn: null,
    }),
    details: () => ({ comment: body.comment }),
    afterWrite: async (tx, _actor, { locked, now }) => {
      await reopenCompletedScreening(tx, { applicationId: locked.id, now });
    },
  });
