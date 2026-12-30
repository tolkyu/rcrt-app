import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prefetchApplicationBonus } from '@/app/(app)/candidates/[candidateId]/_lib/application-bonus';
import { MAX_SELECTABLE_APPLICATIONS } from '@/lib/candidate-card-view';
import { queryKeys } from '@/lib/query-keys';
import type { RequestContext } from '@/server/context/request-context';
import { NotFoundError } from '@/server/http/errors';
import { getApplicationBonus } from '@/server/services/bonus-parts';
import { contextFor, roleContext } from '../authz/fixtures';
vi.mock('server-only', () => ({}));
vi.mock('@/server/services/bonus-parts', () => ({
  getApplicationBonus: vi.fn(),
}));
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }));
vi.mock('@/server/observability/logger', () => ({
  logger: { warn: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));
const candidate = '11111111-1111-4111-8111-111111111111';
const first = '22222222-2222-4222-8222-222222222222';
const second = '33333333-3333-4333-8333-333333333333';
const card = {
  id: candidate,
  applications: [
    { id: first, version: 1 },
    { id: second, version: 2 },
  ],
};
const bonus = {
  terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
  parts: [],
};
const ctx = (auth: RequestContext['auth']) => ({ auth }) as RequestContext;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getApplicationBonus).mockResolvedValue({
    terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
    parts: [],
  });
});
describe('application bonus prefetch isolation [BONUS-14]', () => {
  it.each(['ADMIN', 'HEAD_RECRUITER', 'RECRUITER'] as const)(
    'prefetches only the selected visible application for %s',
    async (role) => {
      const client = new QueryClient();
      await prefetchApplicationBonus(
        ctx(roleContext(role)),
        client,
        card,
        second,
      );
      expect(getApplicationBonus).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        second,
      );
      expect(
        client.getQueryData(queryKeys.candidateBonus(candidate, second, 2)),
      ).toEqual(bonus);
      expect(client.getQueryCache().getAll()).toHaveLength(1);
      client.clear();
    },
  );
  it.each(['TEAM_LEAD', 'HR', 'HEAD_HR', 'FINANCE'] as const)(
    'never calls the service or hydrates money for %s',
    async (role) => {
      const client = new QueryClient();
      await prefetchApplicationBonus(ctx(roleContext(role)), client, card);
      expect(getApplicationBonus).not.toHaveBeenCalled();
      expect(client.getQueryCache().getAll()).toHaveLength(0);
    },
  );
  it('also suppresses Finance combined with Admin', async () => {
    const client = new QueryClient();
    const auth = contextFor([
      { role: 'ADMIN', verticalId: null },
      { role: 'FINANCE', verticalId: null },
    ]);
    await prefetchApplicationBonus(ctx(auth), client, card);
    expect(getApplicationBonus).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
  it.each([['unknown'], [second, first]])(
    'falls back to the first visible application for invalid request %j',
    async (...requested) => {
      const client = new QueryClient();
      await prefetchApplicationBonus(
        ctx(roleContext('ADMIN')),
        client,
        card,
        requested.flat(),
      );
      expect(getApplicationBonus).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        first,
      );
    },
  );
  it('does not hydrate a scoped service denial', async () => {
    vi.mocked(getApplicationBonus).mockRejectedValue(new NotFoundError());
    const client = new QueryClient();
    await prefetchApplicationBonus(
      ctx(roleContext('RECRUITER')),
      client,
      card,
      second,
    );
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
  it('does not prefetch when there is no visible application', async () => {
    const client = new QueryClient();
    await prefetchApplicationBonus(
      ctx(roleContext('ADMIN')),
      client,
      { id: candidate, applications: [] },
      second,
    );
    expect(getApplicationBonus).not.toHaveBeenCalled();
  });
  it('never prefetches a requested application outside the selector cap', async () => {
    const applications = Array.from(
      { length: MAX_SELECTABLE_APPLICATIONS + 1 },
      (_, index) => ({
        id: `44444444-4444-4444-8444-${String(index + 1).padStart(12, '0')}`,
        version: 1,
      }),
    );
    const client = new QueryClient();
    await prefetchApplicationBonus(
      ctx(roleContext('ADMIN')),
      client,
      { id: candidate, applications },
      applications.at(-1)?.id,
    );
    expect(getApplicationBonus).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      applications[0]?.id,
    );
  });
});
