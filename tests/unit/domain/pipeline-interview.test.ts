import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  changeScreeningSchema,
  interviewNoShowSchema,
  interviewPassSchema,
  interviewRejectSchema,
  interviewUpdateSchema,
  rescheduleAcceptCounterSchema,
  rescheduleConfirmSchema,
  rescheduleProposalSchema,
  scheduleTlInterviewSchema,
} from '../../../lib/schemas/interview';
import type { Stage, VacancyStatus } from '../../../server/authz/types';
import {
  availableActions,
  blockedActions,
  plan,
  type ApplicationState,
  type InterviewFacts,
  type MachineContext,
  type PipelineCall,
} from '../../../server/domain/pipeline/machine';
import {
  PIPELINE_ACTIONS,
  type PipelineAction,
  type PipelinePermission,
} from '../../../server/domain/pipeline/transitions';
import { vacancyPolicy } from '../../../server/domain/pipeline/vacancy-policy';
import {
  releasedActions,
  releasedBlocked,
  releasedPlan,
  releasedTransitionFor,
} from '../../../server/services/shared/pipeline-release';

const start = new Date('2027-01-12T13:00:00Z');
const at = (offsetMs: number) => new Date(start.getTime() + offsetMs);
const before = at(-1);
const after = at(1);

const permissions = new Set<PipelinePermission>([
  'application.create',
  'application.move.in_work',
  'application.move.submitted_to_tl',
  'application.tl_decision',
  'application.tl_decision.on_behalf',
  'application.move.tl_interview',
  'application.move.polygraph',
  'application.interview.manage',
  'application.interview.reschedule_request',
  'application.interview.reject',
  'application.reject.recruiting',
  'application.reject.hr',
  'application.withdraw',
  'application.move_back.recruiting',
  'application.move_back.hr',
  'application.reject.undo',
]);

function context(now: Date = before, actorId = 'tl'): MachineContext {
  return {
    actorId,
    permissions,
    clock: { now: () => now },
    undoPolicy: { deciderGraceMs: 2000, headRecruiterDays: 7 },
    canUndoClose: false,
  };
}

const interview = (patch: Partial<InterviewFacts> = {}): InterviewFacts => ({
  kind: 'TL_INTERVIEW',
  status: 'SCHEDULED',
  scheduledAt: start,
  pending: null,
  ...patch,
});
const pendingRecruiter = interview({
  status: 'RESCHEDULE_PENDING',
  pending: 'PENDING_RECRUITER',
});
const pendingLead = interview({
  status: 'RESCHEDULE_PENDING',
  pending: 'PENDING_TL',
});

function state(
  stage: Stage,
  patch: Partial<ApplicationState> = {},
): ApplicationState {
  return {
    stage,
    version: 1,
    vacancyStatus: 'OPEN',
    teamLeadId: 'tl',
    vacancyTeamLeadId: 'tl',
    tlDecision: 'ACCEPTED',
    meetUrl: null,
    undo: null,
    systemRejection: false,
    activeInGroup: false,
    vacancyDeleted: false,
    interview: interview(),
    ...patch,
  };
}

interface Input {
  readonly scheduledAt?: Date;
  readonly slotsAt?: readonly Date[];
}

const future = new Date('2027-02-01T10:00:00Z');

function call(action: PipelineAction, input: Input = {}): PipelineCall {
  switch (action) {
    case 'SCHEDULE_TL_INTERVIEW':
      return { action, input: { scheduledAt: input.scheduledAt ?? future } };
    case 'INTERVIEW_UPDATE':
      return { action, input: { scheduledAt: input.scheduledAt ?? null } };
    case 'REQUEST_RESCHEDULE':
    case 'CONFIRM_RESCHEDULE':
    case 'COUNTER_PROPOSE':
    case 'TL_CONFIRM_COUNTER':
      return { action, input: { slotsAt: input.slotsAt ?? [future] } };
    default:
      return action;
  }
}

function outcome(
  action: PipelineAction,
  patch: Partial<ApplicationState>,
  now: Date,
  input?: Input,
  stage: Stage = 'TL_INTERVIEW',
) {
  const result = plan(state(stage, patch), call(action, input), context(now));
  return result.ok ? 'OK' : result.code;
}

describe('time boundaries around the start [RESCH-01, RESCH-04, PIPE-08]', () => {
  it.each([
    ['TL_INTERVIEW_PASS', 'INTERVIEW_NOT_HELD', 'OK', 'OK'],
    ['TL_INTERVIEW_REJECT', 'INTERVIEW_NOT_HELD', 'OK', 'OK'],
    ['MARK_NO_SHOW', 'INTERVIEW_NOT_STARTED', 'OK', 'OK'],
    [
      'INTERVIEW_UPDATE',
      'OK',
      'INTERVIEW_ALREADY_STARTED',
      'INTERVIEW_ALREADY_STARTED',
    ],
    [
      'REQUEST_RESCHEDULE',
      'OK',
      'INTERVIEW_ALREADY_STARTED',
      'INTERVIEW_ALREADY_STARTED',
    ],
  ] as const)('%s before, at and after the start', (action, ...expected) => {
    expect(
      [before, start, after].map((now) => outcome(action, {}, now)),
    ).toEqual(expected);
  });

  it('uses the instant, so the Kyiv summer time change shifts nothing', () => {
    const summer = new Date('2027-03-29T10:00:00+03:00');
    const facts = { interview: interview({ scheduledAt: summer }) };
    expect(
      outcome('MARK_NO_SHOW', facts, new Date('2027-03-29T06:59:59.999Z')),
    ).toBe('INTERVIEW_NOT_STARTED');
    expect(
      outcome('MARK_NO_SHOW', facts, new Date('2027-03-29T07:00:00Z')),
    ).toBe('OK');
  });
});

describe('required interview state', () => {
  const none = null;
  const screening = interview({ kind: 'SCREENING' });
  const closed = (
    ['COMPLETED', 'CANCELLED', 'NO_SHOW_CANDIDATE', 'NO_SHOW_TL'] as const
  ).map((status) => interview({ status }));

  it('records a result only for a held interview', () => {
    for (const facts of [none, screening, ...closed])
      for (const action of [
        'TL_INTERVIEW_PASS',
        'TL_INTERVIEW_REJECT',
      ] as const)
        expect(outcome(action, { interview: facts }, after)).toBe(
          'INTERVIEW_NOT_HELD',
        );
  });

  it.each([
    ['TL_INTERVIEW_PASS', 'CLOSED', ['OPEN']],
    [
      'TL_INTERVIEW_REJECT',
      'CLOSED',
      ['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'],
    ],
    ['MARK_NO_SHOW', 'NO_SHOW', ['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED']],
  ] as const)(
    '%s closes an open request as %s, only after the start [D202-7]',
    (action, closesRequest, allowed) => {
      for (const facts of [pendingRecruiter, pendingLead])
        for (const vacancyStatus of [
          'OPEN',
          'ON_HOLD',
          'FILLED',
          'CANCELLED',
        ] as const) {
          const current = state('TL_INTERVIEW', {
            vacancyStatus,
            interview: facts,
          });
          const result = plan(current, action, context(after));
          expect(result.ok).toBe(
            (allowed as readonly string[]).includes(vacancyStatus),
          );
          if (result.ok) expect(result.closesRequest).toBe(closesRequest);
          expect(plan(current, action, context(before)).ok).toBe(false);
        }
      expect(
        plan(state('TL_INTERVIEW'), action, context(after)),
      ).not.toHaveProperty('closesRequest');
    },
  );

  it('changes the screening call only while it is scheduled, past time allowed', () => {
    const patch = { interview: screening };
    expect(
      outcome(
        'CHANGE_SCREENING',
        patch,
        after,
        { scheduledAt: before },
        'IN_WORK',
      ),
    ).toBe('OK');
    for (const facts of [
      none,
      interview(),
      interview({ kind: 'SCREENING', status: 'CANCELLED' }),
    ])
      expect(
        outcome(
          'CHANGE_SCREENING',
          { interview: facts },
          before,
          undefined,
          'IN_WORK',
        ),
      ).toBe('INVALID_TRANSITION');
  });

  it('refuses reschedule answers without the matching pending request', () => {
    for (const facts of [none, interview(), pendingLead, ...closed])
      for (const action of ['CONFIRM_RESCHEDULE', 'COUNTER_PROPOSE'] as const)
        expect(outcome(action, { interview: facts }, before)).toBe(
          'NO_RESCHEDULE_PENDING',
        );
    for (const facts of [none, interview(), pendingRecruiter, ...closed])
      expect(outcome('TL_CONFIRM_COUNTER', { interview: facts }, before)).toBe(
        'NO_RESCHEDULE_PENDING',
      );
  });

  it('keeps an unanswered request answerable after the old time', () => {
    const slot = { slotsAt: [at(86_400_000)] };
    expect(
      outcome(
        'CONFIRM_RESCHEDULE',
        { interview: pendingRecruiter },
        after,
        slot,
      ),
    ).toBe('OK');
    expect(
      outcome('COUNTER_PROPOSE', { interview: pendingRecruiter }, after, slot),
    ).toBe('OK');
    expect(
      outcome('TL_CONFIRM_COUNTER', { interview: pendingLead }, after, slot),
    ).toBe('OK');
    expect(
      outcome('MARK_NO_SHOW', { interview: pendingRecruiter }, after),
    ).toBe('OK');
  });

  it('lets the Team Lead propose again but never twice to the recruiter', () => {
    expect(
      outcome('REQUEST_RESCHEDULE', { interview: pendingLead }, before),
    ).toBe('OK');
    expect(
      outcome('REQUEST_RESCHEDULE', { interview: pendingRecruiter }, before),
    ).toBe('INVALID_TRANSITION');
    for (const facts of [none, screening, ...closed])
      expect(outcome('REQUEST_RESCHEDULE', { interview: facts }, before)).toBe(
        'INVALID_TRANSITION',
      );
  });

  it.each([
    ['CONFIRM_RESCHEDULE', pendingRecruiter, 'SLOT_IN_PAST'],
    ['TL_CONFIRM_COUNTER', pendingLead, 'SLOT_IN_PAST'],
    ['COUNTER_PROPOSE', pendingRecruiter, 'TIME_IN_PAST'],
    ['REQUEST_RESCHEDULE', interview(), 'TIME_IN_PAST'],
  ] as const)('%s needs a future slot', (action, facts, code) => {
    const now = at(-3_600_000);
    const patch = { interview: facts };
    expect(
      outcome(action, patch, now, { slotsAt: [at(86_400_000), now] }),
    ).toBe(code);
    expect(
      outcome(action, patch, now, { slotsAt: [new Date(now.getTime() + 1)] }),
    ).toBe('OK');
  });

  it('schedules only after the Team Lead accepted, with a Team Lead and a future time', () => {
    const run = (patch: Partial<ApplicationState>, scheduledAt = after) =>
      outcome(
        'SCHEDULE_TL_INTERVIEW',
        patch,
        start,
        { scheduledAt },
        'SUBMITTED_TO_TL',
      );
    expect(run({})).toBe('OK');
    expect(run({}, start)).toBe('TIME_IN_PAST');
    expect(run({ tlDecision: 'PENDING' })).toBe('TL_NOT_ACCEPTED');
    expect(run({ tlDecision: null })).toBe('TL_NOT_ACCEPTED');
    expect(run({ teamLeadId: null })).toBe('VACANCY_HAS_NO_TEAM_LEAD');
  });
});

describe('no-show and new appointment [RESCH-04]', () => {
  it.each(['NO_SHOW_CANDIDATE', 'NO_SHOW_TL'] as const)(
    'after %s only a new future time reopens the interview',
    (status) => {
      const patch = { interview: interview({ status }) };
      expect(
        outcome('INTERVIEW_UPDATE', patch, after, { scheduledAt: at(2) }),
      ).toBe('OK');
      expect(outcome('INTERVIEW_UPDATE', patch, after)).toBe('TIME_IN_PAST');
      expect(
        outcome('INTERVIEW_UPDATE', patch, after, { scheduledAt: after }),
      ).toBe('TIME_IN_PAST');
      expect(outcome('MARK_NO_SHOW', patch, after)).toBe('INVALID_TRANSITION');
    },
  );

  it('accepts a second no-show on the new appointment and closes nothing by itself', () => {
    const second = state('TL_INTERVIEW', {
      interview: interview({ scheduledAt: at(86_400_000) }),
    });
    const later = context(at(86_400_000));
    expect(plan(second, 'MARK_NO_SHOW', later)).toMatchObject({
      ok: true,
      to: 'TL_INTERVIEW',
    });
    const marked = {
      ...second,
      interview: interview({ status: 'NO_SHOW_CANDIDATE' }),
    };
    expect(availableActions(marked, later).map((item) => item.action)).toEqual([
      'REJECT',
      'WITHDRAW',
      'MOVE_BACK',
      'INTERVIEW_UPDATE',
    ]);
  });

  it('changes a link without a new time while the interview is ahead', () => {
    expect(outcome('INTERVIEW_UPDATE', {}, before, {})).toBe('OK');
    expect(
      outcome('INTERVIEW_UPDATE', {}, before, { scheduledAt: before }),
    ).toBe('TIME_IN_PAST');
    expect(
      outcome('INTERVIEW_UPDATE', { interview: pendingRecruiter }, before, {
        scheduledAt: after,
      }),
    ).toBe('OK');
  });
});

describe('vacancy status [PIPE-10, D200]', () => {
  const statuses: readonly VacancyStatus[] = [
    'OPEN',
    'ON_HOLD',
    'CANCELLED',
    'FILLED',
    'DRAFT',
  ];

  it('is one table', () => {
    expect(
      statuses.map((status) => Object.values(vacancyPolicy(status))),
    ).toEqual([
      [true, true, true, true],
      [false, true, true, false],
      [false, false, false, false],
      [false, true, true, true],
      [false, false, false, false],
    ]);
  });

  const closedCodes = (action: PipelineAction, facts = interview()) =>
    statuses.map((vacancyStatus) =>
      outcome(
        action,
        { vacancyStatus, interview: facts },
        action === 'TL_INTERVIEW_PASS' ||
          action === 'TL_INTERVIEW_REJECT' ||
          action === 'MARK_NO_SHOW'
          ? after
          : before,
        undefined,
        action === 'SCHEDULE_TL_INTERVIEW'
          ? 'SUBMITTED_TO_TL'
          : action === 'CHANGE_SCREENING'
            ? 'IN_WORK'
            : 'TL_INTERVIEW',
      ),
    );

  it('advances only on an open vacancy', () => {
    for (const action of [
      'SCHEDULE_TL_INTERVIEW',
      'TL_INTERVIEW_PASS',
    ] as const)
      expect(closedCodes(action)).toEqual([
        'OK',
        'VACANCY_ON_HOLD',
        'VACANCY_NOT_OPEN',
        'VACANCY_NOT_OPEN',
        'VACANCY_NOT_OPEN',
      ]);
  });

  it.each([
    ['CHANGE_SCREENING', interview({ kind: 'SCREENING' })],
    ['INTERVIEW_UPDATE', interview()],
    ['REQUEST_RESCHEDULE', interview()],
    ['CONFIRM_RESCHEDULE', pendingRecruiter],
    ['COUNTER_PROPOSE', pendingRecruiter],
    ['TL_CONFIRM_COUNTER', pendingLead],
    ['MOVE_BACK', interview()],
  ] as const)('%s stops on a cancelled vacancy', (action, facts) => {
    expect(closedCodes(action, facts)).toEqual([
      'OK',
      'OK',
      'VACANCY_NOT_OPEN',
      'OK',
      'VACANCY_NOT_OPEN',
    ]);
  });

  it.each([
    'MARK_NO_SHOW',
    'TL_INTERVIEW_REJECT',
    'REJECT',
    'WITHDRAW',
  ] as const)('%s works in any status', (action) => {
    expect(closedCodes(action)).toEqual(['OK', 'OK', 'OK', 'OK', 'OK']);
  });

  it.each([
    ['POLYGRAPH', 'VACANCY_NOT_OPEN'],
    ['SUBMITTED_TO_TL', 'VACANCY_NOT_OPEN'],
  ] as const)('move back from %s on a cancelled vacancy: %s', (stage, code) => {
    expect(
      outcome(
        'MOVE_BACK',
        { vacancyStatus: 'CANCELLED' },
        before,
        undefined,
        stage,
      ),
    ).toBe(code);
  });

  it('refuses interview changes on a deleted vacancy', () => {
    expect(outcome('INTERVIEW_UPDATE', { vacancyDeleted: true }, before)).toBe(
      'VACANCY_NOT_OPEN',
    );
  });
});

describe('vacancy blocks of the interview stage [PIPE-08, UX §1.4]', () => {
  const held = [
    'TL_INTERVIEW_PASS',
    'INTERVIEW_UPDATE',
    'REQUEST_RESCHEDULE',
    'CONFIRM_RESCHEDULE',
    'COUNTER_PROPOSE',
    'TL_CONFIRM_COUNTER',
  ];
  const blocked = (
    vacancyStatus: VacancyStatus,
    facts: InterviewFacts,
    now = before,
  ) =>
    blockedActions(
      {
        interview: facts,
        stage: 'TL_INTERVIEW',
        version: 1,
        vacancyStatus,
        teamLeadId: 'tl',
        vacancyTeamLeadId: 'tl',
        tlDecision: 'ACCEPTED',
        meetUrl: null,
        undo: null,
        systemRejection: false,
        activeInGroup: false,
        vacancyDeleted: false,
      },
      context(now),
    ).filter(({ action }) => held.includes(action));
  const actionsOf = (...args: Parameters<typeof blocked>) =>
    blocked(...args).map(({ action }) => action);

  it('blocks nothing on an open or filled vacancy before the start', () => {
    expect(blocked('OPEN', interview())).toEqual([]);
    expect(blocked('FILLED', interview())).toEqual([]);
  });

  it('blocks the pass, only once the interview has started, on hold and filled', () => {
    expect(blocked('ON_HOLD', interview(), after)).toEqual([
      { action: 'TL_INTERVIEW_PASS', reason: 'VACANCY_ON_HOLD' },
    ]);
    expect(blocked('FILLED', interview(), after)).toEqual([
      { action: 'TL_INTERVIEW_PASS', reason: 'VACANCY_CLOSED' },
    ]);
  });

  it('blocks the time change and reschedule steps that the state allows on a cancelled vacancy', () => {
    expect(actionsOf('CANCELLED', interview())).toEqual([
      'INTERVIEW_UPDATE',
      'REQUEST_RESCHEDULE',
    ]);
    expect(actionsOf('CANCELLED', pendingRecruiter)).toEqual([
      'INTERVIEW_UPDATE',
      'CONFIRM_RESCHEDULE',
      'COUNTER_PROPOSE',
    ]);
  });
});

describe('blocked move back on a cancelled vacancy [D202-1]', () => {
  const cancelled = (stage: Stage) =>
    state(stage, { vacancyStatus: 'CANCELLED' });

  it('gives the closed-vacancy reason only to a holder of the permission', () => {
    expect(
      releasedBlocked(cancelled('SUBMITTED_TO_TL'), context()),
    ).toContainEqual({ action: 'MOVE_BACK', reason: 'VACANCY_CLOSED' });
    expect(
      releasedBlocked(cancelled('SUBMITTED_TO_TL'), {
        ...context(),
        permissions: new Set(),
      }).map(({ action }) => action),
    ).not.toContain('MOVE_BACK');
  });

  it.each(['TL_INTERVIEW', 'POLYGRAPH'] as const)(
    'gives the closed-vacancy reason at %s',
    (stage) => {
      expect(releasedBlocked(cancelled(stage), context())).toEqual([
        { action: 'MOVE_BACK', reason: 'VACANCY_CLOSED' },
      ]);
    },
  );
});

describe('undo per closed stage [PIPE-07]', () => {
  it.each([
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
    'PROBATION',
  ] as const)('restores %s, and not on a cancelled vacancy', (stage) => {
    const closed = state('REJECTED', {
      undo: {
        closedAt: start,
        closedBy: 'other',
        closedFromStage: stage,
        handoverDueAt: null,
        handoverAt: null,
        routed: false,
      },
    });
    expect(plan(closed, 'UNDO_REJECT', context(after))).toMatchObject({
      ok: true,
      to: stage,
    });
    expect(
      plan(
        { ...closed, vacancyStatus: 'CANCELLED' },
        'UNDO_REJECT',
        context(after),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
  });
});

describe('release boundary', () => {
  const later = ['TL_INTERVIEW', 'POLYGRAPH'] as const;

  it.each(later)('releases reject, withdraw and move back at %s', (stage) => {
    for (const action of ['REJECT', 'WITHDRAW', 'MOVE_BACK'] as const) {
      expect(releasedPlan(state(stage), action, context(), 1)).toMatchObject({
        ok: true,
      });
      expect(releasedTransitionFor(action, stage)).not.toBeNull();
    }
  });

  it('offers reject, withdraw and move back at the later stages', () => {
    for (const stage of later)
      for (const facts of [interview(), pendingRecruiter, pendingLead])
        for (const now of [before, after])
          expect(
            releasedActions(
              state(stage, { interview: facts }),
              context(now),
            ).map((item) => item.action),
          ).toEqual(['REJECT', 'WITHDRAW', 'MOVE_BACK']);
    expect(
      releasedActions(state('SUBMITTED_TO_TL'), context()).map(
        (item) => item.action,
      ),
    ).toEqual(['REJECT', 'WITHDRAW', 'MOVE_BACK', 'SCHEDULE_TL_INTERVIEW']);
  });

  it('releases scheduling only after the Team Lead accepted', () => {
    expect(
      releasedPlan(
        state('SUBMITTED_TO_TL'),
        call('SCHEDULE_TL_INTERVIEW'),
        context(),
        1,
      ),
    ).toMatchObject({ ok: true, to: 'TL_INTERVIEW' });
    const blockedFor = (tlDecision: 'PENDING' | 'ACCEPTED') =>
      releasedBlocked(
        state('SUBMITTED_TO_TL', { tlDecision, vacancyStatus: 'ON_HOLD' }),
        context(),
      ).map(({ action }) => action);
    expect(blockedFor('ACCEPTED')).toContain('SCHEDULE_TL_INTERVIEW');
    expect(blockedFor('PENDING')).not.toContain('SCHEDULE_TL_INTERVIEW');
  });

  it('refuses every other new action', () => {
    for (const action of PIPELINE_ACTIONS.slice(
      PIPELINE_ACTIONS.indexOf('SCHEDULE_TL_INTERVIEW') + 1,
    ))
      for (const stage of ['IN_WORK', 'SUBMITTED_TO_TL', ...later] as const)
        expect(releasedPlan(state(stage), call(action), context(), 1)).toEqual({
          ok: false,
          code: 'INVALID_TRANSITION',
        });
  });

  const machinePath = String.raw`['"][^'"]*pipeline\/machine['"]`;
  const bypasses = [
    new RegExp(
      String.raw`(?:import|export)\s*(?:type\s+)?\{[^}]*\b(?:plan|availableActions)\b[^}]*\}\s*from\s*${machinePath}`,
    ),
    new RegExp(String.raw`\*\s*(?:as\s+\w+\s+)?from\s*${machinePath}`),
    new RegExp(String.raw`import\(\s*${machinePath}`),
    /\bPIPELINE_TRANSITIONS\b/,
    /\btransitionFor\(\s*(?!'ADD_TO_VACANCY')/,
  ];
  const bypassing = (source: string) =>
    bypasses.some((pattern) => pattern.test(source));

  it.each([
    "import { plan } from '@/server/domain/pipeline/machine';",
    "import {\n  availableActions as list,\n} from '../domain/pipeline/machine';",
    "import * as machine from '@/server/domain/pipeline/machine';",
    "export { plan } from '../pipeline/machine';",
    "const machine = await import('@/server/domain/pipeline/machine');",
    'const row = PIPELINE_TRANSITIONS[action];',
    "transitionFor('REJECT', stage)",
    'transitionFor(action, stage)',
  ])('recognises the bypass %s', (source) => {
    expect(bypassing(source)).toBe(true);
  });

  it('is the only way server and app code reaches the state machine', () => {
    const direct = ['server', 'app'].flatMap((root) =>
      readdirSync(join(process.cwd(), root), {
        recursive: true,
        encoding: 'utf8',
      })
        .map((file) => `${root}/${file.replaceAll('\\', '/')}`)
        .filter((file) => /\.tsx?$/.test(file))
        .filter((file) => !file.startsWith('server/domain/pipeline/'))
        .filter((file) => file !== 'server/services/shared/pipeline-release.ts')
        .filter((file) =>
          bypassing(readFileSync(join(process.cwd(), file), 'utf8')),
        ),
    );
    expect(direct).toEqual([]);
  });
});

describe('write entry input [RESCH-01, RESCH-02]', () => {
  const timed = [
    'SCHEDULE_TL_INTERVIEW',
    'INTERVIEW_UPDATE',
    'REQUEST_RESCHEDULE',
    'CONFIRM_RESCHEDULE',
    'COUNTER_PROPOSE',
    'TL_CONFIRM_COUNTER',
  ] as const;
  const stateFor = (action: (typeof timed)[number]) =>
    state(
      action === 'SCHEDULE_TL_INTERVIEW' ? 'SUBMITTED_TO_TL' : 'TL_INTERVIEW',
      {
        interview:
          action === 'TL_CONFIRM_COUNTER'
            ? pendingLead
            : action === 'CONFIRM_RESCHEDULE' || action === 'COUNTER_PROPOSE'
              ? pendingRecruiter
              : interview(),
      },
    );

  it('is a compile error to pass a timed action without input', () => {
    expectTypeOf<Extract<PipelineCall, (typeof timed)[number]>>().toBeNever();
  });

  it.each(timed)('%s cannot be written without its input', (action) => {
    expect(plan(stateFor(action), action as PipelineCall, context())).toEqual({
      ok: false,
      code: 'INPUT_REQUIRED',
    });
    expect(
      availableActions(stateFor(action), context()).map((item) => item.action),
    ).toContain(action);
  });

  it('refuses an empty slot list', () => {
    expect(outcome('REQUEST_RESCHEDULE', {}, before, { slotsAt: [] })).toBe(
      'INPUT_REQUIRED',
    );
  });

  it('refuses when any slot is past', () => {
    expect(
      outcome('REQUEST_RESCHEDULE', {}, before, {
        slotsAt: [at(86_400_000), before],
      }),
    ).toBe('TIME_IN_PAST');
  });
});

describe('request bodies', () => {
  const meetUrl = 'https://meet.google.com/abc-defg-hij';
  const scheduledAt = '2027-01-12T15:00:00+02:00';
  const base = { expectedVersion: 1 };

  it('defaults the duration and bounds it', () => {
    const body = { ...base, meetUrl, scheduledAt };
    expect(scheduleTlInterviewSchema.parse(body).durationMinutes).toBe(45);
    for (const durationMinutes of [4, 481, 5.5])
      expect(
        scheduleTlInterviewSchema.safeParse({ ...body, durationMinutes })
          .success,
      ).toBe(false);
    for (const missing of ['meetUrl', 'scheduledAt'] as const)
      expect(
        scheduleTlInterviewSchema.safeParse({ ...body, [missing]: undefined })
          .success,
      ).toBe(false);
  });

  it('bounds feedback and the Team Lead reasons', () => {
    for (const [length, success] of [
      [9, false],
      [10, true],
      [2000, true],
      [2001, false],
    ] as const)
      expect(
        interviewPassSchema.safeParse({
          ...base,
          feedback: 'а'.repeat(length),
        }).success,
      ).toBe(success);
    const feedback = 'а'.repeat(10);
    for (const reasonCode of [
      'TL_INTERVIEW_FAILED',
      'SALARY_MISMATCH',
      'OTHER',
    ])
      expect(
        interviewRejectSchema.safeParse({ ...base, reasonCode, feedback })
          .success,
      ).toBe(true);
    expect(
      interviewRejectSchema.safeParse({
        ...base,
        reasonCode: 'TL_DECLINED_PROFILE',
        feedback,
      }).success,
    ).toBe(false);
  });

  it('needs at least one change', () => {
    expect(changeScreeningSchema.safeParse(base).success).toBe(false);
    expect(interviewUpdateSchema.safeParse(base).success).toBe(false);
    expect(changeScreeningSchema.safeParse({ ...base, meetUrl }).success).toBe(
      true,
    );
    expect(
      interviewUpdateSchema.safeParse({ ...base, durationMinutes: 60 }).success,
    ).toBe(true);
  });

  it('takes one to three distinct slots with a comment', () => {
    const slot = (hour: number) => ({
      startsAt: `2027-01-13T1${hour}:00:00Z`,
    });
    const parse = (slots: object[], comment = 'Інший час') =>
      rescheduleProposalSchema.safeParse({ ...base, slots, comment }).success;
    expect(parse([slot(0), slot(1), slot(2)])).toBe(true);
    expect(parse([])).toBe(false);
    expect(parse([slot(0), slot(1), slot(2), slot(3)])).toBe(false);
    expect(parse([slot(0), { startsAt: '2027-01-13T12:00:00+02:00' }])).toBe(
      false,
    );
    expect(parse([slot(0)], '  ')).toBe(false);
    expect(parse([slot(0)], 'а'.repeat(501))).toBe(false);
  });

  it('bounds the slot index and the absent side', () => {
    for (const [slotIndex, success] of [
      [-1, false],
      [0, true],
      [2, true],
      [3, false],
    ] as const) {
      expect(
        rescheduleConfirmSchema.safeParse({ ...base, slotIndex }).success,
      ).toBe(success);
      expect(
        rescheduleAcceptCounterSchema.safeParse({ ...base, slotIndex }).success,
      ).toBe(success);
    }
    expect(
      interviewNoShowSchema.safeParse({ ...base, who: 'HR' }).success,
    ).toBe(false);
    expect(
      interviewNoShowSchema.safeParse({ ...base, who: 'TL', extra: 1 }).success,
    ).toBe(false);
  });
});
