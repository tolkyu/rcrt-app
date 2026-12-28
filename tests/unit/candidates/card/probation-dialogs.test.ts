import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import { application, id, json, problem } from './offer-harness';
import { action, copy, mount, running, view } from './probation-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates/1',
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-27T22:30:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const errors = messages.applications.pipeline.error;
const both = [action('confirmFirstDay'), action('noShow')];
const ready = view({ actions: both });

async function open(name: string, options: Parameters<typeof mount>[0] = {}) {
  const card = mount({ data: ready, ...options });
  const opener = await screen.findByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  return { ...card, opener, dialog };
}
const confirm = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
const dateField = () =>
  screen.getByLabelText(new RegExp(copy.fields.firstDay)) as HTMLInputElement;
const first = copy.actions.confirmFirstDay;
const noShow = copy.actions.noShow;

describe('first day dialog [PROB-01]', () => {
  it('prefills the planned day, shows the end and sends the body', async () => {
    const card = await open(first);
    expect(dateField().value).toBe('2026-11-20');
    expect(dateField().max).toBe('2026-12-28');
    expect(card.dialog.textContent).toContain('Випробування до 18.01.2027');
    expect(card.dialog.textContent).toContain('60');
    confirm(card.dialog, first);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]).toMatchObject({
      method: 'POST',
      path: `/api/v1/applications/${id}/first-day`,
      body: { expectedVersion: 4, startDate: '2026-11-20' },
    });
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('prefills today in Kyiv when the planned day is later', async () => {
    await open(first, {
      data: view({ actions: both, plannedFirstDay: '2027-01-10' }),
    });
    expect(dateField().value).toBe('2026-12-28');
  });

  it('warns about taken places', async () => {
    const card = await open(first, {
      data: view({ actions: both, placesTaken: true }),
    });
    expect(within(card.dialog).getByText(copy.placesTaken)).toBeTruthy();
  });

  it.each([
    ['', messages.applications.offer.errors.startDateRequired],
    ['2026-12-29', copy.errors.dateInFuture],
  ])('refuses the date «%s» without a request', async (value, text) => {
    const card = await open(first);
    fireEvent.change(dateField(), { target: { value } });
    confirm(card.dialog, first);
    expect(within(card.dialog).getByText(text)).toBeTruthy();
    expect(dateField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(dateField());
    expect(card.sent).toEqual([]);
  });

  it.each([
    ['DATE_IN_FUTURE', copy.errors.dateInFuture],
    [
      'DATE_BEFORE_ACCEPTANCE',
      messages.applications.offer.errors.beforeAcceptance,
    ],
  ])('puts %s on the date field', async (code, text) => {
    const card = await open(first, {
      write: () => problem(400, code, [{ path: 'body.startDate', code }]),
    });
    confirm(card.dialog, first);
    expect(await within(card.dialog).findByText(text)).toBeTruthy();
    expect(document.activeElement).toBe(dateField());
  });
});

describe('no-show dialog [PROB-01]', () => {
  it.each([
    ['', { expectedVersion: 4 }],
    ['  Не прийшов  ', { expectedVersion: 4, comment: 'Не прийшов' }],
  ])('sends the comment «%s»', async (text, body) => {
    const card = await open(noShow);
    expect(card.dialog.textContent).toContain(copy.noShowConsequence);
    fireEvent.change(within(card.dialog).getByRole('textbox'), {
      target: { value: text },
    });
    confirm(card.dialog, noShow);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]?.path).toBe(
      `/api/v1/applications/${id}/first-day/no-show`,
    );
    expect(card.sent[0]?.body).toEqual(body);
  });

  it('returns focus to the opener on cancel', async () => {
    const card = await open(noShow);
    confirm(card.dialog, messages.common.cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(card.opener);
  });
});

describe('probation write refusals', () => {
  it.each([
    [409, 'STALE_STATE', errors.stale],
    [409, 'INVALID_TRANSITION', errors.stale],
    [409, 'OFFER_NOT_ACCEPTED', errors.stale],
    [409, 'FIRST_DAY_NOT_REACHED', errors.stale],
    [409, 'VACANCY_ON_HOLD', errors.onHold],
    [409, 'VACANCY_NOT_OPEN', errors.notOpen],
    [409, 'IDEMPOTENCY_KEY_REUSED', errors.keyConflict],
    [403, 'FORBIDDEN', errors.forbidden],
    [404, 'NOT_FOUND', errors.gone],
    [429, 'RATE_LIMITED', errors.rateLimited],
    [500, 'INTERNAL', errors.failed],
  ])('%i %s', async (status, code, text) => {
    const card = await open(noShow, { write: () => problem(status, code) });
    confirm(card.dialog, noShow);
    expect((await within(card.dialog).findByRole('alert')).textContent).toBe(
      text,
    );
  });

  it('reports a network failure', async () => {
    const card = await open(noShow, {
      write: () => Promise.reject(new TypeError('offline')),
    });
    confirm(card.dialog, noShow);
    expect((await within(card.dialog).findByRole('alert')).textContent).toBe(
      errors.network,
    );
  });

  it.each([429, 500])('keeps the key on a retry after %i', async (status) => {
    let calls = 0;
    const card = await open(first, {
      write: () =>
        ++calls === 1 ? problem(status, 'INTERNAL') : json(application),
    });
    confirm(card.dialog, first);
    await within(card.dialog).findByRole('alert');
    confirm(card.dialog, first);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]?.key).toBeTruthy();
    expect(card.sent[1]?.key).toBe(card.sent[0]?.key);
  });

  it('adopts the fresh version after a stale state', async () => {
    let calls = 0;
    let serve = () => {};
    const card = await open(first, {
      write: () => {
        if (++calls > 1) return json(application);
        serve();
        return problem(409, 'STALE_STATE');
      },
    });
    serve = () => card.serve(view({ actions: both, applicationVersion: 9 }));
    confirm(card.dialog, first);
    await within(card.dialog).findByRole('alert');
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: first })
          .getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    confirm(card.dialog, first);
    await waitFor(() => expect(card.sent).toHaveLength(2));
    expect(card.sent[1]?.body.expectedVersion).toBe(9);
    expect(card.sent[1]?.key).not.toBe(card.sent[0]?.key);
  });

  it('blocks the confirm when the action is gone', async () => {
    let serve = () => {};
    const card = await open(first, {
      write: () => {
        serve();
        return problem(409, 'STALE_STATE');
      },
    });
    serve = () =>
      card.serve(view({ probation: running(), plannedFirstDay: null }));
    confirm(card.dialog, first);
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: first })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
    expect(within(card.dialog).getByRole('alert').textContent).toBe(
      errors.stale,
    );
  });

  it('refreshes the card, board, list, vacancy and task caches', async () => {
    const card = await open(noShow);
    const invalidate = vi.spyOn(card.client, 'invalidateQueries');
    confirm(card.dialog, noShow);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        queryKeys.candidate(id),
        queryKeys.candidatesAll(),
        queryKeys.applicationsAll(),
        queryKeys.vacancyApplicationsAll(id),
        queryKeys.vacancy(id),
        queryKeys.tasksMe(),
      ]),
    );
  });

  it('sends one request for a double press', async () => {
    const card = await open(noShow, {
      write: () => new Promise<Response>(() => undefined),
    });
    confirm(card.dialog, noShow);
    confirm(card.dialog, noShow);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    expect(card.sent[0]?.method).toBe('POST');
  });
});
