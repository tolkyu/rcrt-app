import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AddToVacancyDialog from '@/components/applications/add-to-vacancy-dialog';
import '@/lib/schemas/application';
import '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';
import {
  json,
  mountTeam,
  problem,
  VERTICAL_ID,
} from '../../support/team-harness';

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast }));

vi.setConfig({ testTimeout: 30_000 });

const t = messages.applications.add;
const ownerText = messages.applications.owner;
const failure = messages.applications.errors;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CANDIDATE = {
  id: uuid(700),
  fullName: 'Олена Шевчук',
  verticalId: VERTICAL_ID,
};
const summary = (n: number, title: string, priority = 'NORMAL') => ({
  id: uuid(n),
  number: `V-${String(1000 + n)}`,
  title,
  vertical: { id: VERTICAL_ID, name: 'Гемблінг' },
  position: null,
  teamLead: { id: uuid(800), fullName: 'Василь ТЛ', isActive: true },
  recruiters: [],
  status: 'OPEN',
  priority,
  source: 'APP',
  openedAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
});
const created = {
  id: uuid(500),
  candidateId: CANDIDATE.id,
  vacancyId: uuid(1),
  verticalId: VERTICAL_ID,
  positionId: null,
  stage: 'NEW',
  ownerId: uuid(900),
  sourcerId: uuid(900),
  sourceType: 'DIRECT',
  version: 1,
  stageEnteredAt: '2026-11-20T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
};

interface Sent {
  method: string;
  path: string;
  body: unknown;
  key: string | null;
}
let sent: Sent[];
let onList: (path: string) => Response;
let onAdd: () => Response;
let onOwners: () => Response;
const onClose = vi.fn();
const onAdded = vi.fn();

beforeEach(() => {
  sent = [];
  onList = () =>
    json({
      items: [
        summary(1, 'Медіабаєр — Facebook', 'URGENT'),
        summary(2, 'Дизайнер'),
      ],
      nextCursor: null,
      prevCursor: null,
    });
  onAdd = () => json(created, 201);
  onOwners = () =>
    json({
      defaultOwnerId: null,
      items: [
        { id: uuid(901), fullName: 'Андрій Бондар' },
        { id: uuid(902), fullName: 'Марія Коваль' },
      ],
    });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const path = String(input).replace(/^\/api\/v1/, '');
      const headers = new Headers(init?.headers);
      sent.push({
        method: init?.method ?? 'GET',
        path,
        body:
          typeof init?.body === 'string'
            ? (JSON.parse(init.body) as unknown)
            : null,
        key: headers.get('idempotency-key'),
      });
      if (path.startsWith('/vacancies?')) return Promise.resolve(onList(path));
      if (path === '/applications') return Promise.resolve(onAdd());
      if (path === `/candidates/${CANDIDATE.id}/application-owners`)
        return Promise.resolve(onOwners());
      return Promise.resolve(problem(500, 'INTERNAL'));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const mount = () =>
  mountTeam(
    createElement(AddToVacancyDialog, {
      candidate: CANDIDATE,
      onClose,
      onAdded,
    }),
  );
const listCalls = () =>
  sent.filter((call) => call.path.startsWith('/vacancies?'));
const addCalls = () => sent.filter((call) => call.path === '/applications');
const addButton = (number: string, title: string) =>
  screen.getByRole('button', {
    name: t.addLabel.replace('{number}', number).replace('{title}', title),
  });
const addFirst = async () => {
  mount();
  await screen.findByText('Медіабаєр — Facebook');
  await userEvent.click(addButton('V-1001', 'Медіабаєр — Facebook'));
};

describe('add to vacancy dialog [STORY-CAND-03-1, CAND-03, D81, D97]', () => {
  it('lists open vacancies of the candidate vertical with their number, title and team lead', async () => {
    mount();
    await screen.findByText('Медіабаєр — Facebook');
    expect(screen.getByText('V-1002')).toBeTruthy();
    expect(screen.getAllByText(/Василь ТЛ/)).toHaveLength(2);
    const url = new URL(listCalls()[0]?.path ?? '', 'http://x');
    expect(url.searchParams.get('vertical')).toBe(VERTICAL_ID.toLowerCase());
    expect(url.searchParams.get('status')).toBe('OPEN');
    expect(url.searchParams.get('addable')).toBe('true');
    expect(url.searchParams.has('q')).toBe(false);
  });

  it('searches from 3 characters by number or title', async () => {
    mount();
    await screen.findByText('Медіабаєр — Facebook');
    const field = screen.getByRole('searchbox', { name: t.search });
    await userEvent.type(field, 'V-');
    expect(await screen.findByText(t.hint)).toBeTruthy();
    await userEvent.type(field, '10');
    await waitFor(() =>
      expect(
        new URL(listCalls().at(-1)?.path ?? '', 'http://x').searchParams.get(
          'q',
        ),
      ).toBe('V-10'),
    );
  });

  it('shows the empty states', async () => {
    onList = () => json({ items: [], nextCursor: null, prevCursor: null });
    mount();
    await screen.findByText(t.empty);
    await userEvent.type(
      screen.getByRole('searchbox', { name: t.search }),
      'zzz',
    );
    await screen.findByText(t.emptySearch);
  });

  it('pages with the cursor', async () => {
    onList = (path) =>
      path.includes('cursor=')
        ? json({
            items: [summary(3, 'Копірайтер')],
            nextCursor: null,
            prevCursor: null,
          })
        : json({
            items: [summary(1, 'Медіабаєр — Facebook')],
            nextCursor: '1001',
            prevCursor: null,
          });
    mount();
    await screen.findByText('Медіабаєр — Facebook');
    await userEvent.click(screen.getByRole('button', { name: t.loadMore }));
    await screen.findByText('Копірайтер');
  });

  it('adds once with an idempotency key and hands over to the caller', async () => {
    mount();
    await screen.findByText('Медіабаєр — Facebook');
    await userEvent.dblClick(addButton('V-1001', 'Медіабаєр — Facebook'));
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith(
      t.added,
      expect.objectContaining({ description: 'V-1001 · Медіабаєр — Facebook' }),
    );
    expect(addCalls()).toHaveLength(1);
    expect(addCalls()[0]).toMatchObject({
      method: 'POST',
      body: {
        candidateId: CANDIDATE.id,
        vacancyId: uuid(1),
        acknowledged: [],
      },
    });
    expect(addCalls()[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    await userEvent.click(addButton('V-1002', 'Дизайнер'));
    expect(addCalls()).toHaveLength(1);
  });

  it('refreshes the list when the candidate already has an active application in the group', async () => {
    onAdd = () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP');
    await addFirst();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        failure.inGroup,
        expect.anything(),
      ),
    );
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each([
    ['VACANCY_NOT_OPEN', 409, 'notOpen'],
    ['FORBIDDEN', 403, 'forbidden'],
    ['NOT_FOUND', 404, 'gone'],
  ] as const)('closes on %s', async (code, status, key) => {
    onAdd = () => problem(status, code);
    await addFirst();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(failure[key], expect.anything()),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdded).not.toHaveBeenCalled();
  });

  it.each([
    [429, 'RATE_LIMITED', 'rateLimited'],
    [500, 'INTERNAL', 'failed'],
  ] as const)('stays open on %s', async (status, code, key) => {
    onAdd = () => problem(status, code);
    await addFirst();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(failure[key], expect.anything()),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('retries a lost connection with the same idempotency key', async () => {
    let lost = true;
    onAdd = () => {
      if (lost) throw new TypeError('Failed to fetch');
      return json(created, 201);
    };
    await addFirst();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        failure.network,
        expect.anything(),
      ),
    );
    lost = false;
    await userEvent.click(addButton('V-1001', 'Медіабаєр — Facebook'));
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    const keys = addCalls().map((call) => call.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('keeps the key of a lost response through a rate limit on the retry', async () => {
    onAdd = () => {
      throw new TypeError('Failed to fetch');
    };
    await addFirst();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    onAdd = () => problem(429, 'RATE_LIMITED');
    await userEvent.click(addButton('V-1001', 'Медіабаєр — Facebook'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    onAdd = () => json(created, 201);
    await userEvent.click(addButton('V-1001', 'Медіабаєр — Facebook'));
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    const keys = addCalls().map((call) => call.key);
    expect(keys).toEqual(Array(3).fill(keys[0]));
  });

  it('offers a retry when the list cannot load', async () => {
    onList = () => problem(500, 'INTERNAL');
    mount();
    await screen.findByRole('alert');
  });
});

const ownerNeeded = () =>
  problem(400, 'VALIDATION_FAILED', [
    { path: 'body.ownerId', code: 'required' },
  ]);
const confirm = () => screen.getByRole('button', { name: ownerText.pick });
const radio = (name: string) => screen.getByRole('radio', { name });
const pickOwner = async (name: string) => {
  await userEvent.click(radio(name));
  await userEvent.click(confirm());
};
const openPicker = async () => {
  onAdd = ownerNeeded;
  await addFirst();
  await screen.findByText('Андрій Бондар');
};

describe('owner choice in the add dialog [STORY-CAND-03-1, D142, D148]', () => {
  it('asks for the owner without an error toast and adds with the chosen one under a new key', async () => {
    await openPicker();
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole('searchbox')).toBeNull();
    onAdd = () => json(created, 201);
    await pickOwner('Марія Коваль');
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(addCalls()[1]?.body).toEqual({
      candidateId: CANDIDATE.id,
      vacancyId: uuid(1),
      ownerId: uuid(902),
      acknowledged: [],
    });
    expect(addCalls()[1]?.key).not.toBe(addCalls()[0]?.key);
  });

  it('preselects nobody when the acting user is not eligible [D172]', async () => {
    await openPicker();
    for (const owner of screen.getAllByRole('radio'))
      expect(owner.getAttribute('aria-checked')).toBe('false');
    expect(confirm().hasAttribute('disabled')).toBe(true);
    await userEvent.click(confirm());
    expect(addCalls()).toHaveLength(1);
  });

  it('preselects the acting user and keeps another choice over it [D172]', async () => {
    onOwners = () =>
      json({
        defaultOwnerId: uuid(902),
        items: [
          { id: uuid(901), fullName: 'Андрій Бондар' },
          { id: uuid(902), fullName: 'Марія Коваль' },
        ],
      });
    onAdd = ownerNeeded;
    await addFirst();
    await screen.findByText('Андрій Бондар');
    expect(radio('Марія Коваль').getAttribute('aria-checked')).toBe('true');
    onAdd = () => json(created, 201);
    await userEvent.click(confirm());
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(addCalls()[1]?.body).toMatchObject({ ownerId: uuid(902) });
  });

  it('reloads the recruiters when the chosen one is no longer eligible', async () => {
    await openPicker();
    onAdd = () => problem(400, 'OWNER_NOT_ELIGIBLE');
    onOwners = () =>
      json({
        defaultOwnerId: null,
        items: [{ id: uuid(901), fullName: 'Андрій Бондар' }],
      });
    await pickOwner('Марія Коваль');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        failure.ownerNotEligible,
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.queryByText('Марія Коваль')).toBeNull());
    expect(screen.getByText('Андрій Бондар')).toBeTruthy();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('returns to the vacancies when an owner is already determined', async () => {
    await openPicker();
    onAdd = () =>
      problem(400, 'VALIDATION_FAILED', [
        { path: 'body.ownerId', code: 'not_allowed' },
      ]);
    await pickOwner('Марія Коваль');
    await screen.findByText('Дизайнер');
    expect(toast.error).toHaveBeenCalledWith(
      failure.ownerNotAllowed,
      expect.anything(),
    );
  });

  it('keeps the choice and the key on a lost connection', async () => {
    await openPicker();
    onAdd = () => {
      throw new TypeError('Failed to fetch');
    };
    await pickOwner('Марія Коваль');
    await waitFor(() => expect(addCalls()).toHaveLength(2));
    onAdd = () => json(created, 201);
    await pickOwner('Марія Коваль');
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(addCalls()[2]?.key).toBe(addCalls()[1]?.key);
  });

  it('goes back without a second request', async () => {
    await openPicker();
    await userEvent.click(screen.getByRole('button', { name: ownerText.back }));
    await screen.findByText('Дизайнер');
    expect(addCalls()).toHaveLength(1);
  });

  it('shows the empty and the failed recruiter list', async () => {
    onAdd = ownerNeeded;
    onOwners = () => problem(403, 'FORBIDDEN');
    await addFirst();
    await screen.findByRole('alert');
    onOwners = () => json({ items: [], defaultOwnerId: null });
    await userEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await screen.findByText(ownerText.empty);
  });
});

describe('warnings before a direct add [D216]', () => {
  it('shows the warning in the row and acknowledges it on the second press', async () => {
    onAdd = () => problem(409, 'ACTIVE_IN_OTHER_GROUP');
    mount();
    await userEvent.type(screen.getByRole('searchbox'), 'Медіа');
    const row = await screen.findByRole('button', {
      name: t.addLabel
        .replace('{number}', 'V-1001')
        .replace('{title}', 'Медіабаєр — Facebook'),
    });
    await userEvent.click(row);
    const warning = await screen.findByRole('alert');
    expect(warning.textContent).toContain(
      messages.applications.routing.activeElsewhere,
    );
    expect(row.getAttribute('aria-describedby')).toBe(warning.id);
    expect(document.activeElement).toBe(row);
    expect(row.hasAttribute('disabled')).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
    onAdd = () => json(created, 201);
    await userEvent.click(row);
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(addCalls()[1]?.body).toMatchObject({
      acknowledged: ['ACTIVE_IN_OTHER_GROUP'],
    });
  });
});
