import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VacancyPoolAction } from '@/components/vacancies/vacancy-pool-action';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import { ID, mountTeam, vacancy } from '../../support/team-harness';

vi.mock('@/components/vacancies/vacancy-pool-dialog', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('pool picker when its chunk cannot load [STORY-CAND-03-3]', () => {
  it('tells the user, sends nothing and keeps the action usable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchSpy);
    const { queryClient } = mountTeam(
      createElement(VacancyPoolAction, { id: ID }),
    );
    queryClient.setQueryData(
      queryKeys.vacancy(ID),
      vacancy({ canProposeFromPool: true }),
    );
    const action = await screen.findByRole('button', {
      name: messages.vacancies.actions.proposeFromPool,
    });
    await userEvent.click(action);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        messages.vacancies.team.loadFailed,
        expect.anything(),
      ),
    );
    expect(
      fetchSpy.mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toEqual([]);
    expect(
      screen.getByRole('button', {
        name: messages.vacancies.actions.proposeFromPool,
      }),
    ).toBeTruthy();
  });
});
