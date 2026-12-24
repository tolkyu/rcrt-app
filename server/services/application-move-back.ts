import type {
  ApplicationDto,
  MoveApplicationBackInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import {
  cancelOpenInterview,
  reopenCompletedInterview,
} from '../repositories/interview';
import { applyTransition } from './application-transition';
import {
  closeApplicationLetters,
  queueRestoredReminders,
} from './notification/enqueue';

export const moveApplicationBack = (
  ctx: RequestContext,
  applicationId: string,
  body: MoveApplicationBackInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: 'MOVE_BACK',
    operation: 'application.move_back',
    permissions: [
      'application.move_back.recruiting',
      'application.move_back.hr',
    ],
    via: 'MOVE_BACK',
    recomputesMaxStage: true,
    body,
    prepare: async () => ({ state: {} }),
    columns: ({ locked }) =>
      locked.stage === 'SUBMITTED_TO_TL'
        ? {
            tlDecision: null,
            tlDecidedAt: null,
            tlDecidedBy: null,
            tlDecidedFor: null,
            tlRemindOn: null,
            tlEscalateOn: null,
          }
        : {},
    details: () => ({ comment: body.comment }),
    afterWrite: async (tx, actor, { locked, now }) => {
      const change = { applicationId: locked.id, now };
      if (locked.stage === 'TL_INTERVIEW') {
        await cancelOpenInterview(tx, change);
        return closeApplicationLetters(tx, actor, locked.id);
      }
      await reopenCompletedInterview(tx, {
        ...change,
        ...(locked.stage === 'POLYGRAPH'
          ? { kind: 'TL_INTERVIEW', interviewerId: locked.teamLeadId }
          : { kind: 'SCREENING' }),
      });
      if (locked.stage === 'POLYGRAPH')
        await queueRestoredReminders(tx, actor, locked.id);
    },
  });
