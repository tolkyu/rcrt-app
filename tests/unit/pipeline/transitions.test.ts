import { describe, expect, it } from 'vitest';
import { STAGES, type Stage } from '../../../server/authz/types';
import {
  PIPELINE_ACTIONS,
  PIPELINE_TRANSITIONS,
  transitionFor,
  type PipelineAction,
  type PipelinePermission,
} from '../../../server/domain/pipeline/transitions';
import {
  availableActions,
  blockedActions,
  plan,
  isOnBehalf,
  type ApplicationState,
  type InterviewFacts,
  type PolygraphReviewFacts,
  type MachineContext,
  type PipelineCall,
} from '../../../server/domain/pipeline/machine';

const now = new Date('2027-01-11T12:00:00Z');
const sources = {
  ADD_TO_VACANCY: [null],
  START_SCREENING: ['NEW'],
  SUBMIT_TO_TL: ['IN_WORK'],
  TL_ACCEPT: ['SUBMITTED_TO_TL'],
  TL_DECLINE: ['SUBMITTED_TO_TL'],
  REJECT: [
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
  ],
  WITHDRAW: [
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
  ],
  MOVE_BACK: ['SUBMITTED_TO_TL', 'TL_INTERVIEW', 'POLYGRAPH', 'OFFER'],
  UNDO_REJECT: ['REJECTED'],
  SCHEDULE_TL_INTERVIEW: ['SUBMITTED_TO_TL'],
  TL_INTERVIEW_PASS: ['TL_INTERVIEW'],
  TL_INTERVIEW_REJECT: ['TL_INTERVIEW'],
  CHANGE_SCREENING: ['IN_WORK'],
  INTERVIEW_UPDATE: ['TL_INTERVIEW'],
  REQUEST_RESCHEDULE: ['TL_INTERVIEW'],
  CONFIRM_RESCHEDULE: ['TL_INTERVIEW'],
  COUNTER_PROPOSE: ['TL_INTERVIEW'],
  TL_CONFIRM_COUNTER: ['TL_INTERVIEW'],
  MARK_NO_SHOW: ['TL_INTERVIEW'],
  POLYGRAPH_CONFIRM: ['POLYGRAPH'],
  POLYGRAPH_REJECT: ['POLYGRAPH'],
} satisfies Record<PipelineAction, readonly (Stage | null)[]>;
const permissionFor = {
  ADD_TO_VACANCY: 'application.create',
  START_SCREENING: 'application.move.in_work',
  SUBMIT_TO_TL: 'application.move.submitted_to_tl',
  TL_ACCEPT: 'application.tl_decision',
  TL_DECLINE: 'application.tl_decision',
  REJECT: 'application.reject.recruiting',
  WITHDRAW: 'application.withdraw',
  MOVE_BACK: 'application.move_back.recruiting',
  UNDO_REJECT: 'application.reject.undo',
  SCHEDULE_TL_INTERVIEW: 'application.move.tl_interview',
  TL_INTERVIEW_PASS: 'application.move.polygraph',
  TL_INTERVIEW_REJECT: 'application.interview.reject',
  CHANGE_SCREENING: 'application.interview.manage',
  INTERVIEW_UPDATE: 'application.interview.manage',
  REQUEST_RESCHEDULE: 'application.interview.reschedule_request',
  CONFIRM_RESCHEDULE: 'application.interview.manage',
  COUNTER_PROPOSE: 'application.interview.manage',
  TL_CONFIRM_COUNTER: 'application.interview.reschedule_request',
  MARK_NO_SHOW: 'application.interview.manage',
  POLYGRAPH_CONFIRM: 'polygraph.review',
  POLYGRAPH_REJECT: 'polygraph.review',
} satisfies Record<PipelineAction, PipelinePermission>;
const destinations = {
  ADD_TO_VACANCY: 'NEW',
  START_SCREENING: 'IN_WORK',
  SUBMIT_TO_TL: 'SUBMITTED_TO_TL',
  TL_ACCEPT: 'SUBMITTED_TO_TL',
  TL_DECLINE: 'REJECTED',
  REJECT: 'REJECTED',
  WITHDRAW: 'WITHDRAWN',
  MOVE_BACK: 'IN_WORK',
  UNDO_REJECT: 'SUBMITTED_TO_TL',
  SCHEDULE_TL_INTERVIEW: 'TL_INTERVIEW',
  TL_INTERVIEW_PASS: 'POLYGRAPH',
  TL_INTERVIEW_REJECT: 'REJECTED',
  CHANGE_SCREENING: 'IN_WORK',
  INTERVIEW_UPDATE: 'TL_INTERVIEW',
  REQUEST_RESCHEDULE: 'TL_INTERVIEW',
  CONFIRM_RESCHEDULE: 'TL_INTERVIEW',
  COUNTER_PROPOSE: 'TL_INTERVIEW',
  TL_CONFIRM_COUNTER: 'TL_INTERVIEW',
  MARK_NO_SHOW: 'TL_INTERVIEW',
  POLYGRAPH_CONFIRM: 'OFFER',
  POLYGRAPH_REJECT: 'REJECTED',
} satisfies Record<PipelineAction, Stage>;
const sourcePermissions: Partial<
  Record<PipelineAction, Partial<Record<Stage, PipelinePermission>>>
> = {
  REJECT: {
    POLYGRAPH: 'application.reject.hr',
    OFFER: 'application.reject.hr',
  },
  MOVE_BACK: {
    POLYGRAPH: 'application.move_back.hr',
    OFFER: 'application.move_back.hr',
  },
};
const sourceDestinations: Partial<
  Record<PipelineAction, Partial<Record<Stage, Stage>>>
> = {
  MOVE_BACK: {
    TL_INTERVIEW: 'SUBMITTED_TO_TL',
    POLYGRAPH: 'TL_INTERVIEW',
    OFFER: 'POLYGRAPH',
  },
};
const interview = (patch: Partial<InterviewFacts> = {}): InterviewFacts => ({
  kind: 'TL_INTERVIEW',
  status: 'SCHEDULED',
  scheduledAt: new Date(now.getTime() + 3_600_000),
  pending: null,
  ...patch,
});
const held = { scheduledAt: now };
const facts: Partial<Record<PipelineAction, InterviewFacts>> = {
  TL_INTERVIEW_PASS: interview(held),
  TL_INTERVIEW_REJECT: interview(held),
  CHANGE_SCREENING: interview({ kind: 'SCREENING' }),
  INTERVIEW_UPDATE: interview(),
  REQUEST_RESCHEDULE: interview(),
  CONFIRM_RESCHEDULE: interview({
    status: 'RESCHEDULE_PENDING',
    pending: 'PENDING_RECRUITER',
  }),
  COUNTER_PROPOSE: interview({
    status: 'RESCHEDULE_PENDING',
    pending: 'PENDING_RECRUITER',
  }),
  TL_CONFIRM_COUNTER: interview({
    status: 'RESCHEDULE_PENDING',
    pending: 'PENDING_TL',
  }),
  MARK_NO_SHOW: interview(held),
};
const reviews: Partial<Record<PipelineAction, PolygraphReviewFacts>> = {
  POLYGRAPH_CONFIRM: { status: 'PENDING_REVIEW', outcome: 'PASS' },
  POLYGRAPH_REJECT: { status: 'FAILED', outcome: null },
};
const future = new Date(now.getTime() + 86_400_000);
function callOf(action: PipelineAction): PipelineCall {
  switch (action) {
    case 'SCHEDULE_TL_INTERVIEW':
      return { action, input: { scheduledAt: future } };
    case 'INTERVIEW_UPDATE':
      return { action, input: { scheduledAt: null } };
    case 'REQUEST_RESCHEDULE':
    case 'CONFIRM_RESCHEDULE':
    case 'COUNTER_PROPOSE':
    case 'TL_CONFIRM_COUNTER':
      return { action, input: { slotsAt: [future] } };
    default:
      return action;
  }
}
const onBehalfActions: readonly PipelineAction[] = [
  'TL_ACCEPT',
  'TL_DECLINE',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
];
const permissions: readonly PipelinePermission[] = [
  ...new Set<PipelinePermission>([
    ...Object.values(permissionFor),
    'application.reject.hr',
    'application.move_back.hr',
    'application.tl_decision.on_behalf',
  ]),
];

function state(stage: Stage | null): ApplicationState {
  return {
    stage,
    version: 3,
    vacancyStatus: 'OPEN',
    teamLeadId: 'tl',
    vacancyTeamLeadId: 'tl',
    tlDecision: 'PENDING',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    systemRejection: false,
    activeInGroup: false,
    vacancyDeleted: false,
    undo: {
      closedAt: now,
      closedBy: 'other',
      closedFromStage: 'SUBMITTED_TO_TL',
      handoverDueAt: null,
      handoverAt: null,
      routed: false,
    },
  };
}
function context(
  grants: ReadonlySet<PipelinePermission> = new Set(permissions),
): MachineContext {
  return {
    actorId: 'tl',
    permissions: grants,
    rolePermissions: new Set(permissions),
    clock: { now: () => now },
    undoPolicy: { deciderGraceMs: 2000, headRecruiterDays: 7 },
    canUndoClose: false,
  };
}

describe('transition table [PIPE-01, PIPE-06, PIPE-08, RESCH-01..04]', () => {
  it('contains exactly the listed actions and preserves DIRECT creation', () => {
    expect([...PIPELINE_ACTIONS].sort()).toEqual(Object.keys(sources).sort());
    expect(PIPELINE_TRANSITIONS.ADD_TO_VACANCY).toEqual({
      id: 'T01',
      from: [null],
      to: 'NEW',
      permission: 'application.create',
      sourceType: 'DIRECT',
      requiredData: ['candidateId', 'vacancyId'],
    });
  });
  for (const stage of [null, ...STAGES]) {
    for (const action of PIPELINE_ACTIONS) {
      it(`${stage} x ${action} x the needed permission and every other one`, () => {
        const allowedSources: readonly (Stage | null)[] = sources[action];
        const allowed = allowedSources.includes(stage);
        expect(transitionFor(action, stage) !== null).toBe(allowed);
        const input = {
          ...state(stage),
          tlDecision:
            action === 'SCHEDULE_TL_INTERVIEW'
              ? ('ACCEPTED' as const)
              : ('PENDING' as const),
          interview: facts[action] ?? null,
          polygraph: reviews[action] ?? null,
        };
        for (const actorId of ['tl', 'rec']) {
          const needed =
            actorId === 'rec' &&
            (action === 'TL_ACCEPT' || action === 'TL_DECLINE')
              ? 'application.tl_decision.on_behalf'
              : ((stage && sourcePermissions[action]?.[stage]) ??
                permissionFor[action]);
          for (const [grants, granted] of [
            [new Set([needed]), true],
            [new Set(permissions), true],
            [new Set(permissions.filter((code) => code !== needed)), false],
            [new Set<PipelinePermission>(), false],
          ] as const) {
            const mctx = { ...context(grants), actorId };
            const result = plan(input, callOf(action), mctx);
            expect(result.ok).toBe(allowed && granted);
            if (result.ok) {
              expect(result.to).toBe(
                (stage && sourceDestinations[action]?.[stage]) ??
                  destinations[action],
              );
              expect(result.onBehalf).toBe(
                actorId === 'rec' && onBehalfActions.includes(action),
              );
            }
            expect(
              availableActions(input, mctx).some(
                (item) => item.action === action,
              ),
            ).toBe(result.ok);
          }
        }
      });
    }
  }
});

describe('machine guards and actor identity [PIPE-01, PIPE-10, D178, D194]', () => {
  it.each(['TL_ACCEPT', 'TL_DECLINE'] as const)(
    '%s derives on-behalf permission from identity',
    (action) => {
      const own = new Set<PipelinePermission>(['application.tl_decision']);
      const behalf = new Set<PipelinePermission>([
        'application.tl_decision.on_behalf',
      ]);
      expect(plan(state('SUBMITTED_TO_TL'), action, context(own)).ok).toBe(
        true,
      );
      expect(
        plan(state('SUBMITTED_TO_TL'), action, {
          ...context(own),
          actorId: 'rec',
        }),
      ).toEqual({ ok: false, code: 'FORBIDDEN' });
      expect(
        plan(state('SUBMITTED_TO_TL'), action, {
          ...context(behalf),
          actorId: 'rec',
        }),
      ).toMatchObject({ ok: true, onBehalf: true });
      expect(plan(state('SUBMITTED_TO_TL'), action, context(behalf))).toEqual({
        ok: false,
        code: 'FORBIDDEN',
      });
      expect(isOnBehalf({ teamLeadId: null }, 'rec')).toBe(true);
    },
  );
  it.each(['ON_HOLD', 'FILLED', 'CANCELLED', 'DRAFT'] as const)(
    'blocks forward movement on %s and permits closing',
    (vacancyStatus) => {
      for (const [action, stage] of [
        ['START_SCREENING', 'NEW'],
        ['SUBMIT_TO_TL', 'IN_WORK'],
        ['TL_ACCEPT', 'SUBMITTED_TO_TL'],
      ] as const)
        expect(
          plan({ ...state(stage), vacancyStatus }, action, context()),
        ).toEqual({
          ok: false,
          code:
            vacancyStatus === 'ON_HOLD'
              ? 'VACANCY_ON_HOLD'
              : 'VACANCY_NOT_OPEN',
        });
      for (const action of ['REJECT', 'WITHDRAW', 'TL_DECLINE'] as const)
        expect(
          plan(
            { ...state('SUBMITTED_TO_TL'), vacancyStatus },
            action,
            context(),
          ).ok,
        ).toBe(true);
    },
  );
  it.each([
    ['ON_HOLD', true],
    ['FILLED', true],
    ['CANCELLED', false],
    ['DRAFT', false],
  ] as const)('move back on %s: %s', (vacancyStatus, ok) => {
    expect(
      plan(
        { ...state('SUBMITTED_TO_TL'), vacancyStatus },
        'MOVE_BACK',
        context(),
      ).ok,
    ).toBe(ok);
  });
  it('requires a TL and effective Meet link only on submission', () => {
    expect(
      plan(
        { ...state('NEW'), meetUrl: null, vacancyTeamLeadId: null },
        'START_SCREENING',
        context(),
      ).ok,
    ).toBe(true);
    expect(
      plan(
        { ...state('IN_WORK'), vacancyTeamLeadId: null },
        'SUBMIT_TO_TL',
        context(),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_HAS_NO_TEAM_LEAD' });
    expect(
      plan({ ...state('IN_WORK'), meetUrl: null }, 'SUBMIT_TO_TL', context()),
    ).toEqual({ ok: false, code: 'MEET_LINK_REQUIRED' });
  });
  it.each(['TL_ACCEPT', 'TL_DECLINE'] as const)(
    '%s requires a pending decision',
    (action) => {
      for (const tlDecision of ['ACCEPTED', null] as const)
        expect(
          plan({ ...state('SUBMITTED_TO_TL'), tlDecision }, action, context()),
        ).toEqual({ ok: false, code: 'TL_DECISION_NOT_PENDING' });
    },
  );
  it('checks permission before version and version before source stage', () => {
    expect(
      plan(state('OFFER'), 'START_SCREENING', context(new Set()), 1),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(plan(state('OFFER'), 'START_SCREENING', context(), 1)).toEqual({
      ok: false,
      code: 'STALE_STATE',
    });
    expect(plan(state('OFFER'), 'START_SCREENING', context())).toEqual({
      ok: false,
      code: 'INVALID_TRANSITION',
    });
  });
  it('refuses a move back out of probation as immutable and leaves no transition from it [PROB-05, D181]', () => {
    expect(plan(state('PROBATION'), 'MOVE_BACK', context())).toEqual({
      ok: false,
      code: 'PROBATION_IMMUTABLE',
    });
    expect(plan(state('PROBATION'), 'MOVE_BACK', context(new Set()))).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
    for (const action of PIPELINE_ACTIONS)
      expect(transitionFor(action, 'PROBATION')).toBeNull();
    expect(availableActions(state('PROBATION'), context())).toEqual([]);
  });
  it('preserves ADD_TO_VACANCY guards', () => {
    expect(
      plan(
        { ...state(null), activeInGroup: true },
        'ADD_TO_VACANCY',
        context(),
      ),
    ).toEqual({ ok: false, code: 'ACTIVE_APPLICATION_IN_GROUP' });
    expect(
      plan(
        { ...state(null), vacancyStatus: 'ON_HOLD' },
        'ADD_TO_VACANCY',
        context(),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
    expect(
      plan(
        { ...state('NEW'), vacancyDeleted: true },
        'START_SCREENING',
        context(),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
  });
  it('restores the recorded stage and refuses non-rejections, system reasons and occupied groups', () => {
    expect(plan(state('REJECTED'), 'UNDO_REJECT', context())).toMatchObject({
      ok: true,
      to: 'SUBMITTED_TO_TL',
      undo: { window: '7D' },
    });
    expect(plan(state('WITHDRAWN'), 'UNDO_REJECT', context())).toEqual({
      ok: false,
      code: 'INVALID_TRANSITION',
    });
    for (const patch of [{ undo: null }, { systemRejection: true }])
      expect(
        plan({ ...state('REJECTED'), ...patch }, 'UNDO_REJECT', context()),
      ).toEqual({ ok: false, code: 'UNDO_NOT_AVAILABLE' });
    expect(
      plan(
        { ...state('REJECTED'), activeInGroup: true },
        'UNDO_REJECT',
        context(),
      ),
    ).toEqual({ ok: false, code: 'ACTIVE_APPLICATION_IN_GROUP' });
    expect(
      plan(
        { ...state('REJECTED'), vacancyStatus: 'CANCELLED' },
        'UNDO_REJECT',
        context(),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
  });

  it('refuses to restore Team Lead stage without a Team Lead on the vacancy, but restores earlier stages', () => {
    const closed = state('REJECTED');
    if (closed.undo === null) throw new Error('Expected close facts');
    expect(
      plan({ ...closed, vacancyTeamLeadId: null }, 'UNDO_REJECT', context()),
    ).toEqual({ ok: false, code: 'VACANCY_HAS_NO_TEAM_LEAD' });
    for (const closedFromStage of ['TL_INTERVIEW', 'POLYGRAPH'] as const)
      expect(
        plan(
          {
            ...closed,
            vacancyTeamLeadId: null,
            undo: { ...closed.undo, closedFromStage },
          },
          'UNDO_REJECT',
          context(),
        ),
      ).toEqual({ ok: false, code: 'VACANCY_HAS_NO_TEAM_LEAD' });
    expect(
      plan(
        {
          ...closed,
          vacancyTeamLeadId: null,
          undo: { ...closed.undo, closedFromStage: 'IN_WORK' },
        },
        'UNDO_REJECT',
        context(),
      ),
    ).toMatchObject({ ok: true, to: 'IN_WORK' });
  });

  it('allows undo while the vacancy is open, on hold or filled', () => {
    for (const vacancyStatus of ['OPEN', 'ON_HOLD', 'FILLED'] as const)
      expect(
        plan({ ...state('REJECTED'), vacancyStatus }, 'UNDO_REJECT', context()),
      ).toMatchObject({ ok: true, to: 'SUBMITTED_TO_TL' });
  });

  it('uses the decider path without the seven-day grant and propagates undo refusals', () => {
    const closed: ApplicationState = {
      ...state('REJECTED'),
      undo: {
        closedAt: now,
        closedBy: 'tl',
        closedFromStage: 'IN_WORK',
        handoverDueAt: new Date(now.getTime() + 5000),
        handoverAt: null,
        routed: false,
      },
    };
    const decider = { ...context(new Set()), canUndoClose: true };
    expect(plan(closed, 'UNDO_REJECT', decider)).toMatchObject({
      ok: true,
      to: 'IN_WORK',
      undo: { window: '5S' },
    });
    expect(plan(closed, 'UNDO_REJECT', context(new Set()))).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(
      plan(closed, 'UNDO_REJECT', {
        ...decider,
        clock: { now: () => new Date(now.getTime() + 7001) },
      }),
    ).toEqual({ ok: false, code: 'UNDO_WINDOW_EXPIRED' });
    if (closed.undo === null) throw new Error('Expected close facts');
    expect(
      plan(
        { ...closed, undo: { ...closed.undo, routed: true } },
        'UNDO_REJECT',
        decider,
      ),
    ).toEqual({ ok: false, code: 'PASSED_ON_TO_NEXT_TL' });
    expect(
      plan(
        { ...state('REJECTED'), vacancyDeleted: true },
        'UNDO_REJECT',
        context(),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
    for (const vacancyStatus of ['OPEN', 'ON_HOLD', 'FILLED'] as const)
      expect(
        plan({ ...closed, vacancyStatus }, 'UNDO_REJECT', decider).ok,
      ).toBe(true);
  });
});

describe('expired undo is a blocked action [PIPE-05, D188]', () => {
  const later = new Date(now.getTime() + 30 * 86_400_000);
  const after = (grants?: ReadonlySet<PipelinePermission>) => ({
    ...context(grants),
    clock: { now: () => later },
  });
  const expired = {
    action: 'UNDO_REJECT',
    reason: 'UNDO_WINDOW_EXPIRED',
  };
  const rejected = state('REJECTED');
  if (rejected.undo === null) throw new Error('Expected close facts');
  const facts = rejected.undo;

  it('is listed for a holder of the seven-day grant only', () => {
    expect(blockedActions(rejected, after())).toEqual([expired]);
    expect(
      blockedActions(
        { ...rejected, undo: { ...facts, closedBy: 'tl', handoverDueAt: now } },
        { ...after(new Set()), canUndoClose: true },
      ),
    ).toEqual([]);
    expect(blockedActions(rejected, context())).toEqual([]);
  });

  it('is never listed for a routed, system, unknown or withdrawn closure', () => {
    for (const patch of [
      { undo: { ...facts, routed: true } },
      { undo: { ...facts, closedFromStage: null } },
      { undo: null },
      { systemRejection: true },
    ])
      expect(blockedActions({ ...rejected, ...patch }, after())).toEqual([]);
    expect(blockedActions(state('WITHDRAWN'), after())).toEqual([]);
  });

  it('does not turn another undo refusal into a block', () => {
    for (const patch of [
      { vacancyStatus: 'CANCELLED' as const },
      { vacancyTeamLeadId: null },
      { activeInGroup: true },
    ])
      expect(blockedActions({ ...rejected, ...patch }, context())).toEqual([]);
  });
});

describe('polygraph review guards [POLY-05, D183, D240]', () => {
  const reviewed = (
    status: PolygraphReviewFacts['status'],
    outcome: PolygraphReviewFacts['outcome'],
    vacancyStatus: ApplicationState['vacancyStatus'] = 'OPEN',
  ): ApplicationState => ({
    ...state('POLYGRAPH'),
    vacancyStatus,
    polygraph: { status, outcome },
  });

  it('offers nothing without the attempt facts', () => {
    expect(
      availableActions(state('POLYGRAPH'), context()).filter(({ action }) =>
        action.startsWith('POLYGRAPH_'),
      ),
    ).toEqual([]);
  });

  it.each([
    ['PENDING_REVIEW', 'FAIL'],
    ['PENDING_REVIEW', null],
    ['PASSED', 'PASS'],
    ['SCHEDULED', null],
  ] as const)('does not move %s with %s to «Офер»', (status, outcome) => {
    expect(
      plan(reviewed(status, outcome), 'POLYGRAPH_CONFIRM', context()),
    ).toEqual({ ok: false, code: 'INVALID_TRANSITION' });
  });

  it.each([
    'UNASSIGNED',
    'ASSIGNED',
    'SCHEDULED',
    'NO_SHOW',
    'PENDING_REVIEW',
    'RESULT_RETURNED',
    'PASSED',
    'CANCELLED',
  ] as const)('does not reject from a %s attempt', (status) => {
    expect(plan(reviewed(status, null), 'POLYGRAPH_REJECT', context())).toEqual(
      { ok: false, code: 'INVALID_TRANSITION' },
    );
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)('on %s refuses a pass and allows a rejection', (status, code) => {
    expect(
      plan(
        reviewed('PENDING_REVIEW', 'PASS', status),
        'POLYGRAPH_CONFIRM',
        context(),
      ),
    ).toEqual({ ok: false, code });
    expect(
      plan(
        reviewed('NOT_CONFIRMED', null, status),
        'POLYGRAPH_REJECT',
        context(),
      ).ok,
    ).toBe(true);
  });
});
