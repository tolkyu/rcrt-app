import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CandidatePipelinePanel,
  type PipelineOpen,
} from '@/components/candidates/candidate-pipeline-panel';
import type CandidatePipelineMenu from '@/components/candidates/candidate-pipeline-menu';
import type { Me } from '@/lib/schemas/me';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const ID = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const VERTICAL = '00000000-0000-4000-8000-000000000013';
const OTHER_VERTICAL = '00000000-0000-4000-8000-000000000014';

type MenuModule = { default: typeof CandidatePipelineMenu };

const menuFailure = vi.hoisted(() => ({ once: false }));
vi.mock(
  '@/components/candidates/candidate-pipeline-menu',
  async (importOriginal) => {
    const actual = await importOriginal<MenuModule>();
    return {
      default: (props: Parameters<typeof actual.default>[0]) => {
        if (menuFailure.once) throw new Error('chunk');
        return createElement(actual.default, props);
      },
    };
  },
);

const action = (code: string, onBehalf = false, to = 'IN_WORK') => ({
  action: code,
  to,
  onBehalf,
  undoWindow: null,
});

const application = (overrides: Record<string, unknown> = {}) =>
  candidateCardApplicationSchema.parse({
    id: ID,
    version: 3,
    canReject: false,
    canWithdraw: false,
    canReactivate: false,
    canManageInterview: false,
    subState: null,
    meetLinkStored: true,
    onBehalf: false,
    actions: [],
    stage: 'NEW',
    verticalId: VERTICAL,
    reachedStage: 'NEW',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: VACANCY, number: 'V-0001', title: 'Вакансія' },
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    ...overrides,
  });

const onPipeline = vi.fn<(open: PipelineOpen) => void>();
const onClose = vi.fn<(kind: 'reject' | 'withdraw') => void>();
const onReactivate = vi.fn<() => void>();

const grant = (permission: string, scope: string, verticalId = VERTICAL) => ({
  permission,
  scope,
  stage: null,
  verticalIds: [verticalId],
});

const client = new QueryClient();

function tree(
  value: ReturnType<typeof application>,
  viewerIsTeamLead = false,
  canSetTeamLead = false,
  grants = [
    ...(viewerIsTeamLead
      ? [grant('application.tl_decision', 'SUBMITTED_TO_ME')]
      : []),
    ...(canSetTeamLead ? [grant('vacancy.team_lead.set', 'VERTICAL')] : []),
  ],
) {
  return createElement(QueryClientProvider, {
    client,
    children: createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: candidatesClientMessages(messages),
      children: createElement(CandidatePipelinePanel, {
        candidateId: 'abcdefab-abcd-4abc-8abc-abcdefabcdef',
        application: value,
        grants: grants as Me['grants'],
        telegram: '@olena_k',
        messageOpen,
        onMessageToggle,
        onReactivate,
        routing: {
          capture: () => ({ isCurrent: () => true }),
          onPick: () => undefined,
          onRouted: () => undefined,
        },
        onPipeline,
        onClose,
      }),
    }),
  });
}

const onMessageToggle = vi.fn<() => void>();
let messageOpen = false;

const mount = (...args: Parameters<typeof tree>) => render(tree(...args));

const names = () =>
  screen.queryAllByRole('button').map((item) => item.textContent);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  onPipeline.mockReset();
  onClose.mockReset();
  onReactivate.mockReset();
  onMessageToggle.mockReset();
  messageOpen = false;
});

describe('NEW', () => {
  it('shows start, reject and withdraw for the owner and opens each', () => {
    mount(
      application({
        actions: [action('START_SCREENING')],
        canReject: true,
        canWithdraw: true,
        canReactivate: false,
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(copy.status.new);
    const [start] = screen.getAllByRole('button', {
      name: copy.actions.start,
    });
    fireEvent.click(start as HTMLElement);
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'start',
      onBehalf: false,
    });
    fireEvent.click(
      screen.getAllByRole('button', {
        name: messages.candidates.close.reject,
      })[0] as HTMLElement,
    );
    expect(onClose).toHaveBeenCalledWith('reject');
  });

  it('shows no button for a viewer without actions', () => {
    mount(application());
    expect(names()).toEqual([]);
    expect(screen.getByRole('status').textContent).toBe(copy.status.new);
  });
});

describe('IN_WORK', () => {
  it('offers submit and flags a missing Meet link', () => {
    mount(
      application({
        stage: 'IN_WORK',
        meetLinkStored: false,
        actions: [action('SUBMIT_TO_TL', false, 'SUBMITTED_TO_TL')],
      }),
    );
    expect(
      screen.getAllByRole('button', { name: copy.actions.submit }),
    ).not.toHaveLength(0);
    expect(screen.getByText(copy.status.noMeet)).toBeTruthy();
  });

  it('hides the chip when a link is stored', () => {
    mount(application({ stage: 'IN_WORK', meetLinkStored: true }));
    expect(screen.queryByText(copy.status.noMeet)).toBeNull();
  });
});

describe('SUBMITTED_TO_TL', () => {
  const pending = {
    stage: 'SUBMITTED_TO_TL',
    subState: 'TL_PENDING',
  };

  it('gives the Team Lead accept and decline and no menu', () => {
    mount(
      application({
        ...pending,
        actions: [
          action('TL_ACCEPT', false, 'SUBMITTED_TO_TL'),
          action('TL_DECLINE', false, 'REJECTED'),
        ],
      }),
      true,
    );
    expect(screen.getByRole('status').textContent).toBe(copy.status.pendingOwn);
    fireEvent.click(
      screen.getAllByRole('button', {
        name: copy.actions.decline,
      })[0] as HTMLElement,
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'decline',
      onBehalf: false,
    });
    fireEvent.click(
      screen.getAllByRole('button', {
        name: copy.actions.accept,
      })[0] as HTMLElement,
    );
    expect(onPipeline).toHaveBeenLastCalledWith({
      kind: 'accept',
      onBehalf: false,
    });
    expect(
      screen.queryByRole('button', { name: copy.actions.more }),
    ).toBeNull();
  });

  it('keeps on-behalf decisions and move back in the menu for a recruiter', async () => {
    mount(
      application({
        ...pending,
        actions: [
          action('TL_ACCEPT', true, 'SUBMITTED_TO_TL'),
          action('TL_DECLINE', true, 'REJECTED'),
          action('MOVE_BACK', false, 'IN_WORK'),
        ],
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(copy.status.pending);
    expect(
      screen.queryByRole('button', { name: copy.actions.accept }),
    ).toBeNull();
    const [more] = await screen.findAllByRole('button', {
      name: copy.actions.more,
    });
    fireEvent.pointerDown(more as HTMLElement, { button: 0 });
    fireEvent.click(more as HTMLElement);
    const menu = await screen.findByRole('menu');
    fireEvent.click(
      within(menu).getByRole('menuitem', { name: copy.menu.onBehalfAccept }),
    );
    expect(onPipeline).toHaveBeenCalledWith({ kind: 'accept', onBehalf: true });
  });

  it('shows status only for a Team Lead of another application', () => {
    mount(application(pending), false);
    expect(names()).toEqual([]);
  });

  it.each([
    ['2026-12-21T09:00:00.000Z', '2026-12-24T12:00:00.000Z', true, true],
    ['2026-12-21T09:00:00.000Z', '2026-12-25T12:00:00.000Z', true, false],
    ['2026-12-21T09:00:00.000Z', '2026-12-22T12:00:00.000Z', false, false],
  ])(
    'decided %s, now %s, Team Lead %s shows the notice: %s',
    (decidedAt, now, viewerIsTeamLead, shown) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
      mount(
        application({
          stage: 'SUBMITTED_TO_TL',
          subState: 'TL_ACCEPTED',
          onBehalf: true,
          decidedAt,
        }),
        viewerIsTeamLead,
      );
      expect(screen.queryByText(copy.status.recordedForYou) !== null).toBe(
        shown,
      );
      expect(screen.getByRole('status').textContent).toBe(
        `${copy.status.acceptedOnBehalf} · 21.12.2026`,
      );
      expect(names()).toEqual([]);
    },
  );

  it('shows the accepted status with its date', () => {
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_ACCEPTED',
        decidedAt: '2026-12-21T09:00:00.000Z',
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(
      `${copy.status.accepted} · 21.12.2026`,
    );
  });
});

describe('interview and polygraph [PIPE-05, PIPE-06]', () => {
  const close = messages.candidates.close;

  it('offers reject and withdraw at the interview', async () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        canReject: true,
        canWithdraw: true,
        canReactivate: false,
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: close.withdraw }),
    );
    expect(onClose).toHaveBeenCalledWith('withdraw');
    expect(screen.getByRole('status').textContent).toBe(
      copy.status.interviewNoTime,
    );
    expect(names()).toEqual([close.reject, close.withdraw]);
  });

  const passed = (recordedOnBehalf: boolean) => ({
    status: 'COMPLETED',
    scheduledAt: '2026-11-18T09:00:00.000Z',
    durationMinutes: 45,
    meetUrl: null,
    result: 'PASS',
    completedAt: '2026-11-18T10:00:00.000Z',
    recordedOnBehalf,
    reschedule: null,
  });

  it('shows HR the date of the result and only the rejection', async () => {
    mount(
      application({
        stage: 'POLYGRAPH',
        canReject: true,
        interview: passed(false),
      }),
    );
    expect((await screen.findByRole('status')).textContent).toBe(
      `${copy.status.interviewPassed} · 18.11.2026`,
    );
    expect(screen.queryByText(copy.status.onBehalfOfLead)).toBeNull();
    expect(names()).toEqual([close.reject]);
  });

  it('claims no interview for an application forced to the polygraph', async () => {
    mount(application({ stage: 'POLYGRAPH', canReject: true }));
    expect((await screen.findByRole('status')).textContent).toBe(
      messages.candidates.stages.POLYGRAPH,
    );
    expect(names()).toEqual([close.reject]);
  });

  it('marks a result recorded for the Team Lead', async () => {
    mount(application({ stage: 'POLYGRAPH', interview: passed(true) }));
    expect((await screen.findByRole('status')).textContent).toContain(
      copy.status.onBehalfOfLead,
    );
  });

  it('names the target stage in the move back menu', async () => {
    mount(
      application({
        stage: 'POLYGRAPH',
        actions: [action('MOVE_BACK', false, 'TL_INTERVIEW')],
      }),
    );
    const [trigger] = await screen.findAllByRole('button', {
      name: copy.actions.more,
    });
    await userEvent.click(trigger!);
    await userEvent.click(
      await screen.findByText(
        copy.menu.moveBackTo.replace(
          '{stage}',
          messages.candidates.stages.TL_INTERVIEW,
        ),
      ),
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'moveBack',
      onBehalf: false,
    });
  });

  it('explains a move back which a closed vacancy refuses', async () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        blocked: [{ action: 'MOVE_BACK', reason: 'VACANCY_CLOSED' }],
      }),
    );
    expect(
      (await screen.findByRole('button')).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(screen.getByText(copy.error.moveBackClosed)).toBeTruthy();
  });
});

describe('screening time, Team Lead name and block reasons [PIPE-02]', () => {
  it('names the screening time on the Kyiv clock', () => {
    mount(
      application({
        stage: 'IN_WORK',
        actions: [action('SUBMIT_TO_TL', false, 'SUBMITTED_TO_TL')],
        screeningAt: '2026-11-13T09:00:00.000Z',
      }),
    );
    expect(screen.getByRole('status').textContent).toContain(
      copy.status.inWorkAt.replace('{at}', '13.11, 11:00'),
    );
  });

  it('names the Team Lead to a recruiter and not to the Team Lead', () => {
    const pending = {
      stage: 'SUBMITTED_TO_TL',
      subState: 'TL_PENDING',
      teamLeadName: 'Василь Мороз',
    };
    mount(application(pending));
    expect(screen.getByRole('status').textContent).toBe(
      copy.status.pendingNamed.replace('{name}', 'Василь Мороз'),
    );
    cleanup();
    mount(application(pending), true);
    expect(screen.getByRole('status').textContent).toBe(copy.status.pendingOwn);
  });

  it.each([
    ['VACANCY_ON_HOLD', messages.applications.pipeline.error.onHold],
    ['VACANCY_CLOSED', messages.applications.pipeline.error.notOpen],
    ['NO_TEAM_LEAD', messages.applications.pipeline.error.noTeamLead],
  ])(
    'keeps a disabled submit button with the reason %s',
    async (reason, text) => {
      mount(
        application({
          stage: 'IN_WORK',
          blocked: [{ action: 'SUBMIT_TO_TL', reason }],
        }),
      );
      const [submit] = await screen.findAllByRole('button', {
        name: copy.actions.submit,
      });
      expect(submit?.getAttribute('aria-disabled')).toBe('true');
      expect(submit?.getAttribute('aria-describedby')).toBeTruthy();
      fireEvent.click(submit as HTMLElement);
      expect(onPipeline).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain(text);
    },
  );

  it('says whose application it is when the viewer is not the owner', async () => {
    mount(
      application({
        blocked: [{ action: 'START_SCREENING', reason: 'OTHER_OWNER' }],
      }),
    );
    expect(
      await screen.findByText(
        copy.blocked.otherOwner.replace('{owner}', 'Відповідальний'),
      ),
    ).toBeTruthy();
    expect(names()).toEqual([]);
  });

  it('links to the vacancy only for who may set the Team Lead', async () => {
    const blocked = application({
      stage: 'IN_WORK',
      blocked: [{ action: 'SUBMIT_TO_TL', reason: 'NO_TEAM_LEAD' }],
    });
    mount(blocked);
    await screen.findAllByRole('button', { name: copy.actions.submit });
    expect(
      screen.queryByRole('link', { name: copy.blocked.toVacancy }),
    ).toBeNull();
    cleanup();
    mount(blocked, false, true);
    await screen.findAllByRole('link', { name: copy.blocked.toVacancy });
    expect(
      screen
        .getByRole('link', { name: copy.blocked.toVacancy })
        .getAttribute('href'),
    ).toBe(`/vacancies/${VACANCY}`);
  });

  it('keeps the decline open and disables accept while the vacancy is on hold', async () => {
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_PENDING',
        actions: [action('TL_DECLINE', false, 'REJECTED')],
        blocked: [{ action: 'TL_ACCEPT', reason: 'VACANCY_ON_HOLD' }],
      }),
      true,
    );
    expect(
      screen.getAllByRole('button', { name: copy.actions.decline }).length,
    ).toBeGreaterThan(0);
    await screen.findAllByRole('button', { name: copy.actions.accept });
    expect(
      screen
        .getAllByRole('button', { name: copy.actions.accept })[0]
        ?.getAttribute('aria-disabled'),
    ).toBe('true');
  });
});

describe('screening summary [PIPE-08, D178]', () => {
  const screening = { summary: 'Підсумок співбесіди', notes: 'Нотатки' };

  it.each([
    ['the Team Lead', 'SUBMITTED_TO_TL', true],
    ['a recruiter', 'SUBMITTED_TO_TL', false],
    ['a reader past the pipeline', 'TL_INTERVIEW', false],
  ] as const)('shows summary and notes to %s', async (_, stage, teamLead) => {
    mount(application({ stage, subState: null, screening }), teamLead);
    expect(await screen.findByText(screening.summary)).toBeTruthy();
    expect(screen.getByText(screening.notes)).toBeTruthy();
    expect(screen.getByText(copy.submit.summary)).toBeTruthy();
  });

  it.each([
    ['omits it', {}],
    ['sends null', { screening: null }],
    ['sends empty texts', { screening: { summary: '', notes: '' } }],
  ])('shows nothing when the server %s', async (_, extra) => {
    mount(application({ stage: 'SUBMITTED_TO_TL', ...extra }));
    await vi.dynamicImportSettled();
    expect(document.querySelector('[data-card-screening]')).toBeNull();
  });
});

describe('grants of another vertical', () => {
  it('give neither the Team Lead wording nor the vacancy link', async () => {
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_PENDING',
        blocked: [{ action: 'SUBMIT_TO_TL', reason: 'NO_TEAM_LEAD' }],
      }),
      false,
      false,
      [
        grant('application.tl_decision', 'SUBMITTED_TO_ME', OTHER_VERTICAL),
        grant('vacancy.team_lead.set', 'VERTICAL', OTHER_VERTICAL),
      ],
    );
    await screen.findAllByRole('button', { name: copy.actions.submit });
    expect(screen.getByRole('status').textContent).toBe(copy.status.pending);
    expect(
      screen.queryByRole('link', { name: copy.blocked.toVacancy }),
    ).toBeNull();
  });
});

describe('accessibility and load failure', () => {
  it('names the sticky bar', () => {
    mount(application({ actions: [action('START_SCREENING')] }));
    expect(
      screen.getByRole('group', { name: copy.actions.moreTitle }),
    ).toBeTruthy();
  });

  it('offers a retry when the menu cannot load', async () => {
    const quiet = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    menuFailure.once = true;
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_PENDING',
        actions: [action('MOVE_BACK', false, 'IN_WORK')],
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.error.loadFailed,
    );
    menuFailure.once = false;
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    expect(
      await screen.findAllByRole('button', { name: copy.actions.more }),
    ).not.toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
    quiet.mockRestore();
  });
});

describe('overdue decision [PIPE-07, UX 1.3]', () => {
  const pending = { stage: 'SUBMITTED_TO_TL', subState: 'TL_PENDING' };

  it.each([
    ['the Team Lead, overdue', true, true, true],
    ['the Team Lead, in time', false, true, false],
    ['another viewer', true, false, false],
  ])('shows the chip to %s: %s', (_, overdue, teamLead, shown) => {
    mount(application({ ...pending, overdue }), teamLead);
    expect(screen.queryByText(copy.status.overdue) !== null).toBe(shown);
  });
});

describe('expired rejection undo [PIPE-05, D188]', () => {
  const rejected = {
    stage: 'REJECTED',
    closedAt: '2026-11-11T09:00:00.000Z',
    screening: { notes: 'Нотатки', summary: 'Короткий підсумок' },
  };
  const reason =
    'Скасувати відмову можна протягом 7 днів. Цей строк минув 18.11.2026.';

  it('shows the disabled button with the closing day inside the panel', async () => {
    mount(
      application({
        ...rejected,
        blocked: [{ action: 'UNDO_REJECT', reason: 'UNDO_WINDOW_EXPIRED' }],
      }),
    );
    const undo = await screen.findByRole('button', { name: copy.undo.action });
    expect(undo.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.click(undo);
    expect(onPipeline).not.toHaveBeenCalled();
    const summary = await screen.findByText('Короткий підсумок');
    expect(summary.closest('[data-card-panel]')?.contains(undo)).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the summary inside a panel without an undo control', async () => {
    mount(application(rejected));
    const summary = await screen.findByText('Короткий підсумок');
    expect(summary.closest('[data-card-panel]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: copy.undo.action })).toBeNull();
  });

  it('draws no empty panel', () => {
    const { container } = mount(
      application({ stage: 'REJECTED', closedAt: rejected.closedAt }),
    );
    expect(container.querySelector('[data-card-panel]')).toBeNull();
  });
});

describe('Team Lead interview [PIPE-08]', () => {
  const action = {
    action: 'SCHEDULE_TL_INTERVIEW',
    to: 'TL_INTERVIEW',
    onBehalf: false,
    undoWindow: null,
  };

  it('offers scheduling as the primary action, also in the phone bar', () => {
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_ACCEPTED',
        actions: [action],
        canReject: true,
        canWithdraw: true,
        canReactivate: false,
      }),
    );
    const buttons = screen.getAllByRole('button', {
      name: copy.actions.schedule,
    });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]!);
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'schedule',
      onBehalf: false,
    });
  });

  it('shows the planned Kyiv time at the interview stage', () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        interviewAt: '2027-01-12T13:00:00.000Z',
        canReject: true,
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(
      'Співбесіду призначено на 12.01, 15:00',
    );
  });

  it('keeps the button visible and blocked while the vacancy is on hold', async () => {
    mount(
      application({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_ACCEPTED',
        blocked: [
          { action: 'SCHEDULE_TL_INTERVIEW', reason: 'VACANCY_ON_HOLD' },
        ],
      }),
    );
    const button = await screen.findByRole('button', {
      name: copy.actions.schedule,
    });
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('empty action row [UI-01]', () => {
  it('is not rendered when the viewer has nothing to do', () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        interviewAt: '2027-01-12T13:00:00.000Z',
      }),
      true,
    );
    const panel = screen.getByRole('status').closest('[data-pipeline-status]');
    expect(panel?.children).toHaveLength(1);
  });
});

describe('interview actions [PIPE-08, RESCH-01]', () => {
  const offered = (...codes: string[]) =>
    codes.map((action) => ({
      action,
      to: 'TL_INTERVIEW',
      onBehalf: false,
      undoWindow: null,
    }));

  it('says that no time is planned instead of the Team Lead accept', () => {
    mount(application({ stage: 'TL_INTERVIEW', subState: null }));
    expect(screen.getByRole('status').textContent).toBe(
      copy.status.interviewNoTime,
    );
  });

  it('offers the result on the card and in the phone bar', () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        actions: offered('TL_INTERVIEW_PASS', 'TL_INTERVIEW_REJECT'),
      }),
      true,
    );
    expect(
      screen.getAllByRole('button', { name: copy.interview.pass }),
    ).toHaveLength(2);
    fireEvent.click(
      screen.getAllByRole('button', { name: copy.interview.notPass })[0]!,
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'notPass',
      onBehalf: false,
    });
  });

  it('offers the request for another time to the Team Lead', () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        actions: offered('REQUEST_RESCHEDULE'),
      }),
      true,
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: copy.interview.requestTime })[0]!,
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'requestTime',
      onBehalf: false,
    });
  });
});

describe('focus across the stage change [UX 7]', () => {
  it('keeps the focused panel when the interview is scheduled', async () => {
    const client = new QueryClient();
    const tree = (value: ReturnType<typeof application>) =>
      createElement(QueryClientProvider, {
        client,
        children: createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages: candidatesClientMessages(messages),
          children: createElement(CandidatePipelinePanel, {
            candidateId: 'abcdefab-abcd-4abc-8abc-abcdefabcdef',
            application: value,
            grants: [],
            messageOpen: false,
            onMessageToggle: () => undefined,
            onReactivate: () => undefined,
            routing: {
              capture: () => ({ isCurrent: () => true }),
              onPick: () => undefined,
              onRouted: () => undefined,
            },
            onPipeline,
            onClose,
          }),
        }),
      });
    const view = render(
      tree(
        application({
          stage: 'SUBMITTED_TO_TL',
          reachedStage: 'SUBMITTED_TO_TL',
          subState: 'TL_ACCEPTED',
        }),
      ),
    );
    const panel = screen.getByRole('group');
    panel.focus();
    view.rerender(
      tree(
        application({
          stage: 'TL_INTERVIEW',
          reachedStage: 'TL_INTERVIEW',
          interviewAt: '2026-11-18T09:00:00.000Z',
        }),
      ),
    );
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(document.activeElement).toBe(panel);
  });
});

describe('cancellation text by stage [PIPE-05, UX 1.5]', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['NEW', 'IN_WORK', 'SUBMITTED_TO_TL', 'REJECTED', 'WITHDRAWN'])(
    'shows the ready text at %s',
    async (stage) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ text: 'Співбесіду скасовано.' })),
      );
      mount(
        application({
          stage,
          reachedStage: stage,
          canManageInterview: true,
        }),
      );
      expect(
        await screen.findByRole('heading', { name: copy.cancellation.title }),
      ).toBeTruthy();
    },
  );
});

describe('ready message for screening [D211]', () => {
  const LINK = 'https://meet.google.com/abc-defg-hij';
  const inWork = (overrides: Record<string, unknown> = {}) =>
    application({
      stage: 'IN_WORK',
      canManageInterview: true,
      screeningAt: '2099-01-12T13:00:00.000Z',
      screeningMeetUrl: LINK,
      ...overrides,
    });
  const toggle = () =>
    screen.findByRole('button', { name: copy.message.title });

  it('asks to toggle from the button beside the screening time', async () => {
    mount(inWork());
    const button = await toggle();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(LINK, { exact: false })).toBeNull();
    fireEvent.click(button);
    expect(onMessageToggle).toHaveBeenCalledOnce();
  });

  it('shows the text and the Telegram link when open', async () => {
    messageOpen = true;
    mount(inWork());
    expect((await toggle()).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(LINK, { exact: false }).textContent).toContain(
      'скринінг-дзвінок 12.01.2099 о 15:00',
    );
    const message = screen
      .getByText(LINK, { exact: false })
      .closest('section')!;
    expect(
      within(message)
        .getByRole('link', { name: copy.message.openTelegram })
        .getAttribute('href'),
    ).toBe('https://t.me/olena_k');
  });

  it('stays closed when the screening was started elsewhere', async () => {
    const view = mount(application({ stage: 'NEW' }));
    view.rerender(tree(inWork()));
    expect((await toggle()).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(LINK, { exact: false })).toBeNull();
  });

  it('goes away when the start time passes while the card is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-24T09:00:00Z'));
    messageOpen = true;
    mount(inWork({ screeningAt: '2027-01-25T09:00:00.000Z' }));
    await toggle();
    await act(() => vi.advanceTimersByTimeAsync(25 * 24 * 3_600_000));
    expect(screen.getByText(LINK, { exact: false })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(7 * 24 * 3_600_000));
    expect(screen.queryByText(LINK, { exact: false })).toBeNull();
    expect(
      screen.queryByRole('button', { name: copy.message.title }),
    ).toBeNull();
  });

  it.each([
    ['another reader', { canManageInterview: false }],
    ['a cancelled vacancy', { vacancyWarning: 'CANCELLED' }],
    ['a past time', { screeningAt: '2020-01-01T10:00:00.000Z' }],
    ['no link', { screeningMeetUrl: undefined }],
  ])('has no button for %s', async (_name, overrides) => {
    mount(inWork(overrides));
    await act(
      () => import('@/components/candidates/candidate-screening-message'),
    );
    expect(
      screen.queryByRole('button', { name: copy.message.title }),
    ).toBeNull();
  });
});

describe('interview panel after review [PIPE-08, D202]', () => {
  const offered = (...codes: string[]) =>
    codes.map((action) => ({
      action,
      to: 'TL_INTERVIEW',
      onBehalf: false,
      undoWindow: null,
    }));
  const facts = (overrides: Record<string, unknown>) => ({
    status: 'SCHEDULED',
    scheduledAt: '2027-01-12T13:00:00.000Z',
    durationMinutes: 45,
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    result: null,
    completedAt: null,
    recordedOnBehalf: false,
    reschedule: null,
    ...overrides,
  });

  it('keeps reject and withdraw in the menu once a result is awaited', async () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        canReject: true,
        canWithdraw: true,
        canReactivate: false,
        actions: offered('TL_INTERVIEW_PASS', 'TL_INTERVIEW_REJECT'),
      }),
    );
    expect(
      screen.queryByRole('button', { name: messages.candidates.close.reject }),
    ).toBeNull();
    const [trigger] = await screen.findAllByRole('button', {
      name: copy.actions.more,
    });
    await userEvent.click(trigger!);
    await userEvent.click(
      await screen.findByText(messages.candidates.close.reject),
    );
    expect(onClose).toHaveBeenCalledWith('reject');
  });

  it('offers one rejection after the second no-show', async () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        canReject: true,
        candidateNoShows: 2,
        interview: facts({ status: 'NO_SHOW_CANDIDATE' }),
      }),
    );
    await screen.findByText(copy.interview.secondNoShow);
    expect(
      screen.getAllByRole('button', { name: messages.candidates.close.reject }),
    ).toHaveLength(1);
  });

  it('draws no box for a closed application after a no-show', () => {
    mount(
      application({
        stage: 'WITHDRAWN',
        reachedStage: 'TL_INTERVIEW',
        interview: facts({ status: 'NO_SHOW_CANDIDATE' }),
      }),
    );
    expect(document.querySelector('[data-card-panel]')).toBeNull();
  });

  it('hides the whole action row on a phone when the bar holds it all', () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        interview: facts({}),
        actions: offered('TL_INTERVIEW_PASS', 'TL_INTERVIEW_REJECT'),
      }),
      true,
    );
    const [first] = screen.getAllByRole('button', {
      name: copy.interview.pass,
    });
    expect(first!.parentElement!.parentElement!.className).toContain(
      'max-md:hidden',
    );
  });

  it('reopens the ready message from the interview block', async () => {
    mount(
      application({
        stage: 'TL_INTERVIEW',
        canManageInterview: true,
        interview: facts({}),
      }),
    );
    expect(
      await screen.findByRole('button', { name: copy.message.title }),
    ).toBeTruthy();
  });
});

describe('hand-over chain [ROUTE-03, D188]', () => {
  const chain = { fromName: 'Василь Мороз', toName: 'Тарас Лисенко' };
  const line = messages.applications.pipeline.chain
    .replace('{from}', chain.fromName)
    .replace('{to}', chain.toName);

  it.each([
    ['an active application', { stage: 'SUBMITTED_TO_TL', chain }],
    [
      'a polygraph application',
      { stage: 'POLYGRAPH', reachedStage: 'POLYGRAPH', chain },
    ],
    ['a closed application', { stage: 'WITHDRAWN', chain }],
  ])('shows the chain line on %s', async (_name, overrides) => {
    mount(application(overrides));
    expect(await screen.findByText(line)).toBeTruthy();
  });

  it('tells the reader of the old application that it was passed on', () => {
    mount(application({ stage: 'REJECTED', passedOn: true }));
    expect(screen.getByRole('status').textContent).toBe(copy.status.passedOn);
    expect(names()).toEqual([]);
  });

  it('renders nothing extra without a chain or a hand-over', () => {
    const { container } = mount(application({ stage: 'REJECTED' }));
    expect(container.querySelector('[data-card-panel]')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('return to work entry [ROUTE-11]', () => {
  const label = messages.applications.reactivate.title;
  const entry = () => screen.queryByRole('button', { name: label });

  it.each(['REJECTED', 'WITHDRAWN', 'PROBATION_FAILED'])(
    'offers the action on a %s application only with the server flag',
    (stage) => {
      const view = mount(application({ stage, canReactivate: true }));
      expect(entry()?.getAttribute('data-card-action')).toBe('reactivate');
      view.unmount();
      mount(application({ stage, canReactivate: false }));
      expect(entry()).toBeNull();
    },
  );

  it('opens it from the closed branch, where the box holds the button alone', async () => {
    const { container } = mount(
      application({ stage: 'WITHDRAWN', canReactivate: true }),
    );
    await userEvent.click(entry()!);
    expect(onReactivate).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-card-panel] button')).toBe(entry());
  });

  it('offers move back from the offer only when the server does', async () => {
    mount(
      application({
        stage: 'OFFER',
        canReject: true,
        actions: [action('MOVE_BACK', false, 'POLYGRAPH')],
      }),
    );
    const [trigger] = await screen.findAllByRole('button', {
      name: copy.actions.more,
    });
    await userEvent.click(trigger!);
    await userEvent.click(
      await screen.findByText(
        copy.menu.moveBackTo.replace(
          '{stage}',
          messages.candidates.stages.POLYGRAPH,
        ),
      ),
    );
    expect(onPipeline).toHaveBeenCalledWith({
      kind: 'moveBack',
      onBehalf: false,
    });
    cleanup();
    mount(application({ stage: 'OFFER', canReject: true }));
    expect(
      screen.queryByRole('button', { name: copy.actions.more }),
    ).toBeNull();
  });

  it('names the stage of the refused move back from the offer', async () => {
    mount(
      application({
        stage: 'OFFER',
        blocked: [{ action: 'MOVE_BACK', reason: 'VACANCY_CLOSED' }],
      }),
    );
    expect(
      (
        await screen.findByRole('button', {
          name: copy.menu.moveBackTo.replace(
            '{stage}',
            messages.candidates.stages.POLYGRAPH,
          ),
        })
      ).getAttribute('aria-disabled'),
    ).toBe('true');
  });
});

describe('force move entry [PIPE-02]', () => {
  it.each(['NEW', 'IN_WORK', 'TL_INTERVIEW', 'POLYGRAPH'])(
    'sits last in every %s menu when the server sends targets',
    async (stage) => {
      const value = application({ stage, forceTargets: ['OFFER'] });
      for (const index of [0, 1]) {
        mount(value);
        const triggers = await screen.findAllByRole('button', {
          name: copy.actions.more,
        });
        await userEvent.click(triggers[index]!);
        const [menu, item] = index
          ? (['dialog', 'button'] as const)
          : (['menu', 'menuitem'] as const);
        const items = within(await screen.findByRole(menu)).getAllByRole(item);
        const forced = items.filter(
          (entry) => entry.textContent === copy.menu.forceMove,
        );
        expect(forced).toHaveLength(1);
        if (!index) expect(items.at(-1)).toBe(forced[0]);
        await userEvent.click(forced[0]!);
        expect(onPipeline).toHaveBeenLastCalledWith({
          kind: 'forceMove',
          onBehalf: false,
        });
        cleanup();
      }
      expect(onPipeline).toHaveBeenCalledTimes(2);
    },
  );

  it('is absent without targets', () => {
    mount(application({ stage: 'NEW' }));
    expect(
      screen.queryByRole('button', { name: copy.actions.more }),
    ).toBeNull();
  });
});
