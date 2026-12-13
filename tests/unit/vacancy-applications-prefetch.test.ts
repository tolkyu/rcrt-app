import { hydrate, QueryClient } from '@tanstack/react-query';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { redirect, notFound } from 'next/navigation';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { loadVacancyApplications } from '../../app/(app)/vacancies/_lib/vacancy-applications';
import { requireSession } from '../../app/(app)/_lib/session';
import {
  getVacancyStageCounts,
  listVacancyApplicationPage,
} from '@/server/services/vacancy-application';
import {
  NotFoundError,
  UnauthenticatedError,
  ForbiddenError,
} from '@/server/http/errors';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';
import { queryKeys } from '@/lib/query-keys';
import { roleContext } from './authz/fixtures';
import { fixedClock } from '@/server/domain/clock';
import type { RequestContext } from '@/server/context/request-context';

vi.mock('../../app/(app)/_lib/session', () => ({ requireSession: vi.fn() }));
vi.mock('@/server/services/vacancy-application', () => ({
  getVacancyStageCounts: vi.fn(),
  listVacancyApplicationPage: vi.fn(),
}));
vi.mock('@/server/observability/logger', () => ({
  logger: { error: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));
const id = 'abcdefab-1111-4111-8111-111111111111';
const client = postgres('postgres://unused:unused@127.0.0.1:1/unused');
const ctx: RequestContext = {
  db: drizzle(client),
  auth: roleContext('ADMIN'),
  clock: fixedClock(new Date('2026-12-12T12:00:00Z')),
  requestId: id,
  ip: null,
  userAgent: null,
  mutationId: null,
  identity: { authUserId: id, sessionId: id, aal: 'aal2' },
};
const counts = {
  stages: ACTIVE_APPLICATION_STAGES.map((stage) => ({ stage, count: 0 })),
  closed: 0,
};
const page = { items: [], nextCursor: null };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireSession).mockResolvedValue(ctx);
  vi.mocked(getVacancyStageCounts).mockResolvedValue(counts);
  vi.mocked(listVacancyApplicationPage).mockResolvedValue(page);
});
afterAll(() => client.end());
function controlFlow(run: () => never): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw Error('Expected Next control flow');
}

it('runs both reads in parallel after session, canonicalizes parent and returns serializable successful hydration', async () => {
  let pageStarted = false;
  vi.mocked(getVacancyStageCounts).mockImplementation(async () => {
    await Promise.resolve();
    expect(pageStarted).toBe(true);
    return counts;
  });
  vi.mocked(listVacancyApplicationPage).mockImplementation(async () => {
    pageStarted = true;
    return page;
  });
  const result = await loadVacancyApplications(id.toUpperCase(), 'closed');
  expect(result.kind).toBe('READY');
  expect(requireSession).toHaveBeenCalledTimes(1);
  expect(getVacancyStageCounts).toHaveBeenCalledWith(ctx, id);
  expect(listVacancyApplicationPage).toHaveBeenCalledWith(ctx, id, {
    state: 'closed',
  });
  if (result.kind !== 'READY') throw Error('Missing ready seed');
  const c = new QueryClient();
  hydrate(c, JSON.parse(JSON.stringify(result.hydration)));
  expect(c.getQueryData(queryKeys.vacancyStageCounts(id))).toEqual(counts);
  expect(c.getQueryData(queryKeys.vacancyApplications(id, 'closed'))).toEqual({
    pages: [page],
    pageParams: [null],
  });
  expect(
    c.getQueryData(queryKeys.vacancyApplications(id, 'active')),
  ).toBeUndefined();
  expect(result.hydration.queries).toHaveLength(2);
  c.clear();
});
it.each(['counts', 'page'])(
  'returns only unavailable on partial %s failure with no hydration/cache seed',
  async (part) => {
    if (part === 'counts')
      vi.mocked(getVacancyStageCounts).mockRejectedValue(
        new Error('unavailable'),
      );
    else
      vi.mocked(listVacancyApplicationPage).mockRejectedValue(
        new Error('unavailable'),
      );
    expect(await loadVacancyApplications(id, 'active')).toEqual({
      kind: 'UNAVAILABLE',
    });
    vi.mocked(getVacancyStageCounts).mockResolvedValue(counts);
    vi.mocked(listVacancyApplicationPage).mockResolvedValue(page);
    expect((await loadVacancyApplications(id, 'closed')).kind).toBe('READY');
  },
);
it.each([
  new NotFoundError(),
  new ForbiddenError(),
  new UnauthenticatedError('MFA_REQUIRED'),
  new UnauthenticatedError('SESSION_EXPIRED'),
])(
  'propagates denied %s even alongside an unavailable parallel read',
  async (error) => {
    vi.mocked(getVacancyStageCounts).mockRejectedValue(
      new Error('unavailable'),
    );
    vi.mocked(listVacancyApplicationPage).mockRejectedValue(error);
    await expect(loadVacancyApplications(id, 'active')).rejects.toBe(error);
  },
);
it.each([() => redirect('/login'), () => notFound()])(
  'preserves real Next control-flow exceptions',
  async (run) => {
    const error = controlFlow(run);
    vi.mocked(listVacancyApplicationPage).mockRejectedValue(error);
    await expect(loadVacancyApplications(id, 'active')).rejects.toBe(error);
  },
);
it('does no reads when session guard rejects and never carries hydration between sessions', async () => {
  const error = new UnauthenticatedError();
  vi.mocked(requireSession).mockRejectedValueOnce(error);
  await expect(loadVacancyApplications(id, 'active')).rejects.toBe(error);
  expect(getVacancyStageCounts).not.toHaveBeenCalled();
  expect(listVacancyApplicationPage).not.toHaveBeenCalled();
  const first = await loadVacancyApplications(id, 'active');
  vi.mocked(requireSession).mockResolvedValue({
    ...ctx,
    auth: roleContext('RECRUITER'),
  });
  const second = await loadVacancyApplications(id, 'closed');
  if (first.kind !== 'READY' || second.kind !== 'READY')
    throw Error('Missing seeds');
  expect(first.hydration).not.toBe(second.hydration);
  expect(second.hydration.queries.map((q) => q.queryKey)).not.toContainEqual(
    queryKeys.vacancyApplications(id, 'active'),
  );
});
it('refuses malformed service projection instead of hydrating partial fake counts', async () => {
  vi.mocked(getVacancyStageCounts).mockResolvedValue({ stages: [], closed: 0 });
  expect(await loadVacancyApplications(id, 'active')).toEqual({
    kind: 'UNAVAILABLE',
  });
});

it('preserves framework control flow ahead of a simultaneous domain denial', async () => {
  const error = controlFlow(() => redirect('/login'));
  vi.mocked(getVacancyStageCounts).mockRejectedValue(new NotFoundError());
  vi.mocked(listVacancyApplicationPage).mockRejectedValue(error);
  await expect(loadVacancyApplications(id, 'active')).rejects.toBe(error);
});
