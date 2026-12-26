import type {
  ApplicationDto,
  MoveApplicationBackInput,
} from '../../lib/schemas/application';
import type { RequestContext } from '../context/request-context';
import {
  cancelOpenInterview,
  reopenCompletedInterview,
} from '../repositories/interview';
import { findLatestAttemptHr } from '../repositories/polygraph';
import { applyTransition } from './application-transition';
import { reenterAttempt } from './shared/polygraph-attempts';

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
    parties: async (tx, id) => [await findLatestAttemptHr(tx, id)],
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
    afterWrite: async (tx, actor, step) => {
      const { locked, now } = step;
      if (locked.stage === 'OFFER')
        return reenterAttempt(tx, actor, step, { type: 'offerMoveBack' });
      const change = { applicationId: locked.id, now };
      if (locked.stage === 'TL_INTERVIEW')
        return cancelOpenInterview(tx, change);
      await reopenCompletedInterview(tx, {
        ...change,
        ...(locked.stage === 'POLYGRAPH'
          ? { kind: 'TL_INTERVIEW', interviewerId: locked.teamLeadId }
          : { kind: 'SCREENING' }),
      });
    },
  });
