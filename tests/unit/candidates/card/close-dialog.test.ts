import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, StrictMode, type ComponentProps } from 'react';
import { ApiError } from '@/lib/api-client';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CloseApplicationDialog from '@/components/candidates/candidate-close-shell';
import type { CloseKind } from '@/lib/candidate-close';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.close;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const success = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock('@/lib/toast', () => ({ toast: { success } }));
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onClosed = vi.fn<() => void>();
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
    stage: 'NEW',
    reachedStage: 'NEW',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    ...overrides,
  });

function AccessShell(
  props: Omit<ComponentProps<typeof CloseApplicationDialog>, 'capture'>,
) {
  const access = useCandidateCardAccess({
    candidateId: ID,
    grants: [],
    readKeys: [queryKeys.candidate(ID)],
    clearLocal: onClose,
    refresh: () => undefined,
  });
  return createElement(CloseApplicationDialog, {
    ...props,
    capture: access.capture,
  });
}

let onRetired: (() => void) | undefined;

function mount(
  kind: CloseKind,
  value = application(),
  prepare?: (client: QueryClient) => void,
  strict = false,
  initialReason?: string,
) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  client.setQueryData(queryKeys.candidate(ID), { fullName: 'Ігор' });
  client.setQueryData(queryKeys.candidatesAll(), { items: [ID] });
  client.setQueryData(queryKeys.dashboardKpi(), {});
  client.setQueryData(queryKeys.tasksMe(), {});
  client.setQueryData(queryKeys.vacancyStageCounts(VACANCY), {});
  client.setQueryData(queryKeys.me(), { user: { id: ACTOR }, grants: [] });
  prepare?.(client);
  const content = createElement(AccessShell, {
    candidate: { id: ID, fullName: application().owner.fullName },
    application: value,
    openedVersion: value.version,
    kind,
    ...(initialReason ? { initialReason } : {}),
    onClose,
    onClosed,
    onCloseAutoFocus: () => undefined,
    ...(onRetired ? { onRetired } : {}),
  });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: strict ? createElement(StrictMode, null, content) : content,
      }),
    }),
  );
}

const confirmName = (kind: CloseKind) =>
  kind === 'reject' ? copy.rejectConfirm : copy.withdrawConfirm;
const confirm = (kind: CloseKind) =>
  screen.getByRole('button', { name: confirmName(kind) });
const comment = () => screen.getByRole('textbox');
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
    { code: 'NOT_FIT', label: 'Не підходить', requiresComment: false },
    { code: 'OTHER', label: 'Інше', requiresComment: true },
  ],
};
const closed = () =>
  Response.json({
    id: APPLICATION,
    candidateId: ID,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage: 'WITHDRAWN',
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
const invalidated = (key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated;

async function pickReason(label: string) {
  const field = await screen.findByRole('combobox');
  await waitFor(() =>
    expect((field as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  onClosed.mockReset();
  success.mockReset();
  onRetired = undefined;
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('close dialogs with a polygraph [PIPE-06]', () => {
  const unfinished = messages.applications.polygraph.cancelConsequence;
  const attempt = (state: string) =>
    application({
      stage: 'POLYGRAPH',
      polygraph: { state, scheduledAt: null },
    });

  it.each(['reject', 'withdraw'] as const)(
    '%s says that the unfinished polygraph will be cancelled',
    (kind) => {
      serve(closed);
      mount(kind, attempt('AWAITING_REVIEW'));
      expect(screen.getByText(unfinished)).toBeTruthy();
    },
  );

  it.each(['reject', 'withdraw'] as const)(
    '%s says nothing about a finished or absent polygraph',
    (kind) => {
      serve(closed);
      mount(kind, attempt('DECIDED'));
      expect(screen.queryByText(unfinished)).toBeNull();
      cleanup();
      client.clear();
      mount(kind);
      expect(screen.queryByText(unfinished)).toBeNull();
    },
  );
});

describe('withdraw dialog [STORY-CAND-03-4]', () => {
  it('sends the application version once on a double press, refreshes and reports success', async () => {
    serve(closed);
    mount('withdraw');
    fireEvent.click(confirm('withdraw'));
    fireEvent.click(confirm('withdraw'));
    await waitFor(() => expect(success).toHaveBeenCalledWith(copy.withdrawn));
    expect(posts()).toEqual([
      {
        url: `/api/v1/applications/${APPLICATION}/withdraw`,
        body: { expectedVersion: 4 },
        key: expect.any(String) as string,
      },
    ]);
    expect(onClosed).toHaveBeenCalledTimes(1);
    for (const key of [
      queryKeys.candidate(ID),
      queryKeys.candidatesAll(),
      queryKeys.dashboardKpi(),
      queryKeys.tasksMe(),
      queryKeys.vacancyStageCounts(VACANCY),
    ])
      expect(invalidated(key)).toBe(true);
  });

  it('reports a stale conflict of its own submit to onRetired, and no other refusal', async () => {
    const retired = vi.fn<() => void>();
    onRetired = retired;
    serve(refusal(429, 'RATE_LIMITED'));
    mount('withdraw');
    fireEvent.click(confirm('withdraw'));
    await screen.findByText(copy.error.rateLimited);
    expect(retired).not.toHaveBeenCalled();
    serve(refusal(409, 'STALE_STATE'));
    fireEvent.click(confirm('withdraw'));
    await screen.findByText(copy.error.stale);
    expect(retired).toHaveBeenCalledTimes(1);
  });

  it('retries a lost connection with the same idempotency key', async () => {
    let attempts = 0;
    serve(() => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('offline');
      return closed();
    });
    mount('withdraw');
    fireEvent.change(comment(), { target: { value: '  Передумав  ' } });
    fireEvent.click(confirm('withdraw'));
    await screen.findByText(copy.error.network);
    fireEvent.click(confirm('withdraw'));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    const [first, second] = posts();
    expect(first!.body).toEqual({ expectedVersion: 4, comment: 'Передумав' });
    expect(second!.key).toBe(first!.key);
  });

  it('keeps the key of a lost response through a rate limit on the retry', async () => {
    serve(() => {
      throw new TypeError('offline');
    });
    mount('withdraw');
    fireEvent.click(confirm('withdraw'));
    await screen.findByText(copy.error.network);
    serve(refusal(429, 'RATE_LIMITED'));
    fireEvent.click(confirm('withdraw'));
    await screen.findByText(copy.error.rateLimited);
    serve(closed);
    fireEvent.click(confirm('withdraw'));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    const keys = posts().map((item) => item.key);
    expect(new Set(keys).size).toBe(1);
  });

  it.each([
    [409, 'STALE_STATE', copy.error.stale, true],
    [409, 'INVALID_TRANSITION', copy.error.stale, true],
    [403, 'FORBIDDEN', copy.error.forbidden, true],
    [404, 'NOT_FOUND', copy.error.gone, true],
    [401, 'MFA_REQUIRED', copy.error.mfaRequired, false],
    [429, 'RATE_LIMITED', copy.error.rateLimited, false],
  ])(
    'explains %i %s and refreshes the card only when it changed',
    async (status, code, text, refreshed) => {
      serve(refusal(status, code));
      mount('withdraw');
      fireEvent.click(confirm('withdraw'));
      await screen.findByText(text);
      if (
        status === 403 ||
        status === 404 ||
        status === 409 ||
        code === 'MFA_REQUIRED'
      ) {
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(
          screen.getByRole('heading', { name: copy.withdrawTitle }),
        ).not.toBeNull();
        expect(screen.queryByText(copy.reasonsFailed)).toBeNull();
      }
      expect(invalidated(queryKeys.candidate(ID))).toBe(refreshed);
      expect(onClosed).not.toHaveBeenCalled();
    },
  );

  it('blocks the confirm once the application may no longer be closed', () => {
    mount('withdraw', application({ canWithdraw: false, stage: 'IN_WORK' }));
    expect(confirm('withdraw').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(copy.error.stale)).not.toBeNull();
    fireEvent.click(confirm('withdraw'));
    expect(posts()).toEqual([]);
  });
});

describe('reject dialog [STORY-CAND-03-4, Q-118]', () => {
  it('asks for a reason and, for «Інше», for a comment before it sends', async () => {
    serve(closed);
    mount('reject');
    expect(screen.getByText(copy.needReason)).not.toBeNull();
    fireEvent.click(confirm('reject'));
    await pickReason('Інше');
    expect(screen.getByText(copy.needComment)).not.toBeNull();
    fireEvent.click(confirm('reject'));
    expect(posts()).toEqual([]);
    fireEvent.change(comment(), {
      target: { value: 'Не виходить на звʼязок' },
    });
    fireEvent.click(confirm('reject'));
    await waitFor(() => expect(success).toHaveBeenCalledWith(copy.rejected));
    expect(posts()[0]!.body).toEqual({
      expectedVersion: 4,
      reasonCode: 'OTHER',
      comment: 'Не виходить на звʼязок',
    });
  });

  it('offers a retry when the reasons do not load', async () => {
    let failing = true;
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        failing
          ? Response.json({ code: 'INTERNAL' }, { status: 500 })
          : Response.json(REASONS),
      ),
    );
    mount('reject');
    await screen.findByText(copy.reasonsFailed);
    failing = false;
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await screen.findByRole('combobox');
  });
});

it.each([
  [403, true],
  [404, true],
  [401, true],
  [403, false],
  [404, false],
  [401, false],
] as const)(
  'never mounts private fields for cached reason denial %i with data %s',
  async (status, retained) => {
    serve(closed);
    mount('reject', application(), (cache) => {
      if (retained) cache.setQueryData(queryKeys.rejectionReasons(), REASONS);
      else
        cache
          .getQueryCache()
          .build(cache, { queryKey: queryKeys.rejectionReasons() });
      cache
        .getQueryCache()
        .find({ queryKey: queryKeys.rejectionReasons(), exact: true })
        ?.setState({
          error: new ApiError(
            status,
            status === 401 ? 'MFA_REQUIRED' : 'DENIED',
          ),
          status: 'error',
        });
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => {
      client.setQueryData(queryKeys.rejectionReasons(), REASONS);
    });
    expect(screen.queryByRole('textbox')).toBeNull();
  },
);

it.each([403, 404, 401])(
  'latches intermediate background reason denial %i with retained data',
  async (status) => {
    serve(closed);
    mount('reject');
    await screen.findByRole('combobox');
    fireEvent.change(comment(), { target: { value: 'Private draft' } });
    await act(async () => {
      const query = client
        .getQueryCache()
        .find({ queryKey: queryKeys.rejectionReasons(), exact: true });
      query?.setState({
        error: new ApiError(status, status === 401 ? 'MFA_REQUIRED' : 'DENIED'),
        status: 'error',
      });
      client.setQueryData(queryKeys.rejectionReasons(), REASONS);
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.body.textContent).not.toContain('Private draft');
    expect(posts()).toHaveLength(0);
  },
);

it('preserves a healthy draft through StrictMode subscription replay', async () => {
  serve(closed);
  mount('withdraw', application(), undefined, true);
  fireEvent.change(comment(), { target: { value: 'Draft' } });
  fireEvent.click(confirm('withdraw'));
  await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
  expect(posts()).toHaveLength(1);
});

describe('rejection after the polygraph review [POLY-05, D245]', () => {
  const open = () => {
    serve(closed);
    mount(
      'reject',
      application({ stage: 'POLYGRAPH', reachedStage: 'POLYGRAPH' }),
      undefined,
      false,
      'POLYGRAPH_FAILED',
    );
  };
  const type = (value: string) =>
    fireEvent.change(comment(), { target: { value } });
  const ready = () =>
    waitFor(() =>
      expect(screen.getByRole('combobox').textContent).toContain(
        copy.polygraphFailed,
      ),
    );

  it('preselects the reserved reason, requires a comment and posts to the polygraph route', async () => {
    open();
    await ready();
    expect(screen.getByText(copy.needComment)).toBeTruthy();
    fireEvent.click(confirm('reject'));
    expect(posts()).toHaveLength(0);
    type('a\u200Bb');
    expect(
      screen.getByText(messages.candidates.form.errors.invalidChars),
    ).toBeTruthy();
    type('Результат негативний');
    fireEvent.click(confirm('reject'));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]?.url).toContain(
      `/applications/${APPLICATION}/polygraph/reject`,
    );
    expect(posts()[0]?.body).toEqual({
      expectedVersion: 4,
      reasonCode: 'POLYGRAPH_FAILED',
      comment: 'Результат негативний',
    });
  });

  it('is not offered in the ordinary rejection', async () => {
    serve(closed);
    mount('reject');
    await pickReason('Не підходить');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(await screen.findByRole('option', { name: 'Інше' })).toBeTruthy();
    expect(
      screen.queryByRole('option', { name: copy.polygraphFailed }),
    ).toBeNull();
  });
});

describe('refused characters in the close comment [D113]', () => {
  it.each(['reject', 'withdraw'] as const)(
    '%s shows the field error and sends nothing, then maps a server refusal',
    async (kind) => {
      serve(() =>
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'body.comment', code: 'custom' }],
          },
          { status: 400 },
        ),
      );
      mount(kind);
      if (kind === 'reject') {
        await pickReason('Не підходить');
        await waitFor(() =>
          expect(document.activeElement).toBe(screen.getByRole('combobox')),
        );
      }
      fireEvent.change(comment(), { target: { value: 'a\u200Bb' } });
      fireEvent.click(confirm(kind));
      await waitFor(() =>
        expect(comment().getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(comment());
      expect((comment() as HTMLTextAreaElement).value).toBe('a\u200Bb');
      expect(posts()).toEqual([]);
      fireEvent.change(comment(), { target: { value: 'Текст' } });
      expect(comment().getAttribute('aria-invalid')).toBeNull();
      fireEvent.click(confirm(kind));
      await waitFor(() => expect(posts()).toHaveLength(1));
      await waitFor(() =>
        expect(comment().getAttribute('aria-invalid')).toBe('true'),
      );
      expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
      expect(document.activeElement).toBe(comment());
      expect((comment() as HTMLTextAreaElement).value).toBe('Текст');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );
});
