import {
  QueryClientProvider,
  type DehydratedState,
  type QueryClient,
} from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type * as ReactModule from 'react';
import { createElement, isValidElement, type ReactElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import CandidatesLayout from '@/app/(app)/candidates/layout';
import CandidateCardLayout from '@/app/(app)/candidates/[candidateId]/layout';
import CandidateCardPage, {
  generateMetadata,
} from '@/app/(app)/candidates/[candidateId]/page';
import { candidateCardReturnPath } from '@/lib/candidate-card-location';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import type { Me } from '@/lib/schemas/me';
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '@/server/http/errors';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER = '12345678-abcd-4abc-8abc-abcdefabcdef';
const NAME = 'Гідратований Кандидат';
const GRANTS: Me['grants'] = ['candidate.read'].map((permission) => ({
  permission,
  scope: 'VERTICAL',
  stage: null,
  verticalIds: [ID],
}));
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '1',
  version: 1,
  fullName: NAME,
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: null,
  owner: { id: OTHER, fullName: 'Відповідальний', isActive: true },
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  applications: [],
});
const history = candidateHistoryPageSchema.parse({
  items: [
    {
      id: '7',
      type: 'candidate.created',
      occurredAt: '2026-12-07T12:00:00.000Z',
      actor: null,
      applicationId: null,
    },
  ],
  nextCursor: null,
});

const mocks = vi.hoisted(() => ({
  server: undefined as unknown as QueryClient,
  card: vi.fn(),
  history: vi.fn(),
  error: vi.fn(),
  refresh: vi.fn(),
  fetch: vi.fn(),
  path: { value: null as string | null },
  caches: [] as Map<string, unknown>[],
  granted: true,
  guard: vi.fn(),
  editable: vi.fn(),
}));

vi.mock('react', async (load) => {
  const actual = await load<typeof ReactModule>();
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => {
      const store = new Map<string, unknown>();
      mocks.caches.push(store);
      return ((...args: never[]) => {
        const key = JSON.stringify(args);
        if (!store.has(key)) store.set(key, fn(...args));
        return store.get(key);
      }) as T;
    },
  };
});
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not-found');
  },
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/headers', () => ({
  headers: async () => ({ get: () => mocks.path.value }),
}));
vi.mock('next-intl/server', async () => {
  const { default: all } = await import('../../../../messages/uk.json');
  return {
    getMessages: async () => all,
    getTranslations: async () => (key: string) => key,
  };
});
vi.mock('@/server/query/query-client', () => ({
  getQueryClient: () => mocks.server,
}));
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: async () => ({
    auth: { grants: new Map(), mfaWithheld: new Set(['candidate.read']) },
  }),
}));
vi.mock('@/server/authz/can', () => ({ hasAnyGrant: () => mocks.granted }));
vi.mock('@/server/auth/page-guard', () => ({
  requirePageSession: async (options: unknown) => {
    mocks.guard(options);
    return {
      auth: { grants: new Map(), mfaWithheld: new Set(['candidate.read']) },
    };
  },
}));
vi.mock('@/server/services/me', () => ({ effectiveGrants: () => GRANTS }));
vi.mock('@/server/observability/logger', () => ({
  logger: { error: mocks.error },
  describeError: (error: unknown) => ({
    name: error instanceof Error ? error.name : 'unknown',
  }),
}));
vi.mock('@/server/services/candidate-card', () => ({
  getCandidateCard: (...args: unknown[]) => mocks.card(...args),
  getCandidateHistory: (...args: unknown[]) => mocks.history(...args),
}));

vi.mock('@/server/services/candidate-form', () => ({
  getCandidateForEdit: (...args: unknown[]) => mocks.editable(...args),
}));

type Params = { params: Promise<{ candidateId: string }> };
const params = (candidateId = ID): Params => ({
  params: Promise.resolve({ candidateId }),
});
const keysOf = (state: DehydratedState) =>
  state.queries.map((query) => JSON.stringify(query.queryKey));
async function boundary(candidateId = ID) {
  const element = await CandidateCardPage(params(candidateId));
  if (
    !isValidElement<{ state: DehydratedState; children: ReactElement }>(element)
  )
    throw new Error('the page did not return a hydration boundary');
  return element;
}
const decide = async (candidateId = ID) => {
  await CandidateCardLayout({ children: null, ...params(candidateId) });
  return CandidateCardPage(params(candidateId));
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  for (const store of mocks.caches) store.clear();
  mocks.path.value = null;
  mocks.granted = true;
  mocks.editable.mockResolvedValue(null);
  mocks.card.mockResolvedValue(card);
  mocks.history.mockResolvedValue(history);
  mocks.server = makeQueryClient(null);
  mocks.server.setQueryData(['me'], { passport: 'decoy-private' });
  mocks.server.setQueryData(queryKeys.candidate(OTHER), { decoy: 'private' });
  mocks.server.setQueryData(['candidates', 'list', {}], { decoy: 'private' });
  mocks.fetch.mockRejectedValue(new Error('unexpected client request'));
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => {
  cleanup();
  mocks.server.clear();
  vi.unstubAllGlobals();
});

describe('candidate card route [CAND-04-2, VIS-02, D144]', () => {
  it('dehydrates only the card and the first history page under the exact keys', async () => {
    const { props } = await boundary();
    expect(keysOf(props.state).sort()).toEqual(
      [
        JSON.stringify(queryKeys.candidate(ID)),
        JSON.stringify(queryKeys.candidateHistory(ID, 'all')),
      ].sort(),
    );
    const data = Object.fromEntries(
      props.state.queries.map((query) => [
        JSON.stringify(query.queryKey),
        query.state.data,
      ]),
    );
    expect(data[JSON.stringify(queryKeys.candidate(ID))]).toEqual(card);
    expect(data[JSON.stringify(queryKeys.candidateHistory(ID, 'all'))]).toEqual(
      { pages: [history], pageParams: [null] },
    );
    expect(JSON.stringify(props.state)).not.toContain('decoy');
  });

  it('answers the same 404 for unknown, denied and malformed ids, with nothing dehydrated', async () => {
    const outcomes: string[] = [];
    for (const [id, reject] of [
      [ID, new NotFoundError()],
      [ID, new ForbiddenError()],
      ['not-a-uuid', new NotFoundError()],
    ] as const) {
      mocks.card.mockRejectedValue(reject);
      mocks.history.mockRejectedValue(reject);
      const server = makeQueryClient(null);
      mocks.server = server;
      outcomes.push(
        await decide(id).then(
          () => 'rendered',
          (error: Error) => error.message,
        ),
      );
      expect(server.getQueryCache().getAll()).toHaveLength(0);
      for (const store of mocks.caches) store.clear();
    }
    expect(outcomes).toEqual(['not-found', 'not-found', 'not-found']);
  });

  it('treats a denied history read as a 404 with no partial card', async () => {
    mocks.history.mockRejectedValue(new NotFoundError());
    await expect(decide()).rejects.toThrow('not-found');
    expect(mocks.server.getQueryData(queryKeys.candidate(ID))).toBeUndefined();
  });

  it('keeps the card and skips history hydration when history fails transiently', async () => {
    mocks.history.mockRejectedValue(new Error(`boom ${NAME}`));
    const { props } = await boundary();
    expect(keysOf(props.state)).toEqual([
      JSON.stringify(queryKeys.candidate(ID)),
    ]);
    expect(mocks.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.error.mock.calls)).not.toContain(NAME);
  });

  it('rethrows an unexpected card failure instead of rendering a partial page', async () => {
    mocks.card.mockRejectedValue(new Error('database down'));
    await expect(boundary()).rejects.toThrow('database down');
    expect(mocks.server.getQueryData(queryKeys.candidate(ID))).toBeUndefined();
  });

  it('shows the name in metadata only after a successful scoped read', async () => {
    expect(await generateMetadata(params())).toEqual({ title: NAME });
    mocks.card.mockRejectedValue(new NotFoundError());
    mocks.history.mockRejectedValue(new NotFoundError());
    for (const store of mocks.caches) store.clear();
    const denied = await generateMetadata(params());
    expect(denied).toEqual({ title: 'title' });
    expect(JSON.stringify(denied)).not.toContain(NAME);
  });

  it('never throws from metadata for an unexpected failure', async () => {
    mocks.card.mockRejectedValue(new Error('database down'));
    expect(await generateMetadata(params())).toEqual({ title: 'title' });
  });

  it('starts the card and history reads together and shares one read across layout, page and metadata', async () => {
    let releaseCard: (value: typeof card) => void = () => undefined;
    mocks.card.mockReturnValue(
      new Promise((resolve) => {
        releaseCard = resolve;
      }),
    );
    const layout = CandidateCardLayout({ children: null, ...params() });
    await vi.waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(1));
    expect(mocks.card).toHaveBeenCalledTimes(1);
    releaseCard(card);
    await layout;
    await CandidateCardPage(params());
    await generateMetadata(params());
    expect(mocks.card).toHaveBeenCalledTimes(1);
    expect(mocks.history).toHaveBeenCalledTimes(1);
    expect(mocks.history).toHaveBeenCalledWith(expect.anything(), ID, {
      filter: 'all',
    });
  });

  it('shares the read between differently cased ids', async () => {
    await CandidateCardLayout({ children: null, ...params(ID.toUpperCase()) });
    await CandidateCardPage(params(ID));
    expect(mocks.card).toHaveBeenCalledTimes(1);
  });

  it('sends a withheld read to the 2FA step-up with a clean card address', async () => {
    mocks.card.mockRejectedValue(new UnauthenticatedError('MFA_REQUIRED'));
    await expect(
      CandidateCardLayout({ children: null, ...params() }),
    ).rejects.toThrow(
      `redirect:/mfa/verify?next=${encodeURIComponent(`/candidates/${ID}`)}`,
    );
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('strips q, app and fragments from a card return address in the list layout step-up', async () => {
    mocks.granted = false;
    mocks.path.value = `/candidates/${ID}?q=secret.person&app=${OTHER}#frag`;
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      `redirect:/mfa/verify?next=${encodeURIComponent(`/candidates/${ID}`)}`,
    );
  });

  it('strips the query from a card address before the sign-in return and leaves other addresses alone', async () => {
    const { requireSession } = await vi.importActual<{
      requireSession: () => Promise<unknown>;
    }>('@/app/(app)/_lib/session');
    const returned: unknown[] = [];
    for (const path of [
      `/candidates/${ID}?q=secret.person&app=${OTHER}`,
      '/candidates?stage=OFFER',
      '/vacancies?x=1',
    ]) {
      for (const store of mocks.caches) store.clear();
      mocks.path.value = path;
      await requireSession();
      returned.push(mocks.guard.mock.calls.at(-1)?.[0]?.next);
    }
    expect(returned).toEqual([
      `/candidates/${ID}`,
      '/candidates?stage=OFFER',
      '/vacancies?x=1',
    ]);
  });

  it('reduces only a strict card address and leaves everything else alone', () => {
    expect(candidateCardReturnPath(`/candidates/${ID}`)).toBe(
      `/candidates/${ID}`,
    );
    expect(
      candidateCardReturnPath(`/candidates/${ID.toUpperCase()}/?q=x&app=y#f`),
    ).toBe(`/candidates/${ID}`);
    for (const value of [
      '/candidates',
      '/candidates?q=x',
      '/candidates/abc?q=1',
      `/candidates/${ID}/edit`,
      `//evil.example/candidates/${ID}`,
      `/vacancies/${ID}`,
    ])
      expect(candidateCardReturnPath(value)).toBeNull();
  });

  it('renders hydrated card, history and profile through layout, provider and view with zero client fetch', async () => {
    const page = await decide();
    const tree = await CandidatesLayout({ children: page });
    const client = makeQueryClient(null);
    render(createElement(QueryClientProvider, { client }, tree));
    await screen.findByRole('heading', { level: 1, name: NAME });
    await waitFor(() =>
      expect(document.querySelectorAll('[data-event-id]')).toHaveLength(1),
    );
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.candidates.card.tabs.profile,
      }),
    ).toBeTruthy();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    client.clear();
  });

  it.each([
    ['offers «Редагувати» when the server lets the caller edit', { id: ID }, 1],
    ['offers no edit entry otherwise', null, 0],
  ] as const)('%s [STORY-CAND-01-2]', async (_label, editable, links) => {
    mocks.editable.mockResolvedValue(editable);
    const page = await decide();
    const tree = await CandidatesLayout({ children: page });
    const client = makeQueryClient(null);
    render(createElement(QueryClientProvider, { client }, tree));
    await screen.findByRole('heading', { level: 1, name: NAME });
    const found = document.querySelectorAll(`a[href="/candidates/${ID}/edit"]`);
    expect(found).toHaveLength(links);
    client.clear();
  });
});
