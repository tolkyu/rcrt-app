import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloneSuggestionsSection } from '@/components/vacancies/clone-suggestions-section';
import messages from '@/messages/uk.json';
import {
  ID,
  json,
  mountTeam,
  problem,
  stubApi,
  vacancy,
} from '../../support/team-harness';

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast }));

const t = messages.vacancies.cloneSuggestions;
const addLabel = (name: string) =>
  messages.vacancies.pool.addLabel.replace('{name}', name);
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SOURCE = { number: 'V-0007', vacancyId: uuid(7) };
const list = `GET /vacancies/${ID}/clone-suggestions`;

const item = (n: number, name: string, formerEmployee = false) => ({
  id: uuid(n),
  fullName: name,
  currentTitle: 'Медіабаєр',
  formerEmployee,
  reason: 'Профіль не підійшов тімліду',
  rejectedOn: '2026-12-21',
});
const page =
  (items: unknown[], nextCursor: string | null = null) =>
  () =>
    json({ items, nextCursor });
const created = () =>
  json(
    {
      id: uuid(500),
      candidateId: uuid(1),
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
    },
    201,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const mount = (
  overrides: Parameters<typeof vacancy>[0] = {},
  source: { number: string; vacancyId: string | null } = SOURCE,
) =>
  mountTeam(
    createElement(CloneSuggestionsSection, {
      vacancy: vacancy({ cloneSource: source, ...overrides }),
    }),
  );
const button = (name: string) =>
  screen.findByRole('button', { name: addLabel(name) });

describe('clone suggestions on the vacancy card [STORY-VAC-05-1, STORY-VAC-05-3, VAC-05]', () => {
  it('renders nothing for a vacancy without a source', () => {
    const view = mountTeam(
      createElement(CloneSuggestionsSection, { vacancy: vacancy() }),
    );
    expect(view.container.innerHTML).toBe('');
  });

  it('shows the rows with the date, reason, mark, links and the next page', async () => {
    stubApi({
      [list]: page([item(1, 'Олена Шевчук', true)], 'next'),
      [`${list}?cursor=next`]: page([item(2, 'Ігор Мельник')]),
    });
    mount();
    await button('Олена Шевчук');
    expect(screen.getByRole('heading', { name: t.title })).toBeTruthy();
    expect(
      screen.getByText(messages.candidates.card.formerEmployee),
    ).toBeTruthy();
    expect(screen.getByText('Відмова 21.12.2026')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Олена Шевчук' }).getAttribute('href'),
    ).toBe(`/candidates/${uuid(1)}`);
    expect(
      screen.getAllByRole('link', { name: 'V-0007' })[0]!.getAttribute('href'),
    ).toBe(`/vacancies/${uuid(7)}`);
    await userEvent.click(screen.getByRole('button', { name: t.loadMore }));
    await button('Ігор Мельник');
    expect(screen.queryByRole('button', { name: t.loadMore })).toBeNull();
  });

  it('shows the empty text and an unreadable source as plain text', async () => {
    stubApi({ [list]: page([]) });
    mount({}, { number: 'V-0007', vacancyId: null });
    await screen.findByText(t.empty);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('offers a retry after a load failure', async () => {
    let fail = true;
    stubApi({
      [list]: () =>
        fail ? problem(400, 'VALIDATION_FAILED') : page([item(1, 'Олена')])(),
    });
    mount();
    await screen.findByText(t.loadError);
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: t.retry }));
    await button('Олена');
  });

  it.each([
    ['DRAFT', t.draft],
    ['ON_HOLD', t.onHold],
  ] as const)(
    'keeps «Додати» off on %s and gives the reason',
    async (status, reason) => {
      const api = stubApi({ [list]: page([item(1, 'Олена')]) });
      mount({ status });
      const add = await button('Олена');
      expect(add.getAttribute('aria-disabled')).toBe('true');
      expect(
        document.getElementById(add.getAttribute('aria-describedby')!)!
          .textContent,
      ).toBe(reason);
      await userEvent.click(add);
      expect(api.calls.filter((call) => call.method === 'POST')).toEqual([]);
    },
  );

  it('adds through POST /applications, names the person in the toast and reloads the list', async () => {
    let added = false;
    const api = stubApi({
      [list]: () => page(added ? [] : [item(1, 'Олена')])(),
      'POST /applications': () => {
        added = true;
        return created();
      },
    });
    mount();
    await userEvent.click(await button('Олена'));
    await screen.findByText(t.empty);
    expect(api.calls.find((call) => call.method === 'POST')!.body).toEqual({
      candidateId: uuid(1),
      vacancyId: ID,
      acknowledged: [],
    });
    expect(toast.success).toHaveBeenCalledWith('Олена додано до вакансії', {
      id: `clone-suggestions:${ID}`,
    });
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: t.title }),
    );
    expect(api.calls.filter((call) => call.method === 'GET')).toHaveLength(2);
  });

  it.each([
    [409, 'ACTIVE_APPLICATION_IN_GROUP', t.stale],
    [409, 'CANDIDATE_VERTICAL_MISMATCH', t.stale],
    [404, 'NOT_FOUND', t.stale],
    [409, 'VACANCY_NOT_OPEN', messages.vacancies.pool.failure.notOpen],
    [403, 'FORBIDDEN', messages.vacancies.pool.failure.forbidden],
    [429, 'RATE_LIMITED', messages.vacancies.pool.failure.rateLimited],
    [500, 'INTERNAL', messages.vacancies.pool.failure.failed],
  ])('tells the reason of a %i %s refusal', async (status, code, text) => {
    const api = stubApi({
      [list]: page([item(1, 'Олена')]),
      'POST /applications': () => problem(status, code),
    });
    mount();
    await userEvent.click(await button('Олена'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(text, {
        id: `clone-suggestions:${ID}`,
      }),
    );
    if (text === t.stale)
      await waitFor(() =>
        expect(
          api.calls.filter((call) => call.method === 'GET').length,
        ).toBeGreaterThan(1),
      );
  });

  it('returns focus to the add button when the owner choice is left', async () => {
    stubApi({
      [list]: page([item(1, 'Олена')]),
      'POST /applications': () =>
        problem(400, 'VALIDATION_FAILED', [
          { path: 'body.ownerId', code: 'required' },
        ]),
      [`GET /candidates/${uuid(1)}/application-owners`]: () =>
        json({
          defaultOwnerId: uuid(902),
          items: [{ id: uuid(902), fullName: 'Марія Коваль' }],
        }),
    });
    mount();
    await userEvent.click(await button('Олена'));
    await userEvent.click(
      await screen.findByRole('button', {
        name: messages.applications.owner.back,
      }),
    );
    expect(document.activeElement).toBe(await button('Олена'));
  });

  it('asks for the owner and sends the chosen one', async () => {
    let first = true;
    const api = stubApi({
      [list]: page([item(1, 'Олена')]),
      'POST /applications': () => {
        if (!first) return created();
        first = false;
        return problem(400, 'VALIDATION_FAILED', [
          { path: 'body.ownerId', code: 'required' },
        ]);
      },
      [`GET /candidates/${uuid(1)}/application-owners`]: () =>
        json({
          defaultOwnerId: uuid(902),
          items: [{ id: uuid(902), fullName: 'Марія Коваль' }],
        }),
    });
    mount();
    await userEvent.click(await button('Олена'));
    await userEvent.click(
      await screen.findByRole('button', {
        name: messages.applications.owner.pick,
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(
      api.calls.filter((call) => call.method === 'POST').at(-1)!.body,
    ).toMatchObject({ ownerId: uuid(902) });
  });

  it.each([
    [409, 'ACTIVE_APPLICATION_IN_GROUP'],
    [404, 'NOT_FOUND'],
  ])(
    'moves focus to the heading when a %i %s row leaves the list',
    async (status, code) => {
      let gone = false;
      stubApi({
        [list]: () => page(gone ? [] : [item(1, 'Олена')])(),
        'POST /applications': () => {
          gone = true;
          return problem(status, code);
        },
      });
      mount();
      await userEvent.click(await button('Олена'));
      await screen.findByText(t.empty);
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('heading', { name: t.title }),
        ),
      );
    },
  );

  it('shows the 180-day warning and adds after the second press', async () => {
    let first = true;
    const api = stubApi({
      [list]: page([item(1, 'Олена')]),
      'POST /applications': () => {
        if (!first) return created();
        first = false;
        return json(
          {
            code: 'TL_REJECTED_RECENTLY',
            errors: [],
            details: {
              pending: 'TL_REJECTED_RECENTLY',
              rejectedOn: '2026-10-01',
            },
          },
          409,
        );
      },
    });
    mount();
    await userEvent.click(await button('Олена'));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('01.10.2026');
    expect(toast.success).not.toHaveBeenCalled();
    await userEvent.click(await button('Олена'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(
      api.calls.filter((call) => call.method === 'POST').at(-1)!.body,
    ).toMatchObject({ acknowledged: ['TL_REJECTED_RECENTLY'] });
  });
});
