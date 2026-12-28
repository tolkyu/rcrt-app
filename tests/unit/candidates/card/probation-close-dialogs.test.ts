import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';
import { application, id, json, problem } from './offer-harness';
import { action, copy, mount, running, view } from './probation-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates/1',
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const errors = messages.applications.pipeline.error;
const required = messages.applications.offer.errors.commentRequired;
const ended =
  '«Не пройдено» можна внести лише до 29.01.2027 включно. Зверніться до адміністратора.';

const state = (
  patch: Partial<ReturnType<typeof action>> = {},
  probation = running(),
) =>
  view({
    probation,
    actions: [{ ...action('pass'), ...patch }, action('fail')],
  });

async function open(name: string, options: Parameters<typeof mount>[0] = {}) {
  const card = mount({ stage: 'PROBATION', data: state(), ...options });
  const opener = await screen.findByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  return { ...card, opener, dialog };
}
const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
const write = (dialog: HTMLElement, value: string) =>
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value } });
const choose = async (dialog: HTMLElement, name: string) =>
  fireEvent.click(await within(dialog).findByRole('radio', { name }));
const alertOf = async (dialog: HTMLElement) =>
  (await within(dialog).findByRole('alert')).textContent;
const early = copy.actions.passEarly;
const fail = copy.actions.fail;

describe('pass dialog [PROB-03]', () => {
  it('shows the date the server records and sends the pass', async () => {
    const card = await open(early);
    expect(card.dialog.textContent).toContain(copy.passConsequence);
    expect(card.dialog.textContent).toContain('05.12.2026');
    press(card.dialog, early);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]?.path).toBe(
      `/api/v1/applications/${id}/probation/pass`,
    );
    expect(card.sent[0]?.body).toEqual({ expectedVersion: 4 });
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('records the planned end after the term', async () => {
    const card = await open(copy.actions.pass, {
      data: state(
        {},
        running({
          progress: { day: 95, length: 90, daysLeft: 0, phase: 'OVERDUE' },
        }),
      ),
    });
    expect(card.dialog.textContent).toContain('29.01.2027');
  });

  it('requires a comment for an override', async () => {
    const card = await open(copy.actions.passOverride, {
      data: state({ commentRequired: true }),
    });
    press(card.dialog, copy.actions.passOverride);
    expect(within(card.dialog).getByText(required)).toBeTruthy();
    expect(card.sent).toEqual([]);
    write(card.dialog, ' Сильний результат ');
    press(card.dialog, copy.actions.passOverride);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    expect(card.sent[0]?.body).toEqual({
      expectedVersion: 4,
      comment: 'Сильний результат',
    });
  });

  it('maps a server comment refusal to the field', async () => {
    const card = await open(early, {
      write: () =>
        problem(400, 'COMMENT_REQUIRED', [
          { path: 'body.comment', code: 'COMMENT_REQUIRED' },
        ]),
    });
    press(card.dialog, early);
    expect(await within(card.dialog).findByText(required)).toBeTruthy();
    expect(document.activeElement).toBe(
      within(card.dialog).getByRole('textbox'),
    );
  });

  it('after midnight refreshes and asks to confirm again', async () => {
    const card = await open(copy.actions.passOverride, {
      data: state({ commentRequired: true }),
    });
    write(card.dialog, 'Причина');
    card.serve(
      state(
        {},
        running({
          progress: { day: 36, length: 90, daysLeft: 54, phase: 'RUNNING' },
        }),
      ),
    );
    vi.setSystemTime(new Date('2026-12-05T22:30:00Z'));
    press(card.dialog, copy.actions.passOverride);
    await within(card.dialog).findByRole('button', { name: early });
    expect(card.sent).toEqual([]);
    expect(card.dialog.textContent).toContain('06.12.2026');
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: early })
          .getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    press(card.dialog, early);
    await waitFor(() => expect(card.sent).toHaveLength(1));
  });

  it('shows from which day a refused early pass is open', async () => {
    let serve = () => {};
    const card = await open(early, {
      write: () => {
        serve();
        return problem(409, 'PROBATION_MIN_30_DAYS');
      },
    });
    serve = () => card.serve(state({ disabledFrom: '2026-12-01' }));
    press(card.dialog, early);
    expect(await alertOf(card.dialog)).toBe('Доступно з 01.12.2026.');
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: early })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
  });

  it('returns focus to the opener on cancel', async () => {
    const card = await open(early);
    press(card.dialog, messages.common.cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(card.opener);
  });
});

describe('fail dialog [PROB-04]', () => {
  it('lists the reasons without a default and requires one', async () => {
    const card = await open(fail);
    const radios = await within(card.dialog).findAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
    ]);
    expect(card.reads).toContain(
      '/api/v1/rejection-reasons?audience=PROBATION_FAIL',
    );
    press(card.dialog, fail);
    expect(
      within(card.dialog).getByText(
        messages.applications.offer.errors.reasonRequired,
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(radios[0]);
    expect(card.sent).toEqual([]);
  });

  it('sends the reason without a comment', async () => {
    const card = await open(fail);
    await choose(card.dialog, 'Не відповідає вимогам');
    press(card.dialog, fail);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]?.path).toBe(
      `/api/v1/applications/${id}/probation/fail`,
    );
    expect(card.sent[0]?.body).toEqual({
      expectedVersion: 4,
      reasonCode: 'PROBATION_REQUIREMENTS_NOT_MET',
    });
  });

  it.each([
    ['«Інше»', 'Інше', false],
    ['after the end', 'Не відповідає вимогам', true],
  ])('requires a comment for %s', async (_, reason, commentRequired) => {
    const card = await open(fail, {
      data: view({
        probation: running(),
        actions: [{ ...action('fail'), commentRequired }],
      }),
    });
    await choose(card.dialog, reason);
    press(card.dialog, fail);
    expect(within(card.dialog).getByText(required)).toBeTruthy();
    expect(card.sent).toEqual([]);
    write(card.dialog, 'Пояснення');
    press(card.dialog, fail);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    expect(card.sent[0]?.body.comment).toBe('Пояснення');
  });

  it('shows the end date when the term is over for this reader', async () => {
    let serve = () => {};
    const card = await open(fail, {
      write: () => {
        serve();
        return problem(409, 'PROBATION_ENDED');
      },
    });
    serve = () =>
      card.serve(view({ probation: running(), actions: [action('pass')] }));
    await choose(card.dialog, 'Не відповідає вимогам');
    press(card.dialog, fail);
    expect(await alertOf(card.dialog)).toBe(ended);
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: fail })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
    expect(await alertOf(card.dialog)).toBe(ended);
  });

  it('refuses an unknown reason on the field and reads the list again', async () => {
    const card = await open(fail, {
      write: () =>
        problem(400, 'VALIDATION_FAILED', [
          { path: 'body.reasonCode', code: 'unknown_reason' },
        ]),
    });
    await choose(card.dialog, 'Не відповідає вимогам');
    press(card.dialog, fail);
    expect(
      await within(card.dialog).findByText(
        messages.applications.offer.errors.reasonRequired,
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        card.reads.filter((path) => path.includes('rejection-reasons')),
      ).toHaveLength(2),
    );
  });

  it('retries a failed reason list', async () => {
    let calls = 0;
    const card = await open(fail, {
      reasons: () =>
        ++calls === 1
          ? problem(403, 'FORBIDDEN')
          : json({
              items: [{ code: 'OTHER', label: 'Інше', requiresComment: true }],
            }),
    });
    expect(await alertOf(card.dialog)).toContain(
      messages.applications.pipeline.decline.reasonsFailed,
    );
    press(card.dialog, messages.common.retry);
    expect(await within(card.dialog).findByRole('radio')).toBeTruthy();
  });
});

describe('pass and fail refusals', () => {
  const send = {
    pass: async (dialog: HTMLElement) => press(dialog, early),
    fail: async (dialog: HTMLElement) => {
      await choose(dialog, 'Не відповідає вимогам');
      press(dialog, fail);
    },
  };

  it.each(
    (['pass', 'fail'] as const).flatMap((kind) =>
      (
        [
          [409, 'STALE_STATE', errors.stale],
          [409, 'INVALID_TRANSITION', errors.stale],
          [409, 'IDEMPOTENCY_KEY_REUSED', errors.keyConflict],
          [403, 'FORBIDDEN', errors.forbidden],
          [404, 'NOT_FOUND', errors.gone],
          [429, 'RATE_LIMITED', errors.rateLimited],
          [500, 'INTERNAL', errors.failed],
        ] as const
      ).map((row) => [kind, ...row] as const),
    ),
  )('%s: %i %s', async (kind, status, code, text) => {
    const card = await open(kind === 'pass' ? early : fail, {
      write: () => problem(status, code),
    });
    await send[kind](card.dialog);
    expect(await alertOf(card.dialog)).toBe(text);
  });

  it.each([429, 500])('keeps the key on a retry after %i', async (status) => {
    let calls = 0;
    const card = await open(early, {
      write: () =>
        ++calls === 1 ? problem(status, 'INTERNAL') : json(application),
    });
    press(card.dialog, early);
    await within(card.dialog).findByRole('alert');
    press(card.dialog, early);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[1]?.key).toBe(card.sent[0]?.key);
  });
});
