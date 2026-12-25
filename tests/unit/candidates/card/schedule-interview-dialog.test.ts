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
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateCardSchema,
  type CandidateCard,
} from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const MEET = 'https://meet.google.com/abc-defg-hij';
const NAME = 'Ігор Тестовий';
const TEAM_LEAD = 'Василь Мороз';

const toast = vi.hoisted(() => ({
  success: vi.fn<(...args: unknown[]) => void>(),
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

const card = () =>
  candidateCardSchema.parse({
    id: CANDIDATE,
    publicNo: '1',
    version: 1,
    photoFileId: null,
    canEdit: false,
    fullName: NAME,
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
        canManageInterview: false,
        subState: 'TL_ACCEPTED',
        meetLinkStored: false,
        onBehalf: false,
        actions: [
          {
            action: 'SCHEDULE_TL_INTERVIEW',
            to: 'TL_INTERVIEW',
            onBehalf: false,
            undoWindow: null,
          },
        ],
        stage: 'SUBMITTED_TO_TL',
        reachedStage: 'SUBMITTED_TO_TL',
        stageEnteredAt: '2026-11-01T09:00:00.000Z',
        closedAt: null,
        vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
        owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
        teamLeadName: TEAM_LEAD,
      },
    ],
  });

function mount() {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  const value = card();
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
            kind: 'schedule',
            openedVersion: 4,
            candidate: { id: CANDIDATE, fullName: NAME },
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

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String(init?.body)) as unknown,
    }));
const reply = () =>
  Response.json({
    id: APPLICATION,
    candidateId: CANDIDATE,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage: 'TL_INTERVIEW',
    ownerId: ACTOR,
    sourcerId: ACTOR,
    sourceType: 'DIRECT',
    version: 5,
    stageEnteredAt: '2026-12-20T08:00:00.000Z',
    createdAt: '2026-11-20T08:00:00.000Z',
  });
const field = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const confirm = () => screen.getByRole('button', { name: copy.schedule.title });
const blocked = () => confirm().getAttribute('aria-disabled') === 'true';
const open = async () => {
  mount();
  await screen.findByRole('dialog');
};
const fill = () => {
  type(copy.schedule.scheduledAt, '2027-01-12T15:00');
  type(copy.start.meetUrl, `  ${MEET}  `);
};

beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  onDone.mockReset();
  toast.success.mockReset();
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

describe('schedule the Team Lead interview [PIPE-08]', () => {
  it('opens on the next full Kyiv hour with the Team Lead, 45 minutes and the next stage', async () => {
    await open();
    expect(screen.getByText(TEAM_LEAD)).toBeTruthy();
    expect(
      screen.queryByRole('textbox', { name: copy.schedule.teamLead }),
    ).toBe(null);
    expect(field(copy.schedule.scheduledAt).value).toBe('2026-12-20T11:00');
    expect(document.activeElement).toBe(field(copy.schedule.scheduledAt));
    expect(field(copy.schedule.duration).value).toBe('45');
    expect(
      screen.getByText('Кандидатура перейде на етап «Співбесіда».'),
    ).toBeTruthy();
    expect(screen.getByText(copy.start.scheduledHint)).toBeTruthy();
    expect(blocked()).toBe(true);
  });

  it('sends one request with the Kyiv time as an instant and updates the card', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply()));
    await open();
    fill();
    fireEvent.click(confirm());
    fireEvent.click(confirm());
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(posts()).toEqual([
      {
        url: expect.stringContaining(
          `/applications/${APPLICATION}/schedule-tl-interview`,
        ),
        body: {
          expectedVersion: 4,
          scheduledAt: '2027-01-12T13:00:00.000Z',
          durationMinutes: 45,
          meetUrl: MEET,
        },
      },
    ]);
    expect(
      client.getQueryData<CandidateCard>(queryKeys.candidate(CANDIDATE))
        ?.applications[0],
    ).toMatchObject({
      stage: 'TL_INTERVIEW',
      version: 5,
      interviewAt: '2027-01-12T13:00:00.000Z',
      actions: [],
    });
    expect(toast.success).toHaveBeenCalledWith(
      'Співбесіду призначено на 12.01, 15:00',
    );
  });

  it('refuses a past time under the field without a request', async () => {
    await open();
    fill();
    type(copy.schedule.scheduledAt, '2026-12-20T09:00');
    expect(screen.getAllByText(copy.error.timeInPast)).toHaveLength(1);
    expect(blocked()).toBe(true);
    fireEvent.click(confirm());
    expect(posts()).toEqual([]);
  });

  it('checks the time again when the confirm is pressed', async () => {
    await open();
    fill();
    vi.setSystemTime(new Date('2027-02-01T08:00:00Z'));
    fireEvent.click(confirm());
    expect(posts()).toEqual([]);
    await waitFor(() => expect(blocked()).toBe(true));
  });

  it('names a time that the spring clock change skips under the field', async () => {
    await open();
    fill();
    type(copy.schedule.scheduledAt, '2027-03-28T03:30');
    expect(field(copy.schedule.scheduledAt).getAttribute('aria-invalid')).toBe(
      'true',
    );
    expect(screen.getByText(copy.error.timeSkipped)).toBeTruthy();
    expect(screen.queryByText(copy.slots.needTime)).toBeNull();
    expect(blocked()).toBe(true);
    expect(confirm().getAttribute('aria-describedby')).toContain('-error');
  });

  it('asks for the time only when the field is empty', async () => {
    await open();
    fill();
    type(copy.schedule.scheduledAt, '');
    expect(screen.getByText(copy.slots.needTime)).toBeTruthy();
  });

  it.each(['4', '481', '', '45.5'])(
    'refuses the duration "%s"',
    async (value) => {
      await open();
      fill();
      type(copy.schedule.duration, value);
      expect(screen.getAllByText(copy.schedule.durationInvalid)).toHaveLength(
        1,
      );
      expect(blocked()).toBe(true);
    },
  );

  it('refuses a link that is not Google Meet', async () => {
    await open();
    fill();
    type(copy.start.meetUrl, 'https://zoom.us/j/1');
    expect(blocked()).toBe(true);
  });

  it.each([
    [409, { code: 'TL_NOT_ACCEPTED' }, copy.error.tlNotAccepted],
    [409, { code: 'VACANCY_ON_HOLD' }, copy.error.onHold],
    [
      400,
      {
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'body.scheduledAt', code: 'time_in_past' }],
      },
      copy.error.timeInPast,
    ],
  ])('keeps the dialog on %s %o', async (status, body, message) => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json(body, { status })),
    );
    await open();
    fill();
    fireEvent.click(confirm());
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
    expect(onDone).not.toHaveBeenCalled();
    expect(field(copy.schedule.scheduledAt).value).toBe('2027-01-12T15:00');
  });

  it('retires to one «Закрити» when the application already changed', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ code: 'STALE_STATE' }, { status: 409 })),
    );
    await open();
    fill();
    fireEvent.click(confirm());
    expect(await screen.findByText(copy.error.stale)).toBeTruthy();
    const close = screen.getByRole('button', {
      name: messages.common.close,
      hidden: false,
    });
    expect(
      screen.queryByRole('button', { name: messages.common.cancel }),
    ).toBeNull();
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });
});
