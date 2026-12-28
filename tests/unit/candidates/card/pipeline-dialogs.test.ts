import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PipelineDialog from '@/components/applications/pipeline-dialog';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import type { PipelineFormKind } from '@/lib/application-pipeline';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateCardApplicationSchema,
  candidateCardSchema,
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
const push = vi.hoisted(() => vi.fn<(href: string) => void>());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => `/candidates/${CANDIDATE}`,
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onDone = vi.fn<() => void>();
let client: QueryClient;

const application = (overrides: Record<string, unknown> = {}) =>
  candidateCardApplicationSchema.parse({
    id: APPLICATION,
    version: 4,
    canReject: true,
    canWithdraw: true,
    canReactivate: false,
    canManageInterview: false,
    subState: null,
    meetLinkStored: false,
    onBehalf: false,
    actions: [],
    stage: 'IN_WORK',
    reachedStage: 'IN_WORK',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    teamLeadName: TEAM_LEAD,
    ...overrides,
  });

const card = (applications: unknown[]) =>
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
    contacts: { email: null, phone: null, telegram: null },
    status: 'ACTIVE',
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: VACANCY,
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications,
  });

const ACTION_OF: Record<PipelineFormKind, string> = {
  start: 'START_SCREENING',
  submit: 'SUBMIT_TO_TL',
  accept: 'TL_ACCEPT',
  decline: 'TL_DECLINE',
  moveBack: 'MOVE_BACK',
  undo: 'UNDO_REJECT',
  forceMove: 'FORCE_MOVE',
};

let onRetired: (() => void) | undefined;

function mount(
  kind: PipelineFormKind,
  {
    onBehalf = false,
    stored = false,
    isCurrent = () => true,
    overrides = {},
  }: {
    onBehalf?: boolean;
    stored?: boolean;
    isCurrent?: () => boolean;
    overrides?: Record<string, unknown>;
  } = {},
) {
  const value = application({ meetLinkStored: stored, ...overrides });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  client.setQueryData(
    queryKeys.candidate(CANDIDATE),
    card([
      {
        ...value,
        actions: [
          {
            action: ACTION_OF[kind],
            to: 'IN_WORK',
            onBehalf,
            undoWindow: null,
          },
        ],
      },
    ]),
  );
  client.setQueryData(queryKeys.candidatesAll(), { items: [] });
  client.setQueryData(queryKeys.dashboardKpi(), {});
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(PipelineDialog, {
          kind,
          onBehalf,
          openedVersion: value.version,
          candidate: { id: CANDIDATE, fullName: NAME },
          application: value,
          capture: () => ({ isCurrent }),
          onClose,
          onDone,
          ...(onRetired ? { onRetired } : {}),
          onCloseAutoFocus: () => undefined,
        }),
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
      key: new Headers(init?.headers).get('Idempotency-Key'),
    }));
const REASONS = {
  items: [
    {
      code: 'TL_DECLINED_PROFILE',
      label: 'Профіль не підійшов тімліду',
      requiresComment: false,
    },
    {
      code: 'SALARY_MISMATCH',
      label: 'Невідповідність зарплатних очікувань',
      requiresComment: false,
    },
    { code: 'OTHER', label: 'Інше', requiresComment: true },
  ],
};
const applicationReply = () =>
  Response.json({
    id: APPLICATION,
    candidateId: CANDIDATE,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage: 'IN_WORK',
    ownerId: ACTOR,
    sourcerId: ACTOR,
    sourceType: 'DIRECT',
    version: 5,
    stageEnteredAt: '2026-11-20T08:00:00.000Z',
    createdAt: '2026-11-20T08:00:00.000Z',
  });
const serve = (post: () => Response | Promise<Response>) =>
  fetchMock.mockImplementation((_url, init) =>
    Promise.resolve(init?.method === 'POST' ? post() : Response.json(REASONS)),
  );
const refusal = (status: number, code: string) => () =>
  Response.json({ code }, { status });
const button = (name: string) => screen.getByRole('button', { name });
const confirmBlocked = (name: string) =>
  button(name).getAttribute('aria-disabled') === 'true';
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(new RegExp(label)), {
    target: { value },
  });

beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  onDone.mockReset();
  push.mockReset();
  toast.success.mockReset();
  onRetired = undefined;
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

describe('start screening [PIPE-02]', () => {
  it('defaults to the next full Kyiv hour and sends the UTC instant once', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-11-16T08:20:00Z'),
    });
    serve(applicationReply);
    mount('start');
    const field = screen.getByLabelText(new RegExp(copy.start.scheduledAt));
    expect((field as HTMLInputElement).value).toBe('2026-11-16T11:00');
    type(copy.start.meetUrl, `  ${MEET}  `);
    fireEvent.click(button(copy.start.confirm));
    fireEvent.click(button(copy.start.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(posts()).toEqual([
      {
        url: `/api/v1/applications/${APPLICATION}/start-screening`,
        body: {
          expectedVersion: 4,
          scheduledAt: '2026-11-16T09:00:00.000Z',
          meetUrl: MEET,
        },
        key: expect.any(String) as string,
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(copy.start.done);
    expect(
      client.getQueryState(queryKeys.candidate(CANDIDATE))?.isInvalidated,
    ).toBe(true);
  });

  it('hints that the entered time is in the past', () => {
    mount('start');
    expect(screen.queryByText(copy.start.pastHint)).toBeNull();
    type(copy.start.scheduledAt, '2020-01-02T10:00');
    expect(screen.getByText(copy.start.pastHint)).toBeTruthy();
  });

  it('accepts a time in the past and omits an empty link', async () => {
    serve(applicationReply);
    mount('start');
    type(copy.start.scheduledAt, '2026-01-05T10:00');
    fireEvent.click(button(copy.start.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]?.body).toEqual({
      expectedVersion: 4,
      scheduledAt: '2026-01-05T08:00:00.000Z',
    });
  });

  it.each([
    ['an empty time', copy.start.scheduledAt, '', copy.start.needTime],
    [
      'a bad link',
      copy.start.meetUrl,
      'https://example.com/x',
      messages.applications.pipeline.meet.invalid,
    ],
  ])('blocks %s without a request', (_name, label, value, reason) => {
    mount('start');
    type(label, value);
    expect(confirmBlocked(copy.start.confirm)).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.click(button(copy.start.confirm));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('submit to the Team Lead [PIPE-04]', () => {
  const fill = () => {
    type(copy.submit.notes, '  Нотатки зі скринінгу ');
    type(copy.submit.summary, 'Підсумок');
  };

  it.each([
    ['link missing', false, '', '', '', copy.submit.meetRequired],
    ['notes missing', true, '', '', 'Підсумок', copy.submit.needNotes],
    ['summary missing', true, '', 'Нотатки', '', copy.submit.needSummary],
    [
      'summary too long',
      true,
      '',
      'Нотатки',
      'а'.repeat(501),
      copy.submit.tooLong.replace('{max}', '500'),
    ],
    [
      'notes too long',
      true,
      '',
      'а'.repeat(2001),
      'Підсумок',
      copy.submit.tooLong.replace('{max}', '2000'),
    ],
  ])('blocks when %s', (_name, stored, meet, notes, summary, reason) => {
    mount('submit', { stored });
    if (meet) type(copy.submit.meetUrl, meet);
    if (notes) type(copy.submit.notes, notes);
    if (summary) type(copy.submit.summary, summary);
    expect(confirmBlocked(copy.submit.confirm)).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.click(button(copy.submit.confirm));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not ask for a link that is stored and sends none', async () => {
    serve(applicationReply);
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]?.body).toEqual({
      expectedVersion: 4,
      screeningNotes: 'Нотатки зі скринінгу',
      tlSummary: 'Підсумок',
    });
    expect(toast.success).toHaveBeenCalledWith(copy.submit.done, {
      description: copy.submit.doneDescription.replace('{name}', NAME),
    });
  });

  it('shows the missing link under the field when the server asks for it', async () => {
    serve(refusal(409, 'MEET_LINK_REQUIRED'));
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    await waitFor(() =>
      expect(
        screen
          .getByLabelText(new RegExp(copy.submit.meetUrl))
          .getAttribute('aria-invalid'),
      ).toBe('true'),
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('reuses the key on a lost connection and takes a new one for a changed body', async () => {
    let attempts = 0;
    serve(() => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return refusal(500, 'INTERNAL')();
    });
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    expect(await screen.findByText(copy.error.network)).toBeTruthy();
    fireEvent.click(button(copy.submit.confirm));
    await screen.findByText(copy.error.failed);
    type(copy.submit.summary, 'Інший підсумок');
    fireEvent.click(button(copy.submit.confirm));
    await waitFor(() => expect(posts()).toHaveLength(3));
    const keys = posts().map((item) => item.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('keeps the key of a lost response through a rate limit on the retry', async () => {
    let attempts = 0;
    serve(() => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return refusal(429, 'RATE_LIMITED')();
    });
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    await screen.findByText(copy.error.network);
    fireEvent.click(button(copy.submit.confirm));
    await screen.findByText(copy.error.rateLimited);
    fireEvent.click(button(copy.submit.confirm));
    await waitFor(() => expect(posts()).toHaveLength(3));
    expect(new Set(posts().map((item) => item.key)).size).toBe(1);
  });

  it.each([
    [429, 'RATE_LIMITED', copy.error.rateLimited],
    [409, 'VACANCY_ON_HOLD', copy.error.onHold],
    [409, 'VACANCY_NOT_OPEN', copy.error.notOpen],
    [409, 'VACANCY_HAS_NO_TEAM_LEAD', copy.error.noTeamLead],
    [400, 'VALIDATION_FAILED', copy.error.invalid],
  ])('keeps the dialog open on %s %s', async (status, code, text) => {
    serve(refusal(status, code));
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(onClose).not.toHaveBeenCalled();
    expect(confirmBlocked(copy.submit.confirm)).toBe(false);
  });

  it.each([
    [409, 'STALE_STATE', copy.error.stale],
    [403, 'FORBIDDEN', copy.error.forbidden],
    [404, 'NOT_FOUND', copy.error.gone],
  ])(
    'retires the dialog on %s %s and refreshes the card',
    async (status, code, text) => {
      serve(refusal(status, code));
      mount('submit', { stored: true });
      fill();
      fireEvent.click(button(copy.submit.confirm));
      expect((await screen.findByRole('alert')).textContent).toContain(text);
      expect(screen.queryByLabelText(new RegExp(copy.submit.notes))).toBeNull();
      expect(
        client.getQueryState(queryKeys.candidate(CANDIDATE))?.isInvalidated,
      ).toBe(true);
    },
  );

  it('offers the way to verify when the session needs a code', async () => {
    serve(refusal(401, 'MFA_REQUIRED'));
    mount('submit', { stored: true });
    fill();
    fireEvent.click(button(copy.submit.confirm));
    await screen.findByText(copy.error.mfaRequired);
    const link = screen.getByRole('link', { name: copy.error.mfaVerify });
    expect(link.getAttribute('href')).toBe(
      `/mfa/verify?next=${encodeURIComponent(`/candidates/${CANDIDATE}`)}`,
    );
  });

  it('retires when the opened card changes under it', async () => {
    mount('submit', { stored: true });
    client.setQueryData(
      queryKeys.candidate(CANDIDATE),
      card([{ ...application(), version: 9, actions: [] }]),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.error.stale,
    );
  });
});

describe('Team Lead decision [PIPE-07, PIPE-08]', () => {
  it('puts the focus on the confirm button of accept', async () => {
    mount('accept');
    await waitFor(() =>
      expect(document.activeElement).toBe(button(copy.accept.confirm)),
    );
  });

  it('accepts with the opened version and no banner for the Team Lead', async () => {
    serve(applicationReply);
    mount('accept');
    expect(screen.queryByTestId('on-behalf-banner')).toBeNull();
    fireEvent.click(button(copy.accept.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()).toEqual([
      {
        url: `/api/v1/applications/${APPLICATION}/tl-accept`,
        body: { expectedVersion: 4 },
        key: expect.any(String) as string,
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(copy.accept.done);
  });

  it('shows the on-behalf banner and its own copy', async () => {
    serve(applicationReply);
    mount('accept', { onBehalf: true });
    expect(screen.getByTestId('on-behalf-banner').textContent).toBe(
      copy.onBehalf.bannerNamed.replace('{name}', TEAM_LEAD),
    );
    fireEvent.click(button(copy.onBehalf.accept.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(copy.onBehalf.accept.done);
  });

  it('declines with the default reason and no comment', async () => {
    serve(applicationReply);
    mount('decline');
    await waitFor(() =>
      expect(confirmBlocked(copy.decline.confirm)).toBe(false),
    );
    fireEvent.click(button(copy.decline.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]).toMatchObject({
      url: `/api/v1/applications/${APPLICATION}/tl-decline`,
      body: { expectedVersion: 4, reasonCode: 'TL_DECLINED_PROFILE' },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/v1/rejection-reasons?audience=TEAM_LEAD',
    );
  });

  it.each([false, true])(
    'tells that the decline can be undone for 5 seconds, on behalf %s',
    async (onBehalf) => {
      serve(applicationReply);
      mount('decline', { onBehalf });
      const dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toContain(copy.decline.consequence);
      expect(dialog.textContent).toContain(copy.decline.consequenceUndo);
    },
  );

  it('still offers the undo when the dialog was retired before the answer came', async () => {
    let current = true;
    serve(() => {
      current = false;
      return applicationReply();
    });
    mount('decline', { isCurrent: () => current });
    await waitFor(() =>
      expect(confirmBlocked(copy.decline.confirm)).toBe(false),
    );
    fireEvent.click(button(copy.decline.confirm));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        copy.decline.done,
        expect.objectContaining({ id: `undo:${APPLICATION}` }),
      ),
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('needs a comment for the reason «Інше»', async () => {
    serve(applicationReply);
    mount('decline');
    const field = await screen.findByRole('combobox');
    await waitFor(() =>
      expect((field as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Інше' }));
    expect(confirmBlocked(copy.decline.confirm)).toBe(true);
    expect(screen.getByText(copy.decline.needComment)).toBeTruthy();
    type(copy.decline.comment, ' Не підходить ');
    expect(confirmBlocked(copy.decline.confirm)).toBe(false);
    fireEvent.click(button(copy.decline.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]?.body).toEqual({
      expectedVersion: 4,
      reasonCode: 'OTHER',
      comment: 'Не підходить',
    });
  });
});

describe('stale conflict', () => {
  it('reports the 409 of its own submit to onRetired', async () => {
    const retired = vi.fn<() => void>();
    onRetired = retired;
    serve(refusal(409, 'STALE_STATE'));
    mount('accept');
    fireEvent.click(button(copy.accept.confirm));
    await screen.findByText(copy.error.stale);
    expect(retired).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, 'FORBIDDEN'],
    [429, 'RATE_LIMITED'],
    [500, 'INTERNAL'],
  ])('keeps onRetired silent on %s %s', async (status, code) => {
    const retired = vi.fn<() => void>();
    onRetired = retired;
    serve(refusal(status, code));
    mount('accept');
    fireEvent.click(button(copy.accept.confirm));
    await screen.findByRole('alert');
    expect(retired).not.toHaveBeenCalled();
  });
});

describe('move back [PIPE-06]', () => {
  it('needs a reason and sends it with the version', async () => {
    serve(applicationReply);
    mount('moveBack');
    expect(confirmBlocked(copy.moveBack.confirm)).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: ' Помилкова передача ' },
    });
    fireEvent.click(button(copy.moveBack.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]).toMatchObject({
      url: `/api/v1/applications/${APPLICATION}/move-back`,
      body: { expectedVersion: 4, comment: 'Помилкова передача' },
    });
    expect(toast.success).toHaveBeenCalledWith(copy.moveBack.done);
  });
});

describe('move back from the interview and the polygraph [PIPE-06, D202]', () => {
  const stages = messages.candidates.stages;
  const item = (stage: string) =>
    copy.menu.moveBackTo.replace('{stage}', stage);
  const stageChanged = (from: string, to: string) =>
    messages.candidates.history.events.stageChanged
      .replace('{from}', from)
      .replace('{to}', to);
  const confirm = async (label: string) => {
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Помилка' },
    });
    fireEvent.click(button(label));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  };

  it('says the interview will be cancelled and stays on the card', async () => {
    serve(applicationReply);
    mount('moveBack', { overrides: { stage: 'TL_INTERVIEW' } });
    const label = item(stages.SUBMITTED_TO_TL);
    expect(screen.getByRole('alertdialog').textContent).toContain(`${label}?`);
    expect(screen.getByText(copy.moveBack.consequenceInterview)).toBeTruthy();
    expect(screen.queryByText(copy.moveBack.consequenceAccess)).toBeNull();
    await confirm(label);
    expect(toast.success).toHaveBeenCalledWith(
      stageChanged(stages.TL_INTERVIEW, stages.SUBMITTED_TO_TL),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ['Head Recruiter', false, 0],
    ['Head HR', true, 1],
  ])(
    'from the polygraph warns %s about access only when it is lost',
    async (_role, losesAccess, pushes) => {
      serve(applicationReply);
      mount('moveBack', {
        overrides: {
          stage: 'POLYGRAPH',
          actions: [
            {
              action: 'MOVE_BACK',
              to: 'TL_INTERVIEW',
              onBehalf: false,
              undoWindow: null,
              losesAccess,
            },
          ],
        },
      });
      expect(screen.getByText(copy.moveBack.consequenceResult)).toBeTruthy();
      expect(
        screen.queryAllByText(copy.moveBack.consequenceAccess),
      ).toHaveLength(pushes);
      await confirm(item(stages.TL_INTERVIEW));
      expect(push.mock.calls).toEqual(pushes ? [['/candidates']] : []);
    },
  );
});

describe('undo a rejection, 7 days [PIPE-05]', () => {
  it('sends an optional trimmed comment with the version', async () => {
    serve(applicationReply);
    mount('undo');
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: ' Помилкова відмова ' },
    });
    fireEvent.click(button(copy.undo.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]).toMatchObject({
      url: `/api/v1/applications/${APPLICATION}/undo-close`,
      body: { expectedVersion: 4, comment: 'Помилкова відмова' },
    });
    expect(toast.success).toHaveBeenCalledWith(copy.undo.done, {
      description: copy.undo.doneDescription.replace(
        '{stage}',
        messages.candidates.stages.IN_WORK,
      ),
    });
  });

  it('sends no comment when empty', async () => {
    serve(applicationReply);
    mount('undo');
    fireEvent.click(button(copy.undo.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]?.body).toEqual({ expectedVersion: 4 });
  });

  it.each([
    ['UNDO_WINDOW_EXPIRED', copy.undoErrors.expired],
    ['PASSED_ON_TO_NEXT_TL', copy.undoErrors.passedOn],
    ['ACTIVE_APPLICATION_IN_GROUP', copy.undoErrors.inGroup],
    ['UNDO_NOT_AVAILABLE', copy.undoErrors.notAvailable],
  ])('retires on %s', async (code, text) => {
    serve(refusal(409, code));
    mount('undo');
    fireEvent.click(button(copy.undo.confirm));
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(
      screen.queryByRole('button', { name: copy.undo.confirm }),
    ).toBeNull();
  });

  it.each([
    ['VACANCY_NOT_OPEN', copy.undoErrors.vacancyClosed],
    ['VACANCY_HAS_NO_TEAM_LEAD', copy.undoErrors.noTeamLead],
  ])('keeps the dialog open on %s with the undo text', async (code, text) => {
    serve(refusal(409, code));
    mount('undo');
    fireEvent.click(button(copy.undo.confirm));
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('start screening across the clock change [PIPE-02]', () => {
  it('names a skipped time under the field and blocks the confirm', () => {
    serve(applicationReply);
    mount('start');
    type(copy.start.scheduledAt, '2027-03-28T03:30');
    expect(screen.getByText(copy.error.timeSkipped)).toBeTruthy();
    expect(screen.queryByText(copy.start.needTime)).toBeNull();
    expect(confirmBlocked(copy.start.confirm)).toBe(true);
  });
});

describe('refused characters in reasons and comments [D113]', () => {
  const cases = [
    ['decline', copy.decline.comment, copy.decline.confirm, 'comment'],
    ['undo', copy.undo.comment, copy.undo.confirm, 'comment'],
    ['submit', copy.submit.notes, copy.submit.confirm, 'screeningNotes'],
    ['submit', copy.submit.summary, copy.submit.confirm, 'tlSummary'],
  ] as const;
  const box = (label: string) =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: new RegExp(label),
    });
  const prepare = async (kind: PipelineFormKind) => {
    mount(kind, { stored: true });
    if (kind === 'submit') {
      type(copy.submit.notes, 'Нотатки');
      type(copy.submit.summary, 'Підсумок');
    }
    if (kind === 'decline')
      await waitFor(() =>
        expect(screen.getByRole('combobox').textContent).toContain(
          'Профіль не підійшов тімліду',
        ),
      );
  };

  it.each(cases)(
    '%s: %s shows the field error and sends nothing',
    async (kind, label, action) => {
      serve(applicationReply);
      await prepare(kind);
      type(label, 'a\u200Bb');
      fireEvent.click(button(action));
      await waitFor(() =>
        expect(box(label).getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(box(label));
      expect((box(label) as HTMLTextAreaElement).value).toBe('a\u200Bb');
      expect(posts()).toEqual([]);
    },
  );

  it.each(cases)(
    '%s: a server refusal of %s lands on the field',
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
      type(label, 'Текст');
      fireEvent.click(button(action));
      await waitFor(() =>
        expect(box(label).getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(box(label));
      expect((box(label) as HTMLTextAreaElement).value).toBe('Текст');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('focuses the first field when the server refuses both texts', async () => {
    serve(() =>
      Response.json(
        {
          code: 'VALIDATION_FAILED',
          errors: [
            { path: 'body.screeningNotes', code: 'custom' },
            { path: 'body.tlSummary', code: 'custom' },
          ],
        },
        { status: 400 },
      ),
    );
    await prepare('submit');
    fireEvent.click(button(copy.submit.confirm));
    await waitFor(() =>
      expect(box(copy.submit.summary).getAttribute('aria-invalid')).toBe(
        'true',
      ),
    );
    expect(document.activeElement).toBe(box(copy.submit.notes));
  });

  it('accepts an edge character that trimming removes before the send', async () => {
    serve(applicationReply);
    await prepare('undo');
    type(copy.undo.comment, 'Текст\uFEFF');
    fireEvent.click(button(copy.undo.confirm));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(posts()[0]?.body).toMatchObject({ comment: 'Текст' });
  });

  it('move back keeps the typed comment and sends nothing', () => {
    mount('moveBack', { overrides: { stage: 'SUBMITTED_TO_TL' } });
    const field = screen.getByRole<HTMLTextAreaElement>('textbox');
    fireEvent.change(field, { target: { value: 'a\u200Bb' } });
    fireEvent.click(
      screen
        .getByRole('alertdialog')
        .querySelectorAll<HTMLButtonElement>('button')[1]!,
    );
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field);
    expect(posts()).toEqual([]);
  });
});
