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
let client: QueryClient;

const ACTION: Record<
  Exclude<InterviewKind, 'schedule'>,
  ApplicationActionCode
> = {
  pass: 'TL_INTERVIEW_PASS',
  notPass: 'TL_INTERVIEW_REJECT',
  changeScreening: 'CHANGE_SCREENING',
  noShowCandidate: 'MARK_NO_SHOW',
  noShowTl: 'MARK_NO_SHOW',
  requestTime: 'REQUEST_RESCHEDULE',
  counterTime: 'COUNTER_PROPOSE',
};
type Kind = keyof typeof ACTION;

interface Options {
  onBehalf?: boolean;
  screeningAt?: string;
}

const card = (kind: Kind, { onBehalf = false, screeningAt }: Options) =>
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
    applications: [
      {
        id: APPLICATION,
        version: 4,
        canReject: true,
        canWithdraw: true,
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
