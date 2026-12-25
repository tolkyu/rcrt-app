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
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useUndoReject,
  type UndoTarget,
} from '@/components/applications/use-undo-reject';
import { CandidatePipelinePanel } from '@/components/candidates/candidate-pipeline-panel';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const ACTOR = '00000000-0000-4000-8000-000000000001';

const toasts = vi.hoisted(() => ({
  calls: [] as {
    tone: string;
    title: string;
    options: {
      id?: string;
      description?: string;
      duration?: number;
      action?: { label: string; onAction: () => void };
    };
  }[],
}));
vi.mock('@/lib/toast', () => ({
  toast: Object.fromEntries(
    ['success', 'error', 'info', 'warning'].map((tone) => [
      tone,
      (title: string, options: object = {}) =>
        toasts.calls.push({ tone, title, options }),
    ]),
  ),
}));

const fetchMock = vi.fn<typeof fetch>();
let client: QueryClient;
const target: UndoTarget = {
  candidateId: CANDIDATE,
  applicationId: APPLICATION,
  vacancyId: VACANCY,
  version: 7,
};

const restored = () =>
  Response.json({
    id: APPLICATION,
    candidateId: CANDIDATE,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage: 'SUBMITTED_TO_TL',
    ownerId: ACTOR,
    sourcerId: ACTOR,
    sourceType: 'DIRECT',
    version: 9,
    stageEnteredAt: '2026-11-20T08:00:00.000Z',
    createdAt: '2026-11-20T08:00:00.000Z',
  });

function Harness() {
  const { offer } = useUndoReject();
  return createElement(
    'button',
    { onClick: () => offer(copy.decline.done, target) },
    'offer',
  );
}

function wrap(child: unknown) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.candidate(CANDIDATE), {});
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: child as never,
      }),
    }),
  );
}

const undoPosts = () =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith('/undo-close'))
    .map(([, init]) => ({
      body: JSON.parse(String(init?.body)) as unknown,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    }));
const last = (tone: string) =>
  toasts.calls.filter((item) => item.tone === tone).at(-1);

beforeEach(() => {
  toasts.calls.length = 0;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('5-second undo toast [PIPE-05]', () => {
  it('offers the undo for 5 seconds with the decline version', () => {
    wrap(createElement(Harness));
    fireEvent.click(screen.getByText('offer'));
    expect(toasts.calls).toHaveLength(1);
    expect(toasts.calls[0]).toMatchObject({
      tone: 'success',
      title: copy.decline.done,
      options: {
        id: `undo:${APPLICATION}`,
        description: copy.undo.toastDescription,
        duration: 5000,
        action: { label: copy.undo.toastAction },
      },
    });
  });

  it('undoes with a fresh key, refreshes the card and shows the restored stage', async () => {
    fetchMock.mockResolvedValue(restored());
    wrap(createElement(Harness));
    fireEvent.click(screen.getByText('offer'));
    toasts.calls[0]?.options.action?.onAction();
    expect(last('info')?.title).toBe(copy.undo.pending);
    await waitFor(() => expect(last('success')?.title).toBe(copy.undo.done));
    expect(last('success')?.options.description).toBe(
      copy.undo.doneDescription.replace(
        '{stage}',
        messages.candidates.stages.SUBMITTED_TO_TL,
      ),
    );
    expect(undoPosts()).toEqual([
      { body: { expectedVersion: 7 }, key: expect.any(String) as string },
    ]);
    expect(
      client.getQueryState(queryKeys.candidate(CANDIDATE))?.isInvalidated,
    ).toBe(true);
  });

  it('retries a lost connection with the same key', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(restored());
    wrap(createElement(Harness));
    fireEvent.click(screen.getByText('offer'));
    toasts.calls[0]?.options.action?.onAction();
    await waitFor(() => expect(last('error')).toBeDefined());
    expect(last('error')?.title).toBe(copy.error.network);
    last('error')?.options.action?.onAction();
    await waitFor(() => expect(last('success')?.title).toBe(copy.undo.done));
    const [first, second] = undoPosts();
    expect(first?.key).toBe(second?.key);
  });

  it.each([
    [
      409,
      'UNDO_WINDOW_EXPIRED',
      messages.applications.pipeline.undoErrors.expired,
    ],
    [
      409,
      'PASSED_ON_TO_NEXT_TL',
      messages.applications.pipeline.undoErrors.passedOn,
    ],
    [
      409,
      'ACTIVE_APPLICATION_IN_GROUP',
      messages.applications.pipeline.undoErrors.inGroup,
    ],
    [
      409,
      'VACANCY_NOT_OPEN',
      messages.applications.pipeline.undoErrors.vacancyClosed,
    ],
    [
      409,
      'VACANCY_HAS_NO_TEAM_LEAD',
      messages.applications.pipeline.undoErrors.noTeamLead,
    ],
    [
      409,
      'UNDO_NOT_AVAILABLE',
      messages.applications.pipeline.undoErrors.notAvailable,
    ],
    [409, 'STALE_STATE', copy.error.stale],
    [429, 'RATE_LIMITED', copy.error.rateLimited],
    [401, 'MFA_REQUIRED', copy.error.mfaRequired],
  ])('%s %s shows its own text and no retry', async (status, code, text) => {
    fetchMock.mockResolvedValue(Response.json({ code }, { status }));
    wrap(createElement(Harness));
    fireEvent.click(screen.getByText('offer'));
    toasts.calls[0]?.options.action?.onAction();
    await waitFor(() => expect(last('error')).toBeDefined());
    expect(last('error')?.title).toBe(text);
    expect(last('error')?.options.action).toBeUndefined();
  });

  it('finishes the hand-over silently after the window', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    fetchMock.mockResolvedValue(restored());
    wrap(createElement(Harness));
    fireEvent.click(screen.getByText('offer'));
    await vi.advanceTimersByTimeAsync(5_600);
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith(`/applications/${APPLICATION}/handover`),
      ),
    ).toBe(true);
  });
});

describe('undo on the card', () => {
  const rejected = (window: '5S' | '7D', overrides = {}) =>
    candidateCardApplicationSchema.parse({
      id: APPLICATION,
      version: 6,
      canReject: false,
      canWithdraw: false,
      canReactivate: false,
      canManageInterview: false,
      subState: null,
      meetLinkStored: true,
      onBehalf: false,
      actions: [
        {
          action: 'UNDO_REJECT',
          to: 'SUBMITTED_TO_TL',
          onBehalf: false,
          undoWindow: window,
        },
      ],
      stage: 'REJECTED',
      reachedStage: 'SUBMITTED_TO_TL',
      stageEnteredAt: '2026-11-01T09:00:00.000Z',
      closedAt: '2027-01-11T09:00:00.000Z',
      vacancy: { id: VACANCY, number: 'V-0001', title: 'Вакансія' },
      owner: { id: ACTOR, fullName: 'Відповідальний', isActive: true },
      ...overrides,
    });
  const panel = (application: ReturnType<typeof rejected>) =>
    createElement(CandidatePipelinePanel, {
      candidateId: CANDIDATE,
      application,
      grants: [],
      messageOpen: false,
      onMessageToggle: vi.fn(),
      onReactivate: () => undefined,
      routing: {
        capture: () => ({ isCurrent: () => true }),
        onPick: () => undefined,
        onRouted: () => undefined,
      },
      onPipeline: vi.fn(),
      onClose: vi.fn(),
    });

  it('shows the quick undo inside the window and sends the card version', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2027-01-11T09:00:03Z'),
    });
    fetchMock.mockResolvedValue(restored());
    wrap(panel(rejected('5S')));
    expect(screen.getByRole('status').textContent).toBe(
      copy.status.rejectedWindow,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: copy.actions.undoNow }),
    );
    await waitFor(() => expect(undoPosts()).toHaveLength(1));
    expect(undoPosts()[0]?.body).toEqual({ expectedVersion: 6 });
  });

  it('hides the quick undo once the window passed', () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2027-01-11T09:00:09Z'),
    });
    wrap(panel(rejected('5S')));
    expect(
      screen.queryByRole('button', { name: copy.actions.undoNow }),
    ).toBeNull();
  });

  it('offers the 7-day dialog with the last day', () => {
    const onPipeline = vi.fn();
    wrap(
      createElement(CandidatePipelinePanel, {
        candidateId: CANDIDATE,
        application: rejected('7D'),
        grants: [],
        messageOpen: false,
        onMessageToggle: vi.fn(),
        onReactivate: () => undefined,
        routing: {
          capture: () => ({ isCurrent: () => true }),
          onPick: () => undefined,
          onRouted: () => undefined,
        },
        onPipeline,
        onClose: vi.fn(),
      }),
    );
    expect(screen.getByRole('status').textContent).toBe(
      copy.status.rejectedUntil.replace('{date}', '18.01.2027'),
    );
    fireEvent.click(screen.getByRole('button', { name: copy.undo.action }));
    expect(onPipeline).toHaveBeenCalledWith({ kind: 'undo', onBehalf: false });
  });

  it('shows the quick undo after a live decline, without a remount', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2027-01-11T09:00:01Z'),
    });
    const submitted = rejected('5S', {
      stage: 'SUBMITTED_TO_TL',
      subState: 'TL_PENDING',
      closedAt: null,
      actions: [],
    });
    const view = wrap(panel(submitted));
    expect(
      screen.queryByRole('button', { name: copy.actions.undoNow }),
    ).toBeNull();
    view.rerender(
      createElement(QueryClientProvider, {
        client,
        children: createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages: candidatesClientMessages(messages),
          children: panel(rejected('5S')),
        }),
      }),
    );
    expect(
      await screen.findByRole('button', { name: copy.actions.undoNow }),
    ).toBeTruthy();
  });

  it('sends one request for a double click and disables the button meanwhile', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2027-01-11T09:00:03Z'),
    });
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    wrap(panel(rejected('5S')));
    const button = await screen.findByRole('button', {
      name: copy.actions.undoNow,
    });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(undoPosts()).toHaveLength(1));
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: copy.actions.undoNow,
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    finish(restored());
    await waitFor(() => expect(last('success')?.title).toBe(copy.undo.done));
    expect(undoPosts()).toHaveLength(1);
    expect(last('error')).toBeUndefined();
  });

  it('refreshes the card when the window ends and drops the button', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-11T09:00:01Z') });
    wrap(panel(rejected('5S')));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    expect(
      screen.getByRole('button', { name: copy.actions.undoNow }),
    ).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(7_100);
    });
    expect(
      screen.queryByRole('button', { name: copy.actions.undoNow }),
    ).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.candidate(CANDIDATE),
    });
  });

  it('refetches once more for a client clock ahead of the server', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-11T09:00:01Z') });
    wrap(panel(rejected('5S')));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const cardRefreshes = () =>
      invalidate.mock.calls.filter(
        ([filters]) =>
          JSON.stringify(filters?.queryKey) ===
          JSON.stringify(queryKeys.candidate(CANDIDATE)),
      ).length;
    act(() => {
      vi.advanceTimersByTime(7_100);
    });
    expect(cardRefreshes()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(cardRefreshes()).toBe(2);
  });

  it('shows no panel for a rejection without an undo', () => {
    wrap(panel(rejected('7D', { actions: [] })));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
