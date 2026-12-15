import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CandidateCreateBody } from '@/lib/candidate-form-parse';
import { createCandidate, updateCandidate } from '@/lib/candidate-form-send';
import { queryKeys } from '@/lib/query-keys';

const ID = '11111111-1111-4111-8111-111111111111';
const VACANCY = '22222222-2222-4222-8222-222222222222';

vi.mock('@/lib/api-client', () => ({
  apiRequest: vi.fn(() => Promise.resolve({ id: ID, fullName: 'Олена' })),
}));

const KEYS = {
  list: queryKeys.candidatesAll(),
  search: queryKeys.globalSearch('hash'),
  card: queryKeys.candidate(ID),
  rows: [...queryKeys.vacancyApplicationsAll(VACANCY), 'ACTIVE'],
  vacancy: queryKeys.vacancy(VACANCY),
};

const seeded = () => {
  const client = new QueryClient();
  for (const key of Object.values(KEYS)) client.setQueryData(key, {});
  return client;
};

const invalidated = (client: QueryClient) =>
  Object.entries(KEYS)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);

afterEach(() => vi.clearAllMocks());

describe('a saved candidate name reaches every screen that shows it', () => {
  it('after an edit: card, lists, global search and vacancy rows', async () => {
    const client = seeded();
    await updateCandidate(client, ID, { expectedVersion: 1 });
    expect(invalidated(client)).toEqual(['list', 'search', 'card', 'rows']);
  });

  it('after a create: lists and global search', async () => {
    const client = seeded();
    await createCandidate(client, {} as CandidateCreateBody, 'key');
    expect(invalidated(client)).toEqual(['list', 'search']);
  });
});
