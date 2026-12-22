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
  plan,
  isOnBehalf,
  type ApplicationState,
  type MachineContext,
} from '../../../server/domain/pipeline/machine';

const now = new Date('2027-01-11T12:00:00Z');
const sources = {
  ADD_TO_VACANCY: [null],
  START_SCREENING: ['NEW'],
  SUBMIT_TO_TL: ['IN_WORK'],
  TL_ACCEPT: ['SUBMITTED_TO_TL'],
  TL_DECLINE: ['SUBMITTED_TO_TL'],
  REJECT: ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL'],
  WITHDRAW: ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL'],
  MOVE_BACK: ['SUBMITTED_TO_TL'],
  UNDO_REJECT: ['REJECTED'],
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
} satisfies Record<PipelineAction, Stage>;
const permissions: readonly PipelinePermission[] = [
  ...new Set<PipelinePermission>([
    ...Object.values(permissionFor),
    'application.tl_decision.on_behalf',
  ]),
];
const permissionSets = Array.from(
  { length: 2 ** permissions.length },
  (_, mask) =>
    new Set(permissions.filter((_, index) => (mask & (1 << index)) !== 0)),
);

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

describe('3.1 transition table [PIPE-01, PIPE-06]', () => {
  it('contains exactly the 3.1 actions and preserves DIRECT creation', () => {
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
      it(`${stage} x ${action} x all ${permissionSets.length} permission sets`, () => {
        const allowedSources: readonly (Stage | null)[] = sources[action];
        expect(transitionFor(action, stage) !== null).toBe(
          allowedSources.includes(stage),
        );
        for (const grants of permissionSets) {
          for (const actorId of ['tl', 'rec']) {
            const mctx = { ...context(grants), actorId };
            const permission =
              actorId === 'rec' &&
              (action === 'TL_ACCEPT' || action === 'TL_DECLINE')
                ? 'application.tl_decision.on_behalf'
                : permissionFor[action];
            const result = plan(state(stage), action, mctx);
            expect(result.ok).toBe(
              allowedSources.includes(stage) && grants.has(permission),
            );
            if (result.ok) expect(result.to).toBe(destinations[action]);
            expect(
              availableActions(state(stage), mctx).some(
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
    'blocks forward movement on %s and permits closing/back',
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
      for (const action of [
        'REJECT',
        'WITHDRAW',
        'MOVE_BACK',
        'TL_DECLINE',
      ] as const)
        expect(
          plan(
            { ...state('SUBMITTED_TO_TL'), vacancyStatus },
            action,
            context(),
          ).ok,
        ).toBe(true);
    },
  );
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
