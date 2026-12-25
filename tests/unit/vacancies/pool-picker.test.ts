import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VacancyPoolAction } from '@/components/vacancies/vacancy-pool-action';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import {
  ID,
  json,
  mountTeam,
  problem,
  vacancy,
} from '../../support/team-harness';

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast }));

const t = messages.vacancies.pool;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, name: string) => ({
  id: uuid(n),
  fullName: name,
  currentTitle: 'Медіабаєр',
  currentCompany: 'Acme',
  owner: { id: uuid(900), fullName: 'Андрій Бондар', isActive: n % 2 === 0 },
  lastActivityAt: '2026-11-20T08:00:00.000Z',
});
const created = (candidateId: string) => ({
  id: uuid(500),
  candidateId,
  vacancyId: ID,
  verticalId: uuid(2),
  positionId: null,
  stage: 'NEW',
  ownerId: uuid(900),
  sourcerId: uuid(900),
  sourceType: 'DIRECT',
  version: 1,
  stageEnteredAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
});

interface Sent {
  method: string;
  path: string;
  body: unknown;
  key: string | null;
}
let sent: Sent[];
let onPool: (body: Record<string, unknown>) => Response;
let onAdd: () => Response;

beforeEach(() => {
  sent = [];
  onPool = () =>
    json({
      items: [item(1, 'Олена Шевчук'), item(2, 'Ігор Мельник')],
      nextCursor: null,
    });
  onAdd = () => json(created(uuid(1)), 201);
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const path = String(input).replace(/^\/api\/v1/, '');
      const body =
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as unknown)
          : null;
      const headers = new Headers(init?.headers);
      sent.push({
        method: init?.method ?? 'GET',
        path,
        body,
        key: headers.get('idempotency-key'),
      });
      if (path.endsWith('/pool-candidates'))
        return Promise.resolve(onPool(body as Record<string, unknown>));
      if (path === '/applications') return Promise.resolve(onAdd());
      if (path.endsWith('/application-owners'))
        return Promise.resolve(
          json({
            defaultOwnerId: uuid(902),
            items: [{ id: uuid(902), fullName: 'Марія Коваль' }],
          }),
        );
      return Promise.resolve(problem(500, 'INTERNAL'));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function mount(canProposeFromPool: boolean) {
  const view = mountTeam(createElement(VacancyPoolAction, { id: ID }));
  view.queryClient.setQueryData(
    queryKeys.vacancy(ID),
    vacancy({ canProposeFromPool }),
  );
  return view;
}
const open = async () => {
  await userEvent.click(
    await screen.findByRole('button', {
      name: messages.vacancies.actions.proposeFromPool,
    }),
  );
  await screen.findByRole('dialog');
};
const poolCalls = () =>
  sent.filter((call) => call.path.endsWith('/pool-candidates'));

describe('pool picker on the vacancy card [STORY-CAND-03-3, CAND-03]', () => {
  it('renders no action without the flag', async () => {
    mount(false);
    await Promise.resolve();
    expect(
      screen.queryByRole('button', {
        name: messages.vacancies.actions.proposeFromPool,
      }),
    ).toBeNull();
  });

  it('lists the pool with a POST body and marks an inactive owner', async () => {
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    expect(poolCalls()[0]).toMatchObject({
      method: 'POST',
      path: `/vacancies/${ID}/pool-candidates`,
      body: {},
    });
    expect(screen.getByText(/неактивний/)).toBeTruthy();
  });

  it('searches from 3 characters with the text in the body, never in the URL', async () => {
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    const field = screen.getByRole('searchbox', { name: t.searchLabel });
    await userEvent.type(field, 'Ол');
    expect(await screen.findByText(t.hint)).toBeTruthy();
    await userEvent.type(field, 'ен');
    await waitFor(() =>
      expect(poolCalls().at(-1)?.body).toEqual({ q: 'Олен' }),
    );
    expect(poolCalls().every((call) => !call.path.includes('?'))).toBe(true);
  });

  it('shows the empty state', async () => {
    onPool = () => json({ items: [], nextCursor: null });
    mount(true);
    await open();
    await screen.findByText(t.empty);
  });

  it('pages with the cursor in the body', async () => {
    onPool = (body) =>
      body.cursor
        ? json({ items: [item(3, 'Тарас Коваль')], nextCursor: null })
        : json({ items: [item(1, 'Олена Шевчук')], nextCursor: 'next' });
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    await userEvent.click(screen.getByRole('button', { name: t.loadMore }));
    await screen.findByText('Тарас Коваль');
    expect(poolCalls().at(-1)?.body).toEqual({ cursor: 'next' });
  });

  it('adds one candidate once with an idempotency key and refreshes the card', async () => {
    const { queryClient } = mount(true);
    const invalidated = vi.spyOn(queryClient, 'invalidateQueries');
    await open();
    await screen.findByText('Олена Шевчук');
    const button = screen.getByRole('button', {
      name: t.addLabel.replace('{name}', 'Олена Шевчук'),
    });
    await userEvent.dblClick(button);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        t.added,
        expect.objectContaining({ description: 'Олена Шевчук' }),
      ),
    );
    const adds = sent.filter((call) => call.path === '/applications');
    expect(adds).toHaveLength(1);
    expect(adds[0]).toMatchObject({
      method: 'POST',
      body: { candidateId: uuid(1), vacancyId: ID },
    });
    expect(adds[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(invalidated).toHaveBeenCalledWith({
      queryKey: queryKeys.vacancyApplicationsAll(ID),
    });
  });

  it('refreshes the list when somebody else took the candidate first', async () => {
    onAdd = () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP');
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    const before = poolCalls().length;
    await userEvent.click(
      screen.getByRole('button', {
        name: t.addLabel.replace('{name}', 'Олена Шевчук'),
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        t.failure.inGroup,
        expect.anything(),
      ),
    );
    await waitFor(() => expect(poolCalls().length).toBeGreaterThan(before));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each([
    ['VACANCY_NOT_OPEN', 409, 'notOpen'],
    ['FORBIDDEN', 403, 'forbidden'],
    ['NOT_FOUND', 404, 'gone'],
  ] as const)('closes the dialog on %s', async (code, status, key) => {
    onAdd = () => problem(status, code);
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    await userEvent.click(
      screen.getByRole('button', {
        name: t.addLabel.replace('{name}', 'Олена Шевчук'),
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        t.failure[key],
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks for the owner and adds the pool candidate with the chosen one', async () => {
    onAdd = () =>
      problem(400, 'VALIDATION_FAILED', [
        { path: 'body.ownerId', code: 'required' },
      ]);
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    await userEvent.click(
      screen.getByRole('button', {
        name: t.addLabel.replace('{name}', 'Олена Шевчук'),
      }),
    );
    const pick = await screen.findByRole('button', {
      name: messages.applications.owner.pick,
    });
    expect(toast.error).not.toHaveBeenCalled();
    onAdd = () => json(created(uuid(1)), 201);
    await userEvent.click(pick);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(
      sent.filter((call) => call.path === '/applications')[1]?.body,
    ).toEqual({
      candidateId: uuid(1),
      vacancyId: ID,
      ownerId: uuid(902),
      acknowledged: [],
    });
  });

  it.each([
    [429, 'RATE_LIMITED', 'rateLimited'],
    [500, 'INTERNAL', 'failed'],
  ] as const)('keeps the dialog on %s', async (status, code, key) => {
    onAdd = () => problem(status, code);
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    await userEvent.click(
      screen.getByRole('button', {
        name: t.addLabel.replace('{name}', 'Олена Шевчук'),
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        t.failure[key],
        expect.anything(),
      ),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('retries a lost connection with the same idempotency key', async () => {
    let lost = true;
    onAdd = () => {
      if (lost) throw new TypeError('Failed to fetch');
      return json(created(uuid(1)), 201);
    };
    mount(true);
    await open();
    await screen.findByText('Олена Шевчук');
    const button = () =>
      screen.getByRole('button', {
        name: t.addLabel.replace('{name}', 'Олена Шевчук'),
      });
    await userEvent.click(button());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        t.failure.network,
        expect.anything(),
      ),
    );
    lost = false;
    await userEvent.click(button());
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const keys = sent
      .filter((call) => call.path === '/applications')
      .map((call) => call.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});
