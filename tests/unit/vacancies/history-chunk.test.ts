import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VacancyHistorySection } from '@/components/vacancies/vacancy-history-section';
import messages from '@/messages/uk.json';

vi.mock('@/components/vacancies/vacancy-history', () => {
  throw new Error('chunk failed');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('vacancy history chunk [STORY-VAC-04-5]', () => {
  it('keeps the titled section and says so when the code cannot load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(VacancyHistorySection, {
          id: '00000000-0000-4000-8000-000000000001',
          grants: [],
        }),
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      messages.vacancies.history.chunkFailed,
    );
    expect(
      screen.getByRole('region', { name: messages.vacancies.history.title }),
    ).toBeTruthy();
  });
});
