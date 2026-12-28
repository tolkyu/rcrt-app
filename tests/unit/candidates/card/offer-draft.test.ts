import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import {
  application,
  copy,
  id,
  json,
  mount,
  offerId,
  problem,
  terms,
  version,
  view,
} from './offer-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const creatable = view({
  state: 'NONE',
  versions: [],
  actions: ['CREATE'],
  defaults: { probationDays: 75 },
});
const editable = view({ actions: ['EDIT'] });

async function openDialog(name: string) {
  fireEvent.click((await screen.findAllByRole('button', { name }))[0]!);
  return screen.findByRole('dialog', {}, { timeout: 5000 });
}
const field = (dialog: HTMLElement, label: string) =>
  within(dialog).getByRole('textbox', {
    name: new RegExp(`^${label}`),
  }) as HTMLInputElement;
const startField = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLInputElement>('input[type="date"]')!;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const save = (dialog: HTMLElement) =>
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: messages.candidates.edit.submit,
    }),
  );
function fill(dialog: HTMLElement) {
  type(field(dialog, copy.fields.amount), '3 000');
  type(startField(dialog), '2099-04-01');
}

describe('offer draft dialog [OFFER-01, OFFER-04]', () => {
  it('creates version 1 with the vacancy probation length', async () => {
    const card = mount({ data: creatable });
    const dialog = await openDialog(copy.actions.CREATE);
    const probation = field(dialog, copy.fields.probationDays);
    expect(probation.value).toBe('75');
    expect(probation.readOnly).toBe(true);
    fill(dialog);
    save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent).toHaveLength(1);
    expect(card.sent[0]).toMatchObject({
      method: 'POST',
      path: `/api/v1/applications/${id}/offer/versions`,
      body: {
        expectedVersion: 4,
        terms: {
          amountMinor: '300000',
          currency: 'USD',
          grossNet: 'GROSS',
          period: 'MONTH',
          startDate: '2099-04-01',
          probationDays: 75,
          additionalTerms: null,
        },
      },
    });
    expect(card.sent[0]!.key).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('edits the draft from its terms with an editable probation for the right holder', async () => {
    const card = mount({ data: editable, canSetProbation: true });
    const dialog = await openDialog(copy.actions.EDIT);
    expect(field(dialog, copy.fields.amount).value).toBe('2\u00a0500');
    const probation = field(dialog, copy.fields.probationDays);
    expect(probation.readOnly).toBe(false);
    type(probation, '90');
    save(dialog);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    expect(card.sent[0]).toMatchObject({
      method: 'PATCH',
      path: `/api/v1/applications/${id}/offer/draft`,
      body: { offerId, terms: { ...terms, probationDays: 90 } },
    });
  });

  it('fills a new version from the last one', async () => {
    const card = mount({
      data: view({
        state: 'DECLINED',
        versions: [version({ state: 'DECLINED' })],
        actions: ['NEW_VERSION'],
      }),
    });
    const dialog = await openDialog(copy.actions.NEW_VERSION);
    expect(field(dialog, copy.fields.additionalTerms).value).toBe(
      terms.additionalTerms,
    );
    save(dialog);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    expect(card.sent[0]).toMatchObject({ method: 'POST', body: { terms } });
  });

  it('shows every field error, focuses the first and sends nothing', async () => {
    const card = mount({ data: creatable, canSetProbation: true });
    const dialog = await openDialog(copy.actions.CREATE);
    type(field(dialog, copy.fields.amount), '0');
    type(field(dialog, copy.fields.probationDays), '29');
    type(field(dialog, copy.fields.additionalTerms), 'а\n'.repeat(40) + 'а');
    save(dialog);
    expect(dialog.textContent).toContain(copy.errors.amountRequired);
    expect(dialog.textContent).toContain(copy.errors.startDateRequired);
    expect(dialog.textContent).toContain(copy.errors.probationRange);
    expect(dialog.textContent).toContain('Не більше 40 рядків.');
    expect(dialog.textContent).toContain('Рядків: 41 із 40');
    expect(document.activeElement).toBe(field(dialog, copy.fields.amount));
    expect(field(dialog, copy.fields.amount).getAttribute('aria-invalid')).toBe(
      'true',
    );
    type(field(dialog, copy.fields.amount), '10');
    type(startField(dialog), '2020-01-01');
    save(dialog);
    expect(dialog.textContent).toContain(copy.errors.startDatePast);
    expect(document.activeElement).toBe(startField(dialog));
    expect(card.sent).toEqual([]);
  });

  it('warns about a salary outside the range before saving, in the same currency only', async () => {
    mount({
      data: creatable,
      range: { min: '100000', max: '200000', currency: 'USD' },
    });
    const dialog = await openDialog(copy.actions.CREATE);
    const warning = () =>
      within(dialog).queryByText(copy.warnings.SALARY_OUTSIDE_RANGE);
    type(field(dialog, copy.fields.amount), '1 500');
    expect(warning()).toBeNull();
    type(field(dialog, copy.fields.amount), '2 500');
    expect(warning()).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole('radio', { name: copy.period.YEAR }),
    );
    type(field(dialog, copy.fields.amount), '18 000');
    expect(warning()).toBeNull();
    type(field(dialog, copy.fields.amount), '30 000');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'EUR' }));
    expect(warning()).toBeNull();
  });

  it('sends one request on a double press', async () => {
    const card = mount({
      data: creatable,
      write: () => new Promise<Response>(() => undefined),
    });
    const dialog = await openDialog(copy.actions.CREATE);
    fill(dialog);
    save(dialog);
    save(dialog);
    await waitFor(() => expect(card.sent).toHaveLength(1));
  });

  it('keeps the typed text on a conflict and saves against the fresh version', async () => {
    let attempts = 0;
    const card = mount({
      data: editable,
      write: () =>
        ++attempts === 1 ? problem(409, 'STALE_STATE') : json(application),
    });
    const dialog = await openDialog(copy.actions.EDIT);
    type(field(dialog, copy.fields.additionalTerms), 'Мій текст');
    card.serve(
      view({
        actions: ['EDIT'],
        applicationVersion: 9,
        versions: [version({ terms: { ...terms, amountMinor: '410000' } })],
      }),
    );
    save(dialog);
    expect(
      await within(dialog).findByText(
        messages.applications.pipeline.error.stale,
      ),
    ).toBeTruthy();
    expect(field(dialog, copy.fields.additionalTerms).value).toBe('Мій текст');
    await waitFor(() =>
      expect(
        card.client.getQueryData<{ applicationVersion: number }>(
          queryKeys.candidateOffer(id, id),
        )?.applicationVersion,
      ).toBe(9),
    );
    await waitFor(() =>
      expect(field(dialog, copy.fields.amount).value).toBe('4\u00a0100'),
    );
    save(dialog);
    await waitFor(() => expect(card.sent).toHaveLength(2));
    expect(card.sent[1]!.body).toMatchObject({
      expectedVersion: 9,
      terms: { amountMinor: '410000', additionalTerms: 'Мій текст' },
    });
    expect(card.sent[1]!.key).not.toBe(card.sent[0]!.key);
  });

  it('reuses the key after a lost connection and keeps the values', async () => {
    let attempts = 0;
    const card = mount({
      data: creatable,
      write: () => {
        if (++attempts === 1) throw new TypeError('offline');
        return json(application);
      },
    });
    const dialog = await openDialog(copy.actions.CREATE);
    fill(dialog);
    save(dialog);
    expect(
      await within(dialog).findByText(
        messages.applications.pipeline.error.network,
      ),
    ).toBeTruthy();
    expect(field(dialog, copy.fields.amount).value).toBe('3 000');
    save(dialog);
    await waitFor(() => expect(card.sent).toHaveLength(2));
    expect(card.sent[1]!.key).toBe(card.sent[0]!.key);
  });

  it('keeps typed text after closing by mistake and drops it after saving', async () => {
    const card = mount({ data: editable });
    let dialog = await openDialog(copy.actions.EDIT);
    type(field(dialog, copy.fields.additionalTerms), 'Не загубіть');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    dialog = await openDialog(copy.actions.EDIT);
    expect(field(dialog, copy.fields.additionalTerms).value).toBe(
      'Не загубіть',
    );
    save(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      card.client.getQueryData(queryKeys.offerDraft(id, id, 'EDIT')),
    ).toBeUndefined();
  });

  it.each([
    ['amountMinor', 'positive', copy.fields.amount, copy.errors.amountRequired],
    [
      'probationDays',
      'probation_range',
      copy.fields.probationDays,
      copy.errors.probationRange,
    ],
    [
      'additionalTerms',
      'unsupported_char',
      copy.fields.additionalTerms,
      messages.common.invalidChars,
    ],
    [
      'additionalTerms',
      'too_many_lines',
      copy.fields.additionalTerms,
      'Не більше 40 рядків.',
    ],
  ])(
    'puts the server error %s/%s on its field',
    async (path, code, label, text) => {
      mount({
        data: editable,
        canSetProbation: true,
        write: () =>
          problem(400, 'VALIDATION_FAILED', [
            { path: `body.terms.${path}`, code },
          ]),
      });
      const dialog = await openDialog(copy.actions.EDIT);
      save(dialog);
      expect(await within(dialog).findByText(text)).toBeTruthy();
      expect(document.activeElement).toBe(field(dialog, label));
    },
  );

  it.each([
    [
      400,
      'VALIDATION_FAILED',
      'nothing_changed',
      messages.vacancies.contentEdit.saveNoChanges,
    ],
    [403, 'FORBIDDEN', null, messages.applications.pipeline.error.forbidden],
    [404, 'NOT_FOUND', null, messages.applications.pipeline.error.gone],
    [
      409,
      'VACANCY_NOT_OPEN',
      null,
      messages.applications.pipeline.error.notOpen,
    ],
    [
      409,
      'IDEMPOTENCY_KEY_REUSED',
      null,
      messages.applications.pipeline.error.keyConflict,
    ],
    [
      429,
      'RATE_LIMITED',
      null,
      messages.applications.pipeline.error.rateLimited,
    ],
    [500, 'INTERNAL', null, messages.applications.pipeline.error.failed],
  ])('explains %i %s', async (status, code, fieldCode, text) => {
    mount({
      data: editable,
      write: () =>
        problem(
          status,
          code,
          fieldCode ? [{ path: 'body.terms', code: fieldCode }] : [],
        ),
    });
    const dialog = await openDialog(copy.actions.EDIT);
    save(dialog);
    expect(await within(dialog).findByText(text)).toBeTruthy();
    expect(field(dialog, copy.fields.amount).value).toBe('2\u00a0500');
  });

  it('blocks saving when the action is no longer available', async () => {
    const card = mount({ data: creatable });
    const dialog = await openDialog(copy.actions.CREATE);
    fill(dialog);
    card.serve(view({ actions: ['EDIT'] }));
    await card.client.invalidateQueries({
      queryKey: queryKeys.candidateOffer(id, id),
    });
    expect(
      await within(dialog).findByText(
        messages.applications.pipeline.error.stale,
      ),
    ).toBeTruthy();
    save(dialog);
    expect(card.sent).toEqual([]);
    expect(field(dialog, copy.fields.amount).value).toBe('3 000');
  });
});
