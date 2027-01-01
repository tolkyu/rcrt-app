import { hydrate, QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadVacancyBonus } from '../../../app/(app)/vacancies/_lib/vacancy-bonus';
import { requireSession } from '../../../app/(app)/_lib/session';
import type { BonusViewer } from '@/lib/bonus-access';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyBonus } from '@/lib/schemas/bonus';
import type { RequestContext } from '@/server/context/request-context';
import { NotFoundError } from '@/server/http/errors';
import { getVacancyBonus } from '@/server/services/vacancy-bonus';
import { roleContext } from '../authz/fixtures';

vi.mock('server-only', () => ({}));
vi.mock('../../../app/(app)/_lib/session', () => ({ requireSession: vi.fn() }));
vi.mock('@/server/services/vacancy-bonus', () => ({
  getVacancyBonus: vi.fn(),
}));
vi.mock('@/server/observability/logger', () => ({
  logger: { warn: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));

const viewer = (role: Parameters<typeof roleContext>[0]): BonusViewer => {
  const { userId, grants } = roleContext(role);
  return {
    userId,
    grants: [...grants].flatMap(([permission, list]) =>
      list.map(({ scope, verticalIds }) => ({
        permission,
        scope: scope.kind,
        stage: null,
        verticalIds: verticalIds === 'ALL' ? null : [...verticalIds],
      })),
    ),
  };
};
const VERTICAL =
  roleContext('HEAD_RECRUITER').grants.get('bonus.amount.read')![0]!
    .verticalIds;
const vacancy = {
  id: '33333333-3333-4333-8333-333333333333',
  vertical: { id: (VERTICAL as readonly string[])[0]! },
  position: { id: '44444444-4444-4444-8444-444444444444' },
  recruiters: [],
};
const bonus: VacancyBonus = {
  terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
  source: 'POSITION',
};
const key = queryKeys.vacancyBonus(vacancy.id, vacancy.position.id);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireSession).mockResolvedValue({} as RequestContext);
  vi.mocked(getVacancyBonus).mockResolvedValue(bonus);
});

describe('vacancy bonus prefetch [BONUS-16, D317]', () => {
  it.each(['ADMIN', 'HEAD_RECRUITER'] as const)(
    'hydrates the bonus for %s under the vacancy and position key',
    async (role) => {
      const state = await loadVacancyBonus(viewer(role), vacancy);
      const client = new QueryClient();
      hydrate(client, state!);
      expect(client.getQueryData(key)).toEqual(bonus);
      client.clear();
    },
  );

  it('hydrates for a recruiter assigned to the vacancy', async () => {
    const assigned = viewer('RECRUITER');
    const state = await loadVacancyBonus(assigned, {
      ...vacancy,
      recruiters: [{ id: assigned.userId }],
    });
    expect(state?.queries.map((query) => query.queryKey)).toEqual([key]);
  });

  it('returns nothing when the service refuses', async () => {
    vi.mocked(getVacancyBonus).mockRejectedValue(new NotFoundError());
    expect(await loadVacancyBonus(viewer('ADMIN'), vacancy)).toBeUndefined();
  });

  it.each(['TEAM_LEAD', 'HR', 'RECRUITER'] as const)(
    'makes no service call and dehydrates no amount for %s without the right',
    async (role) => {
      expect(await loadVacancyBonus(viewer(role), vacancy)).toBeUndefined();
      expect(getVacancyBonus).not.toHaveBeenCalled();
    },
  );
});
