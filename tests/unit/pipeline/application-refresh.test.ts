import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { queryKeys } from '@/lib/query-keys';

it('invalidates the tasks, the application lists and the application details', () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  refreshApplicationCaches(client, 'candidate', 'vacancy');
  for (const queryKey of [
    queryKeys.tasksMe(),
    queryKeys.applicationsAll(),
    queryKeys.applicationAll(),
    queryKeys.calendarAll(),
    queryKeys.cancellationTextsAll(),
  ])
    expect(invalidate).toHaveBeenCalledWith({ queryKey });
});
