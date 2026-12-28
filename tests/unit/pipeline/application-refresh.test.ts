import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { outdatedCards } from '@/lib/card-outdated';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { cloneSuggestionQueries, queryKeys } from '@/lib/query-keys';

it('invalidates the tasks, the application lists and the application details', () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  refreshApplicationCaches(client, 'candidate', 'vacancy');
  for (const queryKey of [
    queryKeys.tasksMe(),
    queryKeys.positionsAll(),
    queryKeys.applicationsAll(),
    queryKeys.applicationAll(),
    queryKeys.calendarAll(),
    queryKeys.cancellationTextsAll(),
  ])
    expect(invalidate).toHaveBeenCalledWith({ queryKey });
  expect(invalidate).toHaveBeenCalledWith(cloneSuggestionQueries);
});

it('keeps a card outdated until a server read succeeds [PIPE-02, D196]', async () => {
  const client = new QueryClient();
  refreshApplicationCaches(client, 'candidate');
  client.setQueryData(queryKeys.candidate('candidate'), {});
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  await expect(
    client.fetchQuery({
      ...candidateCardQuery('candidate'),
      retry: false,
      staleTime: 0,
    }),
  ).rejects.toThrow();
  expect(outdatedCards.has('candidate')).toBe(true);
  vi.unstubAllGlobals();
});
