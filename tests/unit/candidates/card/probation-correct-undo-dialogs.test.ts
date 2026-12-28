import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';
import { application, id, problem, json } from './offer-harness';
import { action, copy, mount, running, view } from './probation-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates/1',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const errors = messages.applications.pipeline.error;
const required = messages.applications.offer.errors.commentRequired;
const tooEarly = messages.applications.offer.errors.beforeAcceptance;
const noDate = messages.candidates.form.errors.consentDate;
const beforeCreation =
  'Дата не може бути раніше за день створення кандидатури.';
const correct = copy.actions.correct;
const undo = copy.actions.undo;

const active = view({
  probation: running(),
  actions: [{ ...action('correct'), commentRequired: true }],
});
const closed = view({
  probation: running({
    status: 'PASSED',
    actualEndDate: '2026-12-01',
    progress: null,
  }),
  actions: [{ ...action('undo'), commentRequired: true }],
});

async function open(name: string, options: Parameters<typeof mount>[0] = {}) {
  const card = mount({
    stage: name === undo ? 'PROBATION_PASSED' : 'PROBATION',
    data: name === undo ? closed : active,
    ...options,
  });
  const opener = await screen.findByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  return { ...card, opener, dialog };
}
const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
const comment = (dialog: HTMLElement) => within(dialog).getByRole('textbox');
const write = (dialog: HTMLElement, value: string) =>
  fireEvent.change(comment(dialog), { target: { value } });
const dateOf = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLInputElement>('input[type=date]')!;
const pick = (dialog: HTMLElement, value: string) =>
  fireEvent.change(dateOf(dialog), { target: { value } });
const fill = (dialog: HTMLElement, name: string) => {
  if (name === correct) pick(dialog, '2026-10-25');
  write(dialog, 'Пояснення');
};
const alertOf = async (dialog: HTMLElement) =>
  (await within(dialog).findByRole('alert')).textContent;

describe('correction dialog [PROB-05, D282]', () => {
  it('focuses the date and offers only earlier days from the acceptance', async () => {
    const { dialog } = await open(correct);
    const input = dateOf(dialog);
    expect(document.activeElement).toBe(input);
    expect([input.min, input.max, input.value]).toEqual([
      '2026-10-20',
      '2026-10-31',
      '',
    ]);
  });

  it('shows the new end and sends the date with the comment', async () => {
    const card = await open(correct);
    pick(card.dialog, '2026-10-25');
    expect(card.dialog.textContent).toContain(
      copy.until.replace('{date}', '22.01.2027'),
    );
    write(card.dialog, ' Вийшов раніше ');
    press(card.dialog, correct);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/probation/correction`,
      body: {
        expectedVersion: 4,
        startDate: '2026-10-25',
        comment: 'Вийшов раніше',
      },
    });
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it.each([
    ['no date', '', noDate],
    ['the same day', '2026-11-01', copy.errors.onlyEarlier],
    ['a later day', '2026-11-02', copy.errors.onlyEarlier],
    ['a day before the acceptance', '2026-10-19', tooEarly],
  ])('refuses %s on the field', async (_, value, text) => {
    const card = await open(correct);
    pick(card.dialog, value);
    write(card.dialog, 'Пояснення');
    press(card.dialog, correct);
    expect(within(card.dialog).getByText(text)).toBeTruthy();
    expect(document.activeElement).toBe(dateOf(card.dialog));
    expect(card.sent).toEqual([]);
  });

  it('limits a record without an offer to the creation day', async () => {
    const card = await open(correct, {
      data: { ...active, acceptedOn: null, createdOn: '2026-10-20' },
    });
    expect(dateOf(card.dialog).min).toBe('2026-10-20');
    pick(card.dialog, '2026-10-19');
    write(card.dialog, 'Пояснення');
    press(card.dialog, correct);
    expect(within(card.dialog).getByText(beforeCreation)).toBeTruthy();
    expect(card.sent).toEqual([]);
    pick(card.dialog, '2026-10-20');
    press(card.dialog, correct);
    await waitFor(() => expect(card.sent).toHaveLength(1));
  });

  it('requires the comment', async () => {
    const card = await open(correct);
    pick(card.dialog, '2026-10-25');
    press(card.dialog, correct);
    expect(within(card.dialog).getByText(required)).toBeTruthy();
    expect(document.activeElement).toBe(comment(card.dialog));
    expect(card.sent).toEqual([]);
  });

  it.each([
    [409, 'PROBATION_EXTENSION_FORBIDDEN', null, copy.errors.onlyEarlier],
    [400, 'NOTHING_CHANGED', 'body.startDate', copy.errors.onlyEarlier],
    [400, 'DATE_BEFORE_ACCEPTANCE', 'body.startDate', tooEarly],
    [400, 'DATE_BEFORE_APPLICATION', 'body.startDate', beforeCreation],
    [400, 'COMMENT_REQUIRED', 'body.comment', required],
  ])('maps %i %s to its field', async (status, code, path, text) => {
    const card = await open(correct, {
      write: () => problem(status, code, path ? [{ path, code }] : []),
    });
    fill(card.dialog, correct);
    press(card.dialog, correct);
    expect(await within(card.dialog).findByText(text)).toBeTruthy();
  });
});

describe('undo dialog [PROB-05, D283]', () => {
  it('focuses the comment, requires it and sends it', async () => {
    const card = await open(undo);
    expect(document.activeElement).toBe(comment(card.dialog));
    press(card.dialog, undo);
    expect(within(card.dialog).getByText(required)).toBeTruthy();
    expect(card.sent).toEqual([]);
    write(card.dialog, ' Помилка ');
    press(card.dialog, undo);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/probation/undo`,
      body: { expectedVersion: 4, comment: 'Помилка' },
    });
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it.each([
    ['UNDO_WINDOW_EXPIRED', copy.errors.undoExpired],
    ['ACTIVE_APPLICATION_IN_GROUP', copy.errors.undoInGroup],
    [
      'VACANCY_HAS_NO_TEAM_LEAD',
      messages.applications.pipeline.undoErrors.noTeamLead,
    ],
  ])('shows the text for %s and blocks a retry', async (code, text) => {
    let serve = () => {};
    const card = await open(undo, {
      write: () => {
        serve();
        return problem(409, code);
      },
    });
    serve = () => card.serve({ ...closed, actions: [] });
    fill(card.dialog, undo);
    press(card.dialog, undo);
    expect(await alertOf(card.dialog)).toBe(text);
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name: undo })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
  });
});

describe.each([correct, undo])('%s: shared refusals', (name) => {
  it.each([
    [409, 'STALE_STATE', errors.stale],
    [409, 'INVALID_TRANSITION', errors.stale],
    [409, 'IDEMPOTENCY_KEY_REUSED', errors.keyConflict],
    [403, 'FORBIDDEN', errors.forbidden],
    [404, 'NOT_FOUND', errors.gone],
    [429, 'RATE_LIMITED', errors.rateLimited],
    [500, 'INTERNAL', errors.failed],
  ])('%i %s', async (status, code, text) => {
    const card = await open(name, { write: () => problem(status, code) });
    fill(card.dialog, name);
    press(card.dialog, name);
    expect(await alertOf(card.dialog)).toBe(text);
  });

  it('asks an Admin without two-factor to verify', async () => {
    const card = await open(name, {
      write: () => problem(401, 'MFA_REQUIRED'),
    });
    fill(card.dialog, name);
    press(card.dialog, name);
    expect(await alertOf(card.dialog)).toContain(errors.mfaRequired);
    expect(
      within(card.dialog)
        .getByRole('link', { name: errors.mfaVerify })
        .getAttribute('href'),
    ).toBe('/mfa/verify?next=%2Fcandidates%2F1');
  });

  it('keeps the key on a retry', async () => {
    let calls = 0;
    const card = await open(name, {
      write: () =>
        ++calls === 1 ? problem(500, 'INTERNAL') : json(application),
    });
    fill(card.dialog, name);
    press(card.dialog, name);
    await within(card.dialog).findByRole('alert');
    press(card.dialog, name);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[1]?.key).toBe(card.sent[0]?.key);
  });

  it('retries with the fresh version after a stale refusal', async () => {
    let calls = 0;
    let serve = () => {};
    const card = await open(name, {
      write: () => {
        if (++calls > 1) return json(application);
        serve();
        return problem(409, 'STALE_STATE');
      },
    });
    serve = () =>
      card.serve({
        ...(name === undo ? closed : active),
        applicationVersion: 9,
      });
    fill(card.dialog, name);
    press(card.dialog, name);
    await within(card.dialog).findByRole('alert');
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name })
          .getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    press(card.dialog, name);
    await waitFor(() => expect(card.sent).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(card.sent[1]?.body.expectedVersion).toBe(9);
    expect(card.sent[1]?.key).not.toBe(card.sent[0]?.key);
  });

  it('blocks a stale dialog after the action is withdrawn', async () => {
    let serve = () => {};
    const card = await open(name, {
      write: () => {
        serve();
        return problem(409, 'STALE_STATE');
      },
    });
    serve = () =>
      card.serve({ ...(name === undo ? closed : active), actions: [] });
    fill(card.dialog, name);
    press(card.dialog, name);
    await within(card.dialog).findByRole('alert');
    await waitFor(() =>
      expect(
        within(card.dialog)
          .getByRole('button', { name })
          .getAttribute('aria-disabled'),
      ).toBe('true'),
    );
    press(card.dialog, name);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(card.sent).toHaveLength(1);
    expect(within(card.dialog).getByRole('alert').textContent).toBe(
      errors.stale,
    );
  });

  it('returns focus to the opener on cancel', async () => {
    const card = await open(name);
    press(card.dialog, messages.common.cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(card.opener);
  });
});

describe('the buttons are secondary and only for the listed actions', () => {
  it('shows both as outline actions', async () => {
    mount({
      stage: 'PROBATION',
      data: view({
        probation: running(),
        actions: [action('pass'), action('correct'), action('undo')],
      }),
    });
    const buttons = await screen.findAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      copy.actions.passEarly,
      correct,
      undo,
    ]);
    expect(
      buttons.map((button) => button.className.includes('border')),
    ).toEqual([false, true, true]);
  });
});
