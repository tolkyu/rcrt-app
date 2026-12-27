import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InterviewDialogHost from '@/components/interviews/interview-dialog-host';
import type { ApplicationActionCode } from '@/lib/application-actions';
import type { InterviewKind } from '@/lib/application-pipeline';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const MEET = 'https://meet.google.com/abc-defg-hij';
const TEAM_LEAD = 'Василь Мороз';
const FEEDBACK = 'Сильний досвід і чіткі відповіді.';

const toast = vi.hoisted(() => ({
  success: vi.fn<(...args: unknown[]) => void>(),
  info: vi.fn<(...args: unknown[]) => void>(),
  error: vi.fn<(...args: unknown[]) => void>(),
}));
vi.mock('@/lib/toast', () => ({ toast }));
vi.mock('next/navigation', () => ({
  usePathname: () => `/candidates/${CANDIDATE}`,
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onDone = vi.fn<() => void>();
const onMessage = vi.fn<(change: string, version: number) => void>();
let client: QueryClient;

const ACTION: Record<InterviewKind, ApplicationActionCode> = {
  schedule: 'SCHEDULE_TL_INTERVIEW',
  pass: 'TL_INTERVIEW_PASS',
  notPass: 'TL_INTERVIEW_REJECT',
  changeScreening: 'CHANGE_SCREENING',
  noShowCandidate: 'MARK_NO_SHOW',
  noShowTl: 'MARK_NO_SHOW',
  requestTime: 'REQUEST_RESCHEDULE',
  counterTime: 'COUNTER_PROPOSE',
  changeTime: 'INTERVIEW_UPDATE',
  confirmTime: 'CONFIRM_RESCHEDULE',
  acceptCounter: 'TL_CONFIRM_COUNTER',
};
type Kind = keyof typeof ACTION;

interface Options {
  onBehalf?: boolean;
  screeningAt?: string;
  interview?: object;
}

const card = (
  kind: Kind,
  { onBehalf = false, screeningAt, interview }: Options,
) =>
  candidateCardSchema.parse({
    id: CANDIDATE,
    publicNo: '1',
    version: 1,
    photoFileId: null,
    canEdit: false,
    fullName: 'Ігор Тестовий',
    currentTitle: null,
    currentCompany: null,
    location: null,
    linkedinUrl: null,
    portfolioUrls: [],
    tags: [],
    sourceChannel: 'REFERRAL',
    expectedSalary: null,
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    lastActivityAt: '2026-12-07T10:00:00.000Z',
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: VACANCY,
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications: [
      {
        id: APPLICATION,
        version: 4,
        canReject: true,
        canWithdraw: true,
        canReactivate: false,
        subState: null,
        canManageInterview: false,
        meetLinkStored: true,
        onBehalf: false,
        actions: [
          {
            action: ACTION[kind],
            to: 'TL_INTERVIEW',
            onBehalf,
            undoWindow: null,
          },
        ],
        stage: kind === 'changeScreening' ? 'IN_WORK' : 'TL_INTERVIEW',
        reachedStage: 'TL_INTERVIEW',
        stageEnteredAt: '2026-11-01T09:00:00.000Z',
        closedAt: null,
        vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
        owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
        teamLeadName: TEAM_LEAD,
        ...(screeningAt ? { screeningAt } : {}),
        ...(interview ? { interview } : {}),
      },
    ],
  });

function mount(kind: Kind, options: Options = {}) {
  const value = card(kind, options);
  client.setQueryData(queryKeys.candidate(CANDIDATE), value);
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(
          Suspense,
          { fallback: null },
          createElement(InterviewDialogHost, {
            kind,
            openedVersion: 4,
            candidate: { id: CANDIDATE, fullName: 'Ігор Тестовий' },
            application: value.applications[0]!,
            capture: () => ({ isCurrent: () => true }),
            onClose,
            onDone,
            onMessage,
            onCloseAutoFocus: () => undefined,
          }),
        ),
      }),
    }),
  );
}

const open = async (kind: Kind, options: Options = {}) => {
  const view = mount(kind, options);
  await screen.findByRole(kind.startsWith('noShow') ? 'alertdialog' : 'dialog');
  return view;
};

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => ({
      path: String(url).split(`/applications/${APPLICATION}/`)[1],
      body: JSON.parse(String(init?.body)) as unknown,
    }));
const stored = () =>
  Response.json({
    id: APPLICATION,
    candidateId: CANDIDATE,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage: 'POLYGRAPH',
    ownerId: ACTOR,
    sourcerId: ACTOR,
    sourceType: 'DIRECT',
    version: 5,
    stageEnteredAt: '2026-12-20T08:00:00.000Z',
    createdAt: '2026-11-20T08:00:00.000Z',
  });
const reasons = () =>
  Response.json({
    items: [
      {
        code: 'TL_INTERVIEW_FAILED',
        label: 'Співбесіду з тімлідом не пройдено',
        requiresComment: false,
      },
      { code: 'OTHER', label: 'Інше', requiresComment: true },
    ],
  });
const serve = (answer: () => Response = stored) =>
  fetchMock.mockImplementation((url) =>
    Promise.resolve(
      String(url).includes('/rejection-reasons') ? reasons() : answer(),
    ),
  );

const field = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });
const blocked = (name: string) =>
  button(name).getAttribute('aria-disabled') === 'true';
const slot = (n: number) => copy.slots.option.replace('{n}', String(n));

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  fetchMock.mockReset();
  onClose.mockReset();
  onDone.mockReset();
  onMessage.mockReset();
  toast.success.mockReset();
  toast.info.mockReset();
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date('2026-12-20T08:00:00Z'),
  });
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('record «Passed» [PIPE-07]', () => {
  it('needs feedback of 10 characters and sends it once', async () => {
    serve();
    await open('pass');
    expect(screen.queryByTestId('on-behalf-banner')).toBeNull();
    type(copy.interview.feedback, 'коротко');
    expect(blocked(copy.interview.pass)).toBe(true);
    type(copy.interview.feedback, FEEDBACK);
    fireEvent.click(button(copy.interview.pass));
    fireEvent.click(button(copy.interview.pass));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()).toEqual([
      {
        path: 'interview-pass',
        body: { expectedVersion: 4, feedback: FEEDBACK },
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(copy.interview.passed);
  });

  it('names the Team Lead when a recruiter records it for them', async () => {
    serve();
    await open('pass', { onBehalf: true });
    expect(screen.getByTestId('on-behalf-banner').textContent).toContain(
      TEAM_LEAD,
    );
  });

  it('keeps the typed feedback after a concurrent change', async () => {
    serve(() => Response.json({ code: 'STALE_STATE' }, { status: 409 }));
    const view = await open('pass');
    type(copy.interview.feedback, FEEDBACK);
    fireEvent.click(button(copy.interview.pass));
    expect(await screen.findByText(copy.error.stale)).toBeTruthy();
    view.unmount();
    await open('pass');
    expect(field(copy.interview.feedback).value).toBe(FEEDBACK);
  });

  it('says why the result is refused on a paused vacancy', async () => {
    serve(() => Response.json({ code: 'VACANCY_ON_HOLD' }, { status: 409 }));
    await open('pass');
    type(copy.interview.feedback, FEEDBACK);
    fireEvent.click(button(copy.interview.pass));
    expect(await screen.findByText(copy.error.onHold)).toBeTruthy();
    expect(field(copy.interview.feedback).value).toBe(FEEDBACK);
  });
});

describe('record «Not passed» [PIPE-07, PIPE-09]', () => {
  it('asks for the reasons of the interview and offers the undo', async () => {
    serve();
    await open('notPass');
    await waitFor(() =>
      expect(screen.getByRole('combobox').textContent).toContain(
        'Співбесіду з тімлідом не пройдено',
      ),
    );
    expect(String(fetchMock.mock.calls[0]![0])).toContain(
      '/rejection-reasons?audience=TL_INTERVIEW',
    );
    type(copy.interview.feedback, FEEDBACK);
    fireEvent.click(button(copy.interview.notPass));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()).toEqual([
      {
        path: 'interview-reject',
        body: {
          expectedVersion: 4,
          reasonCode: 'TL_INTERVIEW_FAILED',
          feedback: FEEDBACK,
        },
      },
    ]);
    expect(
      toast.info.mock.calls[0]?.[0] ?? toast.success.mock.calls[0]?.[0],
    ).toBeDefined();
  });
});

describe('mark a no-show [RESCH-05]', () => {
  it.each([
    ['noShowCandidate', 'CANDIDATE', copy.interview.noShowCandidate],
    ['noShowTl', 'TL', copy.interview.noShowTl],
  ] as const)(
    'confirms %s and sends who did not come',
    async (kind, who, label) => {
      serve();
      await open(kind);
      expect(
        screen.getByRole('alertdialog', { name: `${label}?` }),
      ).toBeTruthy();
      expect(screen.getByText(copy.interview.noShowConsequence)).toBeTruthy();
      fireEvent.click(button(label));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect(posts()).toEqual([
        { path: 'interview-no-show', body: { expectedVersion: 4, who } },
      ]);
    },
  );
});

describe('change the screening call [PIPE-04]', () => {
  const options = { screeningAt: '2026-12-22T09:00:00.000Z' };

  it('sends only the link when the time is unchanged', async () => {
    serve();
    await open('changeScreening', options);
    expect(field(copy.start.scheduledAt).value).toBe('2026-12-22T11:00');
    expect(blocked(copy.interview.changeScreening)).toBe(true);
    type(copy.start.meetUrl, MEET);
    fireEvent.click(button(copy.interview.changeScreening));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()).toEqual([
      {
        path: 'change-screening',
        body: { expectedVersion: 4, meetUrl: MEET },
      },
    ]);
  });

  it('names a time that the clock change skips', async () => {
    serve();
    await open('changeScreening', options);
    type(copy.start.scheduledAt, '2027-03-28T03:30');
    expect(screen.getByText(copy.error.timeSkipped)).toBeTruthy();
    expect(blocked(copy.interview.changeScreening)).toBe(true);
  });
});

describe('propose other times [RESCH-01, RESCH-02]', () => {
  it.each([
    ['requestTime', 'reschedule-request', copy.interview.requestTime],
    ['counterTime', 'reschedule-counter', copy.interview.counterTime],
  ] as const)(
    'sends the slots and comment of %s',
    async (kind, path, label) => {
      serve();
      await open(kind);
      expect(screen.getByText(copy.interview.requestConsequence)).toBeTruthy();
      expect(blocked(label)).toBe(true);
      type(slot(1), '2027-01-14T11:00');
      type(copy.decline.comment, 'Зайнятий у цей час');
      fireEvent.click(button(label));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect(posts()).toEqual([
        {
          path,
          body: {
            expectedVersion: 4,
            slots: [{ startsAt: '2027-01-14T09:00:00.000Z' }],
            comment: 'Зайнятий у цей час',
          },
        },
      ]);
    },
  );

  it('refuses a past time under the field', async () => {
    serve();
    await open('requestTime');
    type(slot(1), '2026-12-19T11:00');
    type(copy.decline.comment, 'Зайнятий');
    expect(screen.getByText(copy.error.timeInPast)).toBeTruthy();
    expect(blocked(copy.interview.requestTime)).toBe(true);
    expect(posts()).toEqual([]);
  });
});

const interviewOf = (patch: object = {}) => ({
  status: 'SCHEDULED',
  scheduledAt: '2027-01-12T13:00:00.000Z',
  durationMinutes: 45,
  meetUrl: MEET,
  result: null,
  completedAt: null,
  recordedOnBehalf: false,
  reschedule: null,
  ...patch,
});
const requested = (patch: object) =>
  interviewOf({ status: 'RESCHEDULE_PENDING', reschedule: patch });
const SLOTS = ['2026-12-19T09:00:00.000Z', '2027-01-14T09:00:00.000Z'];

describe('change time, link and duration [RESCH-04]', () => {
  it('prefills the interview and sends only what changed', async () => {
    serve();
    await open('changeTime', { interview: interviewOf() });
    expect(field(copy.schedule.scheduledAt).value).toBe('2027-01-12T15:00');
    expect(field(copy.schedule.duration).value).toBe('45');
    expect(blocked(copy.interview.changeTime)).toBe(true);
    type(copy.schedule.duration, '60');
    fireEvent.click(button(copy.interview.changeTime));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()).toEqual([
      {
        path: 'interview-update',
        body: { expectedVersion: 4, durationMinutes: 60 },
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(copy.interview.timeChanged);
  });

  it('asks for a new time after a no-show', async () => {
    serve();
    await open('changeTime', {
      interview: interviewOf({ status: 'NO_SHOW_TL' }),
    });
    expect(field(copy.schedule.scheduledAt).value).toBe('');
    expect(blocked(copy.interview.changeTime)).toBe(true);
  });

  it('warns that an open request closes with a new time', async () => {
    serve();
    await open('changeTime', {
      interview: requested({ status: 'PENDING_RECRUITER' }),
    });
    expect(screen.queryByText(copy.interview.closesRequest)).toBeNull();
    type(copy.schedule.scheduledAt, '2027-01-13T15:00');
    expect(screen.getByText(copy.interview.closesRequest)).toBeTruthy();
  });
});

describe('confirm a proposed time [RESCH-02]', () => {
  it.each([
    ['confirmTime', 'reschedule-confirm', 'PENDING_RECRUITER', 'slots'],
    [
      'acceptCounter',
      'reschedule-accept-counter',
      'PENDING_TL',
      'counterSlots',
    ],
  ] as const)(
    'sends the chosen slot of %s and keeps past ones closed',
    async (kind, path, status, key) => {
      serve();
      await open(kind, {
        interview: requested({ status, [key]: SLOTS, comment: 'Пізніше' }),
      });
      expect(screen.getByText('Пізніше')).toBeTruthy();
      const radios = screen.getAllByRole<HTMLButtonElement>('radio');
      expect(radios[0]!.disabled).toBe(true);
      expect(radios[1]!.getAttribute('aria-checked')).toBe('false');
      expect(blocked(copy.interview.confirmTime)).toBe(true);
      fireEvent.click(radios[1]!);
      fireEvent.click(button(copy.interview.confirmTime));
      await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
      expect(posts()).toEqual([
        { path, body: { expectedVersion: 4, slotIndex: 1 } },
      ]);
    },
  );

  it('sends a changed link with the confirmation', async () => {
    serve();
    await open('confirmTime', {
      interview: requested({ status: 'PENDING_RECRUITER', slots: SLOTS }),
    });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    type(copy.start.meetUrl, 'https://meet.google.com/xyz-abcd-efg');
    fireEvent.click(button(copy.interview.confirmTime));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()[0]!.body).toEqual({
      expectedVersion: 4,
      slotIndex: 1,
      meetUrl: 'https://meet.google.com/xyz-abcd-efg',
    });
  });

  it('cannot confirm when every slot passed', async () => {
    serve();
    await open('confirmTime', {
      interview: requested({
        status: 'PENDING_RECRUITER',
        slots: [SLOTS[0]],
      }),
    });
    expect(blocked(copy.interview.confirmTime)).toBe(true);
  });
});

describe('blocked reasons [UI-01]', () => {
  const describedBy = (name: string) =>
    document.getElementById(button(name).getAttribute('aria-describedby') ?? '')
      ?.textContent;

  it('explains the disabled button of a freshly opened schedule dialog', async () => {
    await open('schedule');
    expect(blocked(copy.schedule.title)).toBe(true);
    expect(describedBy(copy.schedule.title)).toBe(copy.meet.invalid);
  });

  it.each([
    ['schedule', copy.schedule.title],
    ['changeScreening', copy.interview.changeScreening],
  ] as const)('shows a wrong link once in %s', async (kind, name) => {
    await open(kind, { screeningAt: '2026-12-22T09:00:00.000Z' });
    type(copy.start.meetUrl, 'https://zoom.us/j/1');
    fireEvent.blur(field(copy.start.meetUrl));
    expect(screen.getAllByText(copy.meet.invalid)).toHaveLength(1);
    expect(blocked(name)).toBe(true);
    expect(describedBy(name)).toBe(copy.meet.invalid);
  });
});

describe('the ready message after a change [D211]', () => {
  it.each([
    ['link', copy.start.meetUrl, 'https://meet.google.com/xyz-abcd-efg'],
    ['moved', copy.schedule.scheduledAt, '2027-01-13T15:00'],
    ['moved', copy.schedule.duration, '60'],
  ] as const)('asks for the %s text', async (change, label, value) => {
    serve();
    await open('changeTime', { interview: interviewOf() });
    type(label, value);
    fireEvent.click(button(copy.interview.changeTime));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith(change, 5));
  });

  it('invites again when the confirmed slot is the current time', async () => {
    serve();
    await open('confirmTime', {
      interview: requested({
        status: 'PENDING_RECRUITER',
        slots: [interviewOf().scheduledAt],
      }),
    });
    fireEvent.click(screen.getByRole('radio'));
    fireEvent.click(button(copy.interview.confirmTime));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('invite', 5));
  });

  it('asks for the new link of the screening call', async () => {
    serve();
    await open('changeScreening', { screeningAt: '2026-12-22T09:00:00.000Z' });
    type(copy.start.meetUrl, MEET);
    fireEvent.click(button(copy.interview.changeScreening));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('link', 5));
  });
});

describe('typed text [RESCH-01]', () => {
  it('does not expire while the dialog is closed', async () => {
    await open('requestTime', { interview: interviewOf() });
    type(copy.decline.comment, 'Маю планерку');
    expect(
      client.getQueryCache().find({
        queryKey: queryKeys.interviewDraft(APPLICATION, 'requestTime'),
      })?.options.gcTime,
    ).toBe(Infinity);
  });
});

describe('refused characters in feedback and comments [D113]', () => {
  const cases = [
    ['pass', copy.interview.feedback, copy.interview.pass, 'feedback'],
    ['notPass', copy.interview.feedback, copy.interview.notPass, 'feedback'],
    [
      'requestTime',
      copy.decline.comment,
      copy.interview.requestTime,
      'comment',
    ],
    [
      'counterTime',
      copy.decline.comment,
      copy.interview.counterTime,
      'comment',
    ],
  ] as const;
  const prepare = async (kind: Kind) => {
    await open(kind);
    if (kind === 'requestTime' || kind === 'counterTime')
      type(slot(1), '2027-01-14T11:00');
    if (kind === 'notPass')
      await waitFor(() =>
        expect(screen.getByRole('combobox').textContent).toContain(
          'Співбесіду з тімлідом не пройдено',
        ),
      );
  };

  it.each(cases)(
    '%s shows the field error and sends nothing',
    async (kind, label, action) => {
      serve();
      await prepare(kind);
      type(label, 'Довгий текст\u200B з прихованим символом');
      fireEvent.click(button(action));
      await waitFor(() =>
        expect(field(label).getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(field(label));
      expect(field(label).value).toBe(
        'Довгий текст\u200B з прихованим символом',
      );
      expect(posts()).toEqual([]);
    },
  );

  it.each(cases)(
    '%s puts a server refusal on the field',
    async (kind, label, action, path) => {
      serve(() =>
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: `body.${path}`, code: 'custom' }],
          },
          { status: 400 },
        ),
      );
      await prepare(kind);
      type(label, FEEDBACK);
      fireEvent.click(button(action));
      await waitFor(() =>
        expect(field(label).getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(field(label));
      expect(field(label).value).toBe(FEEDBACK);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );
});
