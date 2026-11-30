// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import * as feedback from '@/components/vacancies/form-feedback';
import type { FieldSummary } from '@/components/vacancies/use-field-summary';
import { VacancyFormSummary } from '@/components/vacancies/vacancy-form-summary';
import messages from '../../../messages/uk.json' with { type: 'json' };

afterEach(cleanup);

const summary = (count: number): FieldSummary => ({
  count,
  attempt: 1,
  fields: count > 0 ? ['title'] : [],
});

const show = (value: FieldSummary, loaded: typeof feedback | null) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages: { form: messages.form, vacancyForm: messages.vacancyForm },
      children: createElement(VacancyFormSummary, {
        summary: value,
        feedback: loaded,
      }),
    }),
  );

describe('VacancyFormSummary [PERF-04, S3.6]', () => {
  it('renders nothing without an error, with or without the chunk', () => {
    show(summary(0), null);
    show(summary(0), feedback);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces the count without the feedback chunk', () => {
    show(summary(1), null);
    expect(screen.getByRole('alert').textContent).toBe('Виправте 1 поле');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows the linked summary once the chunk is there', () => {
    show(summary(1), feedback);
    expect(screen.getByRole('alert').textContent).toBe('Виправте 1 поле');
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '#vacancy-form-title',
    );
  });
});
