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
import CloseApplicationDialog from '@/components/candidates/close-application-dialog';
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
    stage: 'NEW',
    reachedStage: 'NEW',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
    owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
    ...overrides,
  });

function mount(kind: CloseKind, value = application()) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(queryKeys.candidate(ID), { fullName: 'Ігор' });
  client.setQueryData(queryKeys.candidatesAll(), { items: [ID] });
  client.setQueryData(queryKeys.dashboardKpi(), {});
  client.setQueryData(queryKeys.vacancyStageCounts(VACANCY), {});
  client.setQueryData(queryKeys.me(), { user: { id: ACTOR } });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(CloseApplicationDialog, {
          candidate: { id: ID, fullName: 'Ігор Бондаренко' },
          application: value,
          kind,
          onClose,
          onClosed,
          onCloseAutoFocus: () => undefined,
        }),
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
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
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
      queryKeys.vacancyStageCounts(VACANCY),
    ])
      expect(invalidated(key)).toBe(true);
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
          ? Response.json({ code: 'FORBIDDEN' }, { status: 403 })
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
