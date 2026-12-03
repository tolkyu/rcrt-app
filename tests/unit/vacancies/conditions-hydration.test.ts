// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, expect, it, vi } from 'vitest';
import { VacancyConditionsBody } from '@/components/vacancies/vacancy-conditions-group';
import { emptyVacancyForm } from '@/lib/vacancy-form';
import messages from '@/messages/uk.json';

const state = vi.hoisted(() => ({ hydrated: false }));
vi.mock('@/lib/use-hydrated', () => ({
  useHydrated: () => state.hydrated,
}));
const ready = vi.fn<(value: boolean) => void>();

function Harness() {
  const form = useForm({ defaultValues: emptyVacancyForm('', false) });
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages,
    children: createElement(VacancyConditionsBody, {
      ...form,
      errors: {},
      fieldError: () => undefined,
      announce: false,
      pending: false,
      showProbation: false,
      normalizeSalary: undefined,
      fallback: createElement('p', null, messages.states.loading),
      onReadyChange: ready,
    }),
  });
}

afterEach(() => {
  cleanup();
  state.hydrated = false;
  ready.mockClear();
});

it('keeps loaded conditions inert until hydration, then reports readiness and unmount', async () => {
  const view = render(createElement(Harness));
  expect(view.container.textContent).toBe(messages.states.loading);
  expect(view.container.querySelector('input,button,select')).toBeNull();
  expect(ready).not.toHaveBeenCalled();

  state.hydrated = true;
  view.rerender(createElement(Harness));
  await waitFor(() => expect(ready).toHaveBeenLastCalledWith(true));
  expect(view.container.querySelector('#vacancy-form-location')).not.toBeNull();
  expect(view.container.textContent).not.toContain(messages.states.loading);

  view.unmount();
  expect(ready).toHaveBeenLastCalledWith(false);
});
