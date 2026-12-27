import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidatePipelinePanel } from '@/components/candidates/candidate-pipeline-panel';
import CandidatePolygraph from '@/components/candidates/polygraph/candidate-polygraph';
import NoShowDialog from '@/components/candidates/polygraph/no-show-polygraph-dialog';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import type { PolygraphPlanningRead } from '@/lib/schemas/polygraph-read';
import messages from '@/messages/uk.json';

const id = '11111111-1111-4111-8111-111111111111';
const copy = messages.applications.polygraph;
const share = messages.applications.pipeline.message;
const noShow = messages.applications.pipeline.interview.noShowCandidate;
const close = messages.candidates.close;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const saved = {
  id,
  candidateId: id,
  vacancyId: id,
  verticalId: id,
  positionId: null,
  stage: 'POLYGRAPH',
  ownerId: id,
  sourcerId: id,
  sourceType: 'DIRECT',
  version: 4,
  stageEnteredAt: '2026-12-27T09:00:00.000Z',
  createdAt: '2026-12-27T09:00:00.000Z',
};
const attempt = {
  state: 'AWAITING_RESULT' as const,
  scheduledAt: '2027-01-14T09:00:00.000Z',
  hrName: 'HR',
  city: 'Київ',
  address: 'Тестова 1',
  directions: null,
};
const started: PolygraphPlanningRead = {
  latest: attempt,
  actions: ['NO_SHOW'],
};
const message: NonNullable<PolygraphPlanningRead['message']> = {
  kind: 'INVITATION',
  scheduledAt: '2099-01-14T09:00:00.000Z',
  city: 'Київ',
  address: 'Тестова 1',
  directions: null,
};
const upcoming: PolygraphPlanningRead = {
  latest: {
    ...attempt,
    state: 'SCHEDULED',
    scheduledAt: message.scheduledAt,
  },
  actions: [],
  message,
};

function setup(data: PolygraphPlanningRead) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(candidatePolygraphPlanningQuery(id, id).queryKey, data);
  let served = data;
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(() => Promise.resolve(json(served)));
  vi.stubGlobal('fetch', request);
  const current = vi.fn(() => true);
  const access = {
    state: { kind: 'readable' as const },
    enabled: current,
    capture: () => ({ isCurrent: current }),
  };
  const wrap = (child: ReactElement) =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: child,
      }),
    });
  const writes = () =>
    request.mock.calls.filter(([, init]) => init?.method === 'POST');
  const keys = () =>
    writes().map(([, init]) =>
      new Headers(init?.headers).get('Idempotency-Key'),
    );
  return {
    client,
    request,
    current,
    access,
    wrap,
    writes,
    keys,
    serve: (next: PolygraphPlanningRead) => {
      served = next;
    },
  };
}

function mountDialog() {
  const context = setup(started);
  const props = {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
    candidateName: 'Кандидат',
    version: 3,
    access: context.access,
    refreshing: false,
    onClose: vi.fn(),
    onDone: vi.fn(),
    onStale: vi.fn(),
    onCloseAutoFocus: vi.fn(),
  };
  const view = render(context.wrap(createElement(NoShowDialog, props)));
  return {
    ...context,
    props,
    rerender: () =>
      view.rerender(context.wrap(createElement(NoShowDialog, { ...props }))),
  };
}

const field = () => screen.getByRole('textbox');
const confirm = () => screen.getByRole('button', { name: noShow });
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const answerWrite = (
  context: ReturnType<typeof setup>,
  write: () => Promise<Response>,
) =>
  context.request.mockImplementation((_path, init) =>
    init?.method === 'POST' ? write() : Promise.resolve(json(started)),
  );
const settled = () =>
  waitFor(() => expect(confirm().getAttribute('aria-busy')).toBeNull());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('polygraph no-show dialog [POLY-02, T12b]', () => {
  it('focuses the comment and requires visible text', async () => {
    const view = mountDialog();
    expect(document.activeElement).toBe(field());
    for (const value of ['', '  \n ']) {
      type(value);
      expect(screen.getByText(close.needComment)).toBeTruthy();
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(confirm());
    }
    expect(view.writes()).toHaveLength(0);
  });

  it.each([
    ['a zero-width space', 'Не\u200Bприйшов'],
    ['a joined emoji', 'Не прийшов \u{1F468}\u200D\u{1F4BB}'],
    ['a bidi override', 'Не прийшов\u202E'],
  ])('blocks a comment with %s that the server refuses', (_name, value) => {
    const view = mountDialog();
    type(value);
    expect(
      screen.getByText(messages.candidates.form.errors.invalidChars),
    ).toBeTruthy();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(confirm());
    expect(view.writes()).toHaveLength(0);
    type('Не прийшов,\n\tне відповідає');
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });

  it('counts like the server and blocks more than 2000 characters', () => {
    const view = mountDialog();
    type('а'.repeat(2001));
    expect(
      screen.getByText(close.commentTooLong.replace('{max}', '2000'), {
        exact: false,
      }),
    ).toBeTruthy();
    fireEvent.click(confirm());
    expect(view.writes()).toHaveLength(0);
    type(`  ${'а'.repeat(2000)}  `);
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });

  it('sends one request with the captured version and refreshes the card', async () => {
    const view = mountDialog();
    const invalidate = vi.spyOn(view.client, 'invalidateQueries');
    type('Не прийшов');
    view.props.version = 9;
    view.rerender();
    let answer: ((response: Response) => void) | undefined;
    answerWrite(
      view,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    fireEvent.click(confirm());
    fireEvent.click(confirm());
    await waitFor(() => expect(view.writes()).toHaveLength(1));
    expect(String(view.writes()[0]?.[0])).toContain(
      `/applications/${id}/polygraph/no-show`,
    );
    expect(view.writes()[0]?.[1]?.body).toBe(
      JSON.stringify({ expectedVersion: 3, comment: 'Не прийшов' }),
    );
    expect(view.keys()[0]).toBeTruthy();
    answer?.(json(saved));
    await waitFor(() => expect(view.props.onDone).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ['candidate', id],
      }),
    );
  });

  it.each([403, 404, 409])('closes as stale after %i', async (status) => {
    const view = mountDialog();
    answerWrite(view, () =>
      Promise.resolve(json({ code: 'STALE_STATE' }, status)),
    );
    type('Не прийшов');
    fireEvent.click(confirm());
    await waitFor(() => expect(view.props.onStale).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('alert').textContent).toBe(copy.stale);
    expect(view.props.onDone).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a field error',
      () => Promise.resolve(json({ code: 'VALIDATION_ERROR' }, 400)),
    ],
    [
      'a rate limit',
      () => Promise.resolve(json({ code: 'RATE_LIMITED' }, 429)),
    ],
    [
      'a server failure',
      () => Promise.resolve(json({ code: 'INTERNAL_ERROR' }, 500)),
    ],
    ['a network failure', () => Promise.reject(new TypeError('offline'))],
  ])('keeps the comment after %s', async (_name, write) => {
    const view = mountDialog();
    answerWrite(view, write);
    type('Не прийшов');
    fireEvent.click(confirm());
    expect((await screen.findByRole('alert')).textContent).toBe(copy.failed);
    expect((field() as HTMLTextAreaElement).value).toBe('Не прийшов');
    expect(view.props.onStale).not.toHaveBeenCalled();
    expect(view.props.onDone).not.toHaveBeenCalled();
  });

  it('reuses the key for the same body and changes it with the comment', async () => {
    const view = mountDialog();
    answerWrite(view, () => Promise.reject(new TypeError('offline')));
    type('Не прийшов');
    for (const count of [1, 2]) {
      fireEvent.click(confirm());
      await waitFor(() => expect(view.writes()).toHaveLength(count));
      await settled();
    }
    type('Не відповідає');
    fireEvent.click(confirm());
    await waitFor(() => expect(view.writes()).toHaveLength(3));
    const [first, second, third] = view.keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('does not write after authority is gone', () => {
    const view = mountDialog();
    type('Не прийшов');
    view.current.mockReturnValue(false);
    fireEvent.click(confirm());
    expect(view.writes()).toHaveLength(0);
  });

  it('ignores the answer when authority ends during the request', async () => {
    const view = mountDialog();
    let answer: ((response: Response) => void) | undefined;
    answerWrite(
      view,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    type('Не прийшов');
    fireEvent.click(confirm());
    await waitFor(() => expect(view.writes()).toHaveLength(1));
    view.current.mockReturnValue(false);
    answer?.(json({ code: 'STALE_STATE' }, 409));
    await settled();
    expect(view.props.onStale).not.toHaveBeenCalled();
    expect(view.props.onDone).not.toHaveBeenCalled();
  });
});

const card = candidateCardApplicationSchema.parse({
  id,
  version: 3,
  canReject: false,
  canWithdraw: false,
  canReactivate: false,
  canManageInterview: false,
  subState: null,
  meetLinkStored: true,
  onBehalf: false,
  actions: [],
  stage: 'POLYGRAPH',
  verticalId: id,
  reachedStage: 'POLYGRAPH',
  stageEnteredAt: '2026-11-01T09:00:00.000Z',
  closedAt: null,
  vacancy: { id, number: 'V-0001', title: 'Вакансія' },
  owner: { id, fullName: 'Відповідальний', isActive: true },
  polygraph: { state: 'AWAITING_RESULT', scheduledAt: attempt.scheduledAt },
});

function mountPanel(data: PolygraphPlanningRead) {
  const context = setup(data);
  render(
    context.wrap(
      createElement(CandidatePipelinePanel, {
        candidateId: id,
        candidateName: 'Кандидат',
        application: card,
        grants: [],
        telegram: '@olena_k',
        access: context.access,
        messageOpen: false,
        onMessageToggle: () => undefined,
        onReactivate: () => undefined,
        routing: {
          capture: context.access.capture,
          onPick: () => undefined,
          onRouted: () => undefined,
        },
        onPipeline: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
  return context;
}

const blockButton = () =>
  screen.findByRole('button', { name: noShow }, { timeout: 5000 });
const enabled = (button: HTMLElement) =>
  waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));

describe('no-show on the card [POLY-02, D255]', () => {
  it('opens from the block and returns focus to its button', async () => {
    const user = userEvent.setup();
    mountPanel(started);
    const button = await blockButton();
    await enabled(button);
    await user.click(button);
    expect(
      await screen.findByRole('dialog', {}, { timeout: 5000 }),
    ).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('is offered in the actions menu', async () => {
    const user = userEvent.setup();
    mountPanel(started);
    const [trigger] = await screen.findAllByRole(
      'button',
      { name: messages.applications.pipeline.actions.more },
      { timeout: 5000 },
    );
    await user.click(trigger!);
    await user.click(await screen.findByRole('menuitem', { name: noShow }));
    expect(
      await screen.findByRole('dialog', {}, { timeout: 5000 }),
    ).toBeTruthy();
  });

  it('focuses the block status after saving', async () => {
    const view = mountPanel(started);
    const button = await blockButton();
    await enabled(button);
    fireEvent.click(button);
    await screen.findByRole('dialog', {}, { timeout: 5000 });
    view.serve({
      latest: {
        ...attempt,
        state: 'NEEDS_NEW_TIME',
        noShowComment: 'Не прийшов',
      },
      actions: [],
    });
    const read = view.request.getMockImplementation()!;
    view.request.mockImplementation((path, init) =>
      init?.method === 'POST' ? Promise.resolve(json(saved)) : read(path, init),
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Не прийшов' },
    });
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: noShow })
          .getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: noShow }));
    expect(await screen.findByText(copy.states.NEEDS_NEW_TIME)).toBeTruthy();
    expect(
      screen.getByText(copy.commentLine.replace('{comment}', 'Не прийшов')),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: noShow })).toBeNull();
    expect(document.activeElement?.textContent).toBe(
      copy.states.NEEDS_NEW_TIME,
    );
  });

  it('is absent without the server action', async () => {
    mountPanel({ latest: attempt, actions: [] });
    await screen.findByRole('region', { name: copy.title }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: noShow })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: messages.applications.pipeline.actions.more,
      }),
    ).toBeNull();
  });
});

function mountBlock(data: PolygraphPlanningRead, telegram?: string) {
  const context = setup(data);
  render(
    context.wrap(
      createElement(CandidatePolygraph, {
        candidateId: id,
        applicationId: id,
        vacancyId: id,
        candidateName: 'Кандидат',
        version: 3,
        telegram,
        access: context.access,
      }),
    ),
  );
  return context;
}
const toggle = () => screen.queryByRole('button', { name: share.title });

describe('polygraph ready message on the card [POLY-02, D244, D258]', () => {
  it('copies the invitation and offers Telegram', async () => {
    const user = userEvent.setup();
    mountBlock(upcoming, '@olena_k');
    await user.click(toggle()!);
    await user.click(screen.getByRole('button', { name: share.copy }));
    await waitFor(() => expect(screen.getByText(share.copied)).toBeTruthy());
    expect(await navigator.clipboard.readText()).toBe(
      'Добрий день! Запрошуємо на поліграф 14.01.2099 о 11:00 (за Києвом). Місце: Київ, Тестова 1\nЯкщо час не підходить, напишіть мені.',
    );
    expect(
      screen
        .getByRole('link', { name: share.openTelegram })
        .getAttribute('href'),
    ).toBe('https://t.me/olena_k');
  });

  it('has no Telegram link without a handle', async () => {
    mountBlock(upcoming);
    fireEvent.click(toggle()!);
    expect(screen.getByRole('button', { name: share.copy })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('replaces an old text after a live refresh and drops a withdrawn one', async () => {
    const view = mountBlock(upcoming);
    fireEvent.click(toggle()!);
    view.serve({
      ...upcoming,
      message: {
        ...message,
        kind: 'RESCHEDULED',
        address: 'Нова 2',
        directions: 'Вхід праворуч',
      },
    });
    await act(() => view.client.invalidateQueries());
    expect(await screen.findByText(/Поліграф перенесено/)).toBeTruthy();
    expect(screen.getByText(/Як знайти: Вхід праворуч/)).toBeTruthy();
    expect(screen.queryByText(/Запрошуємо на поліграф/)).toBeNull();
    view.serve({ latest: upcoming.latest, actions: [] });
    await act(() => view.client.invalidateQueries());
    await waitFor(() => expect(toggle()).toBeNull());
  });

  it('shows nothing without the server descriptor', () => {
    mountBlock({ latest: upcoming.latest, actions: [] });
    expect(toggle()).toBeNull();
  });

  it('removes the text at the start and reads the actions again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const at = new Date(Date.now() + 60_000).toISOString();
    const view = mountBlock({
      latest: { ...attempt, state: 'SCHEDULED', scheduledAt: at },
      actions: [],
      message: { ...message, scheduledAt: at },
    });
    expect(toggle()).toBeTruthy();
    view.serve(started);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        copy.states.AWAITING_RESULT,
      ),
    );
    expect(view.request).toHaveBeenCalledTimes(1);
    expect(toggle()).toBeNull();
  });
});
