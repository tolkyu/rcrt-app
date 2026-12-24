import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  RescheduleAcceptCounterInput,
  RescheduleConfirmInput,
  RescheduleProposalInput,
} from '../../lib/schemas/interview';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent } from '../events';
import { InvalidTransitionError, ValidationError } from '../http/errors';
import type { LockedApplication } from '../repositories/application-transition';
import { listActiveHeadRecruiters } from '../repositories/event-addressees';
import {
  closeRescheduleRequest,
  updateScheduledInterview,
  type CurrentInterview,
} from '../repositories/interview-change';
import {
  confirmRescheduleRequest,
  counterRescheduleRequest,
  countRescheduleRequests,
  findOfferedSlots,
  insertRescheduleRequest,
  markInterviewReschedulePending,
  type OfferedSlot,
} from '../repositories/reschedule';
import { loadInterview } from './application-interview-change';
import { applyTransition } from './application-transition';
import { recordInterviewWrite } from './shared/interview-events';

const ESCALATE_FROM_REQUEST = 2;
const NOT_OFFERED = new Date(8.64e15);

const REQUESTED = {
  action: 'application.reschedule_requested',
  changeKind: 'interview_changed',
} as const;
const ANSWERED = {
  action: 'application.reschedule_answered',
  changeKind: 'interview_changed',
} as const;

const subjectOf = (locked: LockedApplication) =>
  ({
    subjectType: 'application',
    subjectId: locked.id,
    verticalId: locked.verticalId,
    vacancyId: locked.vacancyId,
    candidateId: locked.candidateId,
    applicationId: locked.id,
  }) as const;

const instantsOf = (slots: readonly OfferedSlot[]) =>
  slots.map(({ startsAt }) => new Date(startsAt));

const storedSlots = (slots: readonly OfferedSlot[]) =>
  instantsOf(slots).map((at) => ({ startsAt: at.toISOString() }));

function pendingRequest(current: CurrentInterview | null) {
  if (!current?.request) throw new InvalidTransitionError('INVALID_TRANSITION');
  return { current, requestId: current.request.id };
}

export const requestReschedule = (
  ctx: RequestContext,
  applicationId: string,
  body: RescheduleProposalInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: () => ({
      action: 'REQUEST_RESCHEDULE',
      input: { slotsAt: instantsOf(body.slots) },
    }),
    operation: 'application.reschedule_request',
    permissions: ['application.interview.reschedule_request'],
    via: null,
    pastTimePath: 'body.slots',
    body,
    prepare: loadInterview('TL_INTERVIEW'),
    columns: () => ({}),
    inPlaceAudit: () => REQUESTED,
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      const { current } = prepared;
      if (!current) throw new InvalidTransitionError('INVALID_TRANSITION');
      if (current.request)
        await closeRescheduleRequest(tx, {
          id: current.request.id,
          reason: 'SUPERSEDED',
          now,
        });
      const slots = storedSlots(body.slots);
      const requestId = await insertRescheduleRequest(tx, {
        interviewId: current.id,
        applicationId: locked.id,
        requestedBy: actor.auth.userId,
        slots,
        now,
      });
      await markInterviewReschedulePending(tx, { id: current.id, now });
      const ref = { interviewId: current.id, requestId };
      await appendEvent(tx, actor, {
        ...subjectOf(locked),
        type: 'interview.reschedule_requested',
        payload: { ...ref, slots: slots.map(({ startsAt }) => startsAt) },
        pii: { comment: body.comment },
      });
      if (
        (await countRescheduleRequests(tx, locked.id)) < ESCALATE_FROM_REQUEST
      )
        return;
      const heads = await listActiveHeadRecruiters(tx, locked.verticalId);
      await appendEvent(tx, actor, {
        ...subjectOf(locked),
        type: 'interview.reschedule_escalated',
        payload: {
          ...ref,
          recipientUserIds: heads.filter((id) => id !== actor.auth.userId),
        },
      });
    },
  });

export const counterReschedule = (
  ctx: RequestContext,
  applicationId: string,
  body: RescheduleProposalInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: () => ({
      action: 'COUNTER_PROPOSE',
      input: { slotsAt: instantsOf(body.slots) },
    }),
    operation: 'application.reschedule_counter',
    permissions: ['application.interview.manage'],
    via: null,
    pastTimePath: 'body.slots',
    body,
    prepare: loadInterview('TL_INTERVIEW'),
    columns: () => ({}),
    inPlaceAudit: () => ANSWERED,
    afterWrite: async (tx, actor, { locked, prepared, now }) => {
      const { current, requestId } = pendingRequest(prepared.current);
      await counterRescheduleRequest(tx, {
        id: requestId,
        counterSlots: storedSlots(body.slots),
        answeredBy: actor.auth.userId,
        now,
      });
      await appendEvent(tx, actor, {
        ...subjectOf(locked),
        type: 'interview.reschedule_answered',
        payload: {
          interviewId: current.id,
          requestId,
          outcome: 'COUNTERED',
        },
        pii: { comment: body.comment },
      });
    },
  });

const loadOffered =
  (status: 'PENDING_RECRUITER' | 'PENDING_TL', slotIndex: number) =>
  async (tx: DbExecutor, locked: LockedApplication) => {
    const loaded = await loadInterview('TL_INTERVIEW')(tx, locked);
    const request = loaded.current?.request;
    if (request?.status !== status) return { ...loaded, slot: null };
    const offered = await findOfferedSlots(tx, request.id);
    const slot = (
      status === 'PENDING_TL' ? offered.counterSlots : offered.slots
    )?.[slotIndex];
    return { ...loaded, slot: slot ? new Date(slot.startsAt) : null };
  };

async function confirmSlot(
  tx: DbExecutor,
  ctx: RequestContext,
  locked: LockedApplication,
  prepared: {
    readonly current: CurrentInterview | null;
    readonly slot: Date | null;
  },
  newMeetUrl: string | undefined,
  now: Date,
) {
  const { current, requestId } = pendingRequest(prepared.current);
  const { slot } = prepared;
  if (!slot)
    throw new ValidationError([
      { path: 'body.slotIndex', code: 'invalid_slot' },
    ]);
  const meetUrl = newMeetUrl ?? current.meetUrl;
  const linkChanged = meetUrl !== current.meetUrl;
  await updateScheduledInterview(tx, {
    id: current.id,
    scheduledAt: slot,
    meetUrl,
    durationMinutes: current.durationMinutes,
    newRevision:
      linkChanged || slot.getTime() !== current.scheduledAt.getTime(),
    now,
  });
  await confirmRescheduleRequest(tx, {
    id: requestId,
    slotAt: slot,
    answeredBy: ctx.auth.userId,
    now,
  });
  await appendEvent(tx, ctx, {
    ...subjectOf(locked),
    type: 'interview.reschedule_answered',
    payload: { interviewId: current.id, requestId, outcome: 'CONFIRMED' },
  });
  await recordInterviewWrite(tx, ctx, locked, {
    type: 'updated',
    kind: current.kind,
    interviewId: current.id,
    previousAt: current.scheduledAt,
    scheduledAt: slot,
    linkChanged,
    durationMinutes: current.durationMinutes,
  });
}

export const confirmReschedule = (
  ctx: RequestContext,
  applicationId: string,
  body: RescheduleConfirmInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: ({ slot }) => ({
      action: 'CONFIRM_RESCHEDULE',
      input: { slotsAt: [slot ?? NOT_OFFERED] },
    }),
    operation: 'application.reschedule_confirm',
    permissions: ['application.interview.manage'],
    via: null,
    body,
    prepare: loadOffered('PENDING_RECRUITER', body.slotIndex),
    columns: () => ({}),
    inPlaceAudit: () => ANSWERED,
    afterWrite: (tx, actor, { locked, prepared, now }) =>
      confirmSlot(tx, actor, locked, prepared, body.meetUrl, now),
  });

export const acceptRescheduleCounter = (
  ctx: RequestContext,
  applicationId: string,
  body: RescheduleAcceptCounterInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  applyTransition(ctx, applicationId, rawKey, {
    action: ({ slot }) => ({
      action: 'TL_CONFIRM_COUNTER',
      input: { slotsAt: [slot ?? NOT_OFFERED] },
    }),
    operation: 'application.reschedule_accept_counter',
    permissions: ['application.interview.reschedule_request'],
    via: null,
    body,
    prepare: loadOffered('PENDING_TL', body.slotIndex),
    columns: () => ({}),
    inPlaceAudit: () => ANSWERED,
    afterWrite: (tx, actor, { locked, prepared, now }) =>
      confirmSlot(tx, actor, locked, prepared, undefined, now),
  });
