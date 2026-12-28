import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OFFER_CONFLICT_CODES,
  OFFER_UNAVAILABLE_CODES,
} from '@/lib/offer-errors';
import { offerErrorKey } from '@/lib/offer-failure';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { OfferView } from '@/lib/schemas/offer-read';
import messages from '@/messages/uk.json';
import {
  application,
  copy,
  id,
  json,
  mount,
  offerId,
  problem,
  version,
  view,
} from './offer-harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const letter = {
  letterDate: '2030-03-10',
  validThrough: '2030-03-15',
  signerName: 'Керівник',
};
const at = (day: string) =>
  vi
    .useFakeTimers({ toFake: ['Date'] })
    .setSystemTime(new Date(`${day}T09:00:00Z`));
const formed = (actions: OfferView['actions']) =>
  view({
    versions: [version({ letter })],
    actions,
    ...(actions.includes('MARK_SENT')
      ? { message: { validThrough: letter.validThrough } }
      : {}),
  });
const sent = (patch: Partial<OfferView> = {}) =>
  view({
    state: 'SENT',
    versions: [version({ state: 'SENT', letter })],
    actions: ['REPLACE_SENT', 'ACCEPT', 'DECLINE'],
    ...patch,
  });
const names = () => [
  ...new Set(
    screen.queryAllByRole('button').map((button) => button.textContent),
  ),
];
const panel = () =>
  screen.findByRole('region', { name: messages.candidates.stages.OFFER });
async function openDialog(name: string) {
  fireEvent.click((await screen.findAllByRole('button', { name }))[0]!);
  return screen.findByRole('dialog', {}, { timeout: 5000 });
}
const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole('button', { name }));
const closed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const dateInput = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLInputElement>('input[type="date"]')!;

describe('actions per reader [OFFER-02, VIS-01, D279]', () => {
  it('gives a sender the form, mark and message once the letter date is here', async () => {
    at(letter.letterDate);
    mount({ data: formed(['EDIT', 'FORM_LETTER', 'MARK_SENT']) });
    const region = await panel();
    expect(names()).toEqual(
      expect.arrayContaining([
        copy.actions.preview,
        copy.actions.download,
        messages.applications.pipeline.message.copy,
        copy.actions.MARK_SENT,
        copy.actions.FORM_LETTER_AGAIN,
        copy.actions.EDIT,
      ]),
    );
    expect(region.textContent).toContain('Вона дійсна до 15.03.2030 включно.');
    expect(
      screen
        .getByRole('link', {
          name: messages.applications.pipeline.message.openTelegram,
        })
        .getAttribute('href'),
    ).toBe('https://t.me/candidate');
    const bar = screen.getByRole('group', {
      name: messages.candidates.stages.OFFER,
    });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual([copy.actions.MARK_SENT]);
    expect(region.textContent).not.toContain(copy.errors.letterNotDue);
  });

  it('tells a sender the day before that the letter date is ahead', async () => {
    at('2030-03-09');
    mount({ data: formed(['EDIT', 'FORM_LETTER']) });
    const region = await panel();
    expect(region.textContent).toContain(copy.errors.letterNotDue);
    expect(names()).not.toContain(copy.actions.MARK_SENT);
  });

  it('shows HR who may send and nothing about the letter date', async () => {
    at('2030-03-09');
    mount({ data: formed(['EDIT']), permissions: ['offer.file.read'] });
    const region = await panel();
    expect(region.textContent).toContain(copy.notes.headHrOnly);
    expect(region.textContent).not.toContain(copy.errors.letterNotDue);
    expect(names()).not.toContain(copy.actions.FORM_LETTER_AGAIN);
    expect(names()).toContain(copy.actions.preview);
  });

  it.each([
    ['without a letter', undefined, copy.errors.letterRequired],
    ['with an outdated letter', letter, copy.errors.letterOutdated],
  ])('explains a draft %s', async (_, value, text) => {
    at('2030-03-16');
    mount({
      data: view({
        versions: [version(value ? { letter: value } : {})],
        actions: ['FORM_LETTER'],
      }),
    });
    expect((await panel()).textContent).toContain(text);
  });

  it('gives a reader without the file right no PDF, preview or message', async () => {
    mount({
      data: sent({ actions: [] }),
      permissions: [],
    });
    await panel();
    expect(names()).toEqual([]);
  });
});

describe('form the letter [OFFER-02]', () => {
  const formable = view({ actions: ['FORM_LETTER'] });

  it('sends today and no signer for a Head HR', async () => {
    at('2030-03-09');
    const card = mount({ data: formable });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    expect(dateInput(dialog).value).toBe('2030-03-09');
    press(dialog, copy.actions.FORM_LETTER);
    await closed();
    expect(card.sent[0]).toMatchObject({
      method: 'POST',
      path: `/api/v1/applications/${id}/offer/letter`,
      body: { expectedVersion: 4, offerId, letterDate: '2030-03-09' },
    });
    expect(card.sent[0]!.body).not.toHaveProperty('signerId');
    expect(card.reads.some((path) => path.endsWith('/signers'))).toBe(false);
  });

  it('lets an Admin pick one of several signers', async () => {
    const signers = [
      { id: '55555555-5555-4555-8555-555555555555', fullName: 'Перша' },
      { id: '66666666-6666-4666-8666-666666666666', fullName: 'Друга' },
    ];
    const card = mount({ data: formable, global: true, signers });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    fireEvent.click(
      await within(dialog).findByRole('radio', { name: 'Друга' }),
    );
    press(dialog, copy.actions.FORM_LETTER);
    await closed();
    expect(card.sent[0]!.body).toMatchObject({ signerId: signers[1]!.id });
  });

  it('preselects the acting Admin and prints the same name in the preview', async () => {
    const signers = [
      { id: '55555555-5555-4555-8555-555555555555', fullName: 'Перша' },
      { id: '66666666-6666-4666-8666-666666666666', fullName: 'Друга' },
    ];
    const card = mount({ data: formable, global: true, signers });
    card.client.setQueryData(queryKeys.me(), { user: { id: signers[1]!.id } });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    const own = await within(dialog).findByRole('radio', { name: 'Друга' });
    expect(own.getAttribute('aria-checked')).toBe('true');
    vi.spyOn(window, 'open').mockReturnValue(null);
    press(dialog, copy.actions.preview);
    await waitFor(() =>
      expect(card.reads).toContain(
        `/api/v1/applications/${id}/offer/letter-preview?signerId=${signers[1]!.id}`,
      ),
    );
    press(dialog, copy.actions.FORM_LETTER);
    await closed();
    expect(card.sent[0]!.body).toMatchObject({ signerId: signers[1]!.id });
  });

  it.each([
    ['an empty', '', copy.errors.letterDateRequired],
    ['a past', '2030-03-08', copy.errors.letterDatePast],
  ])('refuses %s letter date without a request', async (_, value, text) => {
    at('2030-03-09');
    const card = mount({ data: formable });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    fireEvent.change(dateInput(dialog), { target: { value } });
    press(dialog, copy.actions.FORM_LETTER);
    expect(dialog.textContent).toContain(text);
    expect(card.sent).toHaveLength(0);
  });

  it.each([
    ['body.letterDate', 'date_in_past', copy.errors.letterDatePast],
    ['body.signerId', 'not_eligible', copy.errors.signerRefused],
  ])('shows the refusal of %s next to the field', async (path, code, text) => {
    mount({
      data: formable,
      write: () => problem(400, 'VALIDATION', [{ path, code }]),
    });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    press(dialog, copy.actions.FORM_LETTER);
    await waitFor(() => expect(dialog.textContent).toContain(text));
  });

  it('refuses a start date before the letter date without a request', async () => {
    const card = mount({ data: formable });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    fireEvent.change(dateInput(dialog), { target: { value: '2099-04-01' } });
    press(dialog, copy.actions.FORM_LETTER);
    expect(dialog.textContent).toContain(copy.errors.beforeLetterDate);
    expect(card.sent).toHaveLength(0);
  });

  it.each([
    ['OFFER_TEMPLATE_MISSING', 409, copy.errors.templateMissing],
    ['OFFER_SIGNER_MISSING', 409, copy.errors.signerMissing],
    ['OFFER_TEMPLATE_CHANGED', 409, copy.errors.templateChanged],
    ['VACANCY_ON_HOLD', 409, copy.errors.vacancyNotOpen],
    ['OFFER_RENDER_FAILED', 503, copy.errors.renderFailed],
  ])('shows %s in the dialog', async (code, status, text) => {
    mount({ data: formable, write: () => problem(status, code) });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    press(dialog, copy.actions.FORM_LETTER);
    await waitFor(() => expect(dialog.textContent).toContain(text));
  });

  it('repeats a failed attempt with the same key', async () => {
    let calls = 0;
    const card = mount({
      data: formable,
      write: () =>
        calls++ ? json({}, 500) : problem(503, 'OFFER_RENDER_FAILED'),
    });
    const dialog = await openDialog(copy.actions.FORM_LETTER);
    press(dialog, copy.actions.FORM_LETTER);
    press(dialog, copy.actions.FORM_LETTER);
    await waitFor(() =>
      expect(dialog.textContent).toContain(copy.errors.renderFailed),
    );
    expect(card.sent).toHaveLength(1);
    press(dialog, copy.actions.FORM_LETTER);
    await waitFor(() => expect(card.sent).toHaveLength(2));
    expect(card.sent[1]!.key).toBe(card.sent[0]!.key);
  });
});

describe('a retry after a lost response [OFFER-02]', () => {
  it('keeps the key and the button through a rate limit', async () => {
    at(letter.letterDate);
    const answers = [
      () => Promise.reject(new TypeError('offline')),
      () => problem(429, 'RATE_LIMITED'),
    ];
    const card = mount({
      data: formed(['MARK_SENT']),
      write: () => (answers.shift() ?? (() => problem(503, 'INTERNAL')))(),
    });
    const dialog = await openDialog(copy.actions.MARK_SENT);
    const confirm = () =>
      within(dialog).getByRole('button', { name: copy.actions.MARK_SENT });
    for (const count of [1, 2, 3]) {
      press(dialog, copy.actions.MARK_SENT);
      await waitFor(() => expect(card.sent).toHaveLength(count));
      await waitFor(() =>
        expect(confirm().getAttribute('aria-disabled')).toBeNull(),
      );
    }
    expect(card.sent.map(({ key }) => key)).toEqual(
      Array(3).fill(card.sent[0]!.key),
    );
  });
});

describe('mark sent and answers [OFFER-02, OFFER-03]', () => {
  it('confirms the term before marking sent', async () => {
    at(letter.letterDate);
    const card = mount({ data: formed(['MARK_SENT']) });
    const dialog = await openDialog(copy.actions.MARK_SENT);
    expect(dialog.textContent).toContain(
      'Дійсний до 15.03.2030. Після цього версію не можна змінити.',
    );
    press(dialog, copy.actions.MARK_SENT);
    await closed();
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/offer/sent`,
      body: { expectedVersion: 4, offerId },
    });
  });

  it('maps a letter that is not due yet', async () => {
    at(letter.letterDate);
    mount({
      data: formed(['MARK_SENT']),
      write: () => problem(409, 'OFFER_LETTER_NOT_DUE'),
    });
    const dialog = await openDialog(copy.actions.MARK_SENT);
    press(dialog, copy.actions.MARK_SENT);
    await waitFor(() =>
      expect(dialog.textContent).toContain(copy.errors.letterNotDue),
    );
  });

  it('accepts with the offered start date and checks the letter date', async () => {
    const card = mount({ data: sent() });
    const dialog = await openDialog(copy.actions.ACCEPT);
    expect(dateInput(dialog).value).toBe('2099-03-01');
    fireEvent.change(dateInput(dialog), { target: { value: '2030-03-09' } });
    press(dialog, copy.actions.ACCEPT);
    expect(dialog.textContent).toContain(copy.errors.beforeLetterDate);
    fireEvent.change(dateInput(dialog), { target: { value: '' } });
    press(dialog, copy.actions.ACCEPT);
    expect(dialog.textContent).toContain(copy.errors.startDateRequired);
    expect(card.sent).toHaveLength(0);
    fireEvent.change(dateInput(dialog), { target: { value: '2099-03-02' } });
    press(dialog, copy.actions.ACCEPT);
    await closed();
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/offer/accept`,
      body: { confirmedStartDate: '2099-03-02' },
    });
  });

  it('flags a planned day in the past and sends nothing before today', async () => {
    at('2099-03-05');
    const card = mount({ data: sent() });
    const dialog = await openDialog(copy.actions.ACCEPT);
    expect(dialog.textContent).toContain(copy.errors.beforeAcceptance);
    expect(dateInput(dialog).min).toBe('2099-03-05');
    press(dialog, copy.actions.ACCEPT);
    fireEvent.change(dateInput(dialog), { target: { value: '2099-03-04' } });
    press(dialog, copy.actions.ACCEPT);
    expect(dialog.textContent).toContain(copy.errors.beforeAcceptance);
    expect(card.sent).toHaveLength(0);
    fireEvent.change(dateInput(dialog), { target: { value: '2099-03-05' } });
    press(dialog, copy.actions.ACCEPT);
    await closed();
    expect(card.sent[0]).toMatchObject({
      body: { confirmedStartDate: '2099-03-05' },
    });
  });

  it('shows the server refusal of a day before the acceptance', async () => {
    const card = mount({
      data: sent(),
      write: () =>
        problem(400, 'VALIDATION', [
          { path: 'body.confirmedStartDate', code: 'date_in_past' },
        ]),
    });
    const dialog = await openDialog(copy.actions.ACCEPT);
    expect(dialog.textContent).not.toContain(copy.errors.beforeAcceptance);
    press(dialog, copy.actions.ACCEPT);
    await waitFor(() =>
      expect(dialog.textContent).toContain(copy.errors.beforeAcceptance),
    );
    expect(card.sent).toHaveLength(1);
  });

  it('keeps the expiry text when the refreshed offer has no answer action', async () => {
    const card = mount({
      data: sent(),
      write: () => problem(409, 'OFFER_EXPIRED'),
    });
    const dialog = await openDialog(copy.actions.ACCEPT);
    card.serve(sent({ actions: [] }));
    press(dialog, copy.actions.ACCEPT);
    await waitFor(() =>
      expect(dialog.textContent).toContain(copy.errors.expired),
    );
  });

  it('declines with the default reason and requires a comment for OTHER', async () => {
    const card = mount({ data: sent() });
    const dialog = await openDialog(copy.actions.DECLINE);
    fireEvent.click(
      within(dialog).getByRole('radio', { name: copy.declineReasons.OTHER }),
    );
    press(dialog, copy.actions.DECLINE);
    expect(dialog.textContent).toContain(copy.errors.commentRequired);
    expect(card.sent).toHaveLength(0);
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Інша пропозиція' },
    });
    press(dialog, copy.actions.DECLINE);
    await closed();
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/offer/decline`,
      body: { reasonCode: 'OTHER', comment: 'Інша пропозиція' },
    });
  });

  it('shows an unknown reason under the reason field', async () => {
    mount({
      data: sent(),
      write: () =>
        problem(400, 'VALIDATION', [
          { path: 'body.reasonCode', code: 'unknown_reason' },
        ]),
    });
    const dialog = await openDialog(copy.actions.DECLINE);
    press(dialog, copy.actions.DECLINE);
    await waitFor(() =>
      expect(dialog.textContent).toContain(copy.errors.reasonRequired),
    );
  });
});

describe('a refused write reads the offer again [D196]', () => {
  const newerId = '44444444-4444-4444-8444-444444444444';

  it('blocks confirm until the new version number has arrived', async () => {
    at(letter.letterDate);
    let release = () => undefined as void;
    let attempts = 0;
    const card = mount({
      data: formed(['MARK_SENT']),
      write: () =>
        ++attempts === 1 ? problem(409, 'STALE_STATE') : json(application),
    });
    const dialog = await openDialog(copy.actions.MARK_SENT);
    const request = globalThis.fetch;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') await held;
        return request(input, init);
      }),
    );
    card.serve({ ...formed(['MARK_SENT']), applicationVersion: 9 });
    press(dialog, copy.actions.MARK_SENT);
    await waitFor(() =>
      expect(dialog.textContent).toContain(
        messages.applications.pipeline.error.stale,
      ),
    );
    press(dialog, copy.actions.MARK_SENT);
    expect(card.sent).toHaveLength(1);
    release();
    await waitFor(() => {
      press(dialog, copy.actions.MARK_SENT);
      expect(card.sent).toHaveLength(2);
    });
    expect(card.sent[1]!.body).toMatchObject({ expectedVersion: 9 });
  });

  it.each([
    [copy.actions.ACCEPT, ['ACCEPT', 'DECLINE'] as const],
    [copy.actions.DECLINE, ['ACCEPT', 'DECLINE'] as const],
  ])(
    '%s never answers a version that was not opened',
    async (name, actions) => {
      const card = mount({
        data: sent({ actions: [...actions] }),
        write: () => problem(409, 'STALE_STATE'),
      });
      const dialog = await openDialog(name);
      card.serve(
        sent({
          actions: [...actions],
          versions: [
            version({ id: newerId, versionNo: 2, state: 'SENT', letter }),
          ],
        }),
      );
      press(dialog, name);
      await waitFor(() =>
        expect(dialog.textContent).toContain(
          messages.applications.pipeline.error.stale,
        ),
      );
      await waitFor(() => expect(card.reads.length).toBeGreaterThan(1));
      press(dialog, name);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(card.sent).toHaveLength(1);
    },
  );
});

describe('why an action is missing [OFFER-02]', () => {
  const noSigner = {
    action: 'FORM_LETTER' as const,
    reason: 'NO_HEAD_HR' as const,
  };
  const notOpen = (action: 'FORM_LETTER' | 'MARK_SENT' | 'ACCEPT') => ({
    action,
    reason: 'VACANCY_NOT_OPEN' as const,
  });

  it('tells a sender that the vertical has no Head HR', async () => {
    mount({ data: view({ actions: ['EDIT'], blocked: [noSigner] }) });
    const region = await panel();
    expect(region.textContent).toContain(copy.errors.signerMissing);
    expect(region.textContent).not.toContain(copy.errors.letterRequired);
    expect(region.textContent).not.toContain(copy.notes.headHrOnly);
  });

  it('keeps the letter date line for that sender', async () => {
    at('2030-03-09');
    mount({
      data: view({
        versions: [version({ letter })],
        actions: ['EDIT'],
        blocked: [noSigner],
      }),
    });
    const region = await panel();
    expect(region.textContent).toContain(copy.errors.signerMissing);
    expect(region.textContent).toContain(copy.errors.letterNotDue);
  });

  it.each([
    ['a draft', view({ actions: ['EDIT'], blocked: [notOpen('FORM_LETTER')] })],
    ['a sent offer', sent({ actions: [], blocked: [notOpen('ACCEPT')] })],
  ])('says for %s that the vacancy is not open', async (_, data) => {
    mount({ data });
    expect((await panel()).textContent).toContain(copy.errors.vacancyNotOpen);
  });

  it('says nothing when the server blocks nothing', async () => {
    mount({ data: sent({ actions: [] }) });
    const region = await panel();
    expect(region.textContent).not.toContain(copy.errors.vacancyNotOpen);
    expect(region.textContent).not.toContain(copy.errors.signerMissing);
  });
});

describe('replace a sent or accepted offer [OFFER-04, D267, D268]', () => {
  const cancellation = { letterDate: '2030-03-10' };
  const cancelledText =
    'Добрий день! Пропозицію про роботу від 10.03.2030 скасовано.';
  const newerId = '44444444-4444-4444-8444-444444444444';
  const replaced = () =>
    view({
      versions: [
        version({ id: newerId, versionNo: 2 }),
        version({ state: 'SUPERSEDED', supersededCause: 'NEW_VERSION' }),
      ],
    });

  it('warns, saves and keeps the cancellation message', async () => {
    const card = mount({ data: sent({ cancellation }) });
    const dialog = await openDialog(copy.actions.REPLACE_SENT);
    expect(dialog.textContent).toContain(copy.notes.replaceSent);
    expect(
      within(dialog).queryByRole('textbox', { name: copy.fields.comment }),
    ).toBeNull();
    card.serve(replaced());
    press(dialog, messages.candidates.edit.submit);
    await closed();
    expect(card.sent[0]!.body).not.toHaveProperty('comment');
    expect(await screen.findByText(cancelledText)).toBeTruthy();
  });

  it.each([
    ['an error after the commit', () => problem(500, 'INTERNAL')],
    ['a lost response', () => Promise.reject(new TypeError('offline'))],
  ])('keeps the message after %s and a closed dialog', async (_, answer) => {
    const card = mount({
      data: sent({ cancellation }),
      write: () => {
        card.serve(replaced());
        return answer();
      },
    });
    const dialog = await openDialog(copy.actions.REPLACE_SENT);
    press(dialog, messages.candidates.edit.submit);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', {
          name: messages.common.cancel,
        }),
      ).toHaveProperty('disabled', false),
    );
    press(dialog, messages.common.cancel);
    await closed();
    expect(await screen.findByText(cancelledText)).toBeTruthy();
  });

  it('shows no message when the write did not happen', async () => {
    const card = mount({
      data: sent({ cancellation }),
      write: () => problem(500, 'INTERNAL'),
    });
    const dialog = await openDialog(copy.actions.REPLACE_SENT);
    press(dialog, messages.candidates.edit.submit);
    await waitFor(() => expect(card.sent).toHaveLength(1));
    press(dialog, messages.common.cancel);
    await closed();
    expect(screen.queryByText(cancelledText)).toBeNull();
  });

  it('hides the message once a newer version is sent', async () => {
    const card = mount({ data: sent({ cancellation }) });
    const dialog = await openDialog(copy.actions.REPLACE_SENT);
    card.serve(replaced());
    press(dialog, messages.candidates.edit.submit);
    await closed();
    await screen.findByText(cancelledText);
    card.serve(
      sent({
        versions: [
          version({
            id: newerId,
            versionNo: 2,
            state: 'SENT',
            sentAt: '2030-03-11T09:00:00.000Z',
          }),
          ...replaced().versions.slice(1),
        ],
      }),
    );
    await card.client.invalidateQueries();
    await waitFor(() => expect(screen.queryByText(cancelledText)).toBeNull());
  });

  it('requires a comment over an accepted offer', async () => {
    const card = mount({
      data: view({
        state: 'ACCEPTED',
        versions: [version({ state: 'ACCEPTED', letter })],
        actions: ['REPLACE_ACCEPTED'],
        cancellation,
      }),
    });
    const dialog = await openDialog(copy.actions.REPLACE_ACCEPTED);
    expect(dialog.textContent).toContain(copy.notes.replaceAccepted);
    press(dialog, messages.candidates.edit.submit);
    expect(dialog.textContent).toContain(copy.errors.commentRequired);
    expect(card.sent).toHaveLength(0);
    fireEvent.change(
      within(dialog).getByRole('textbox', {
        name: new RegExp(`^${copy.fields.comment}`),
      }),
      { target: { value: 'Нові умови' } },
    );
    press(dialog, messages.candidates.edit.submit);
    await closed();
    expect(card.sent[0]).toMatchObject({
      path: `/api/v1/applications/${id}/offer/versions`,
      body: { comment: 'Нові умови' },
    });
  });
});

describe('arrival from a task and error mapping [UI-01]', () => {
  it('focuses the offer block when the link names it', async () => {
    window.location.hash = '#offer';
    mount({ data: view() });
    await panel();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('status')),
    );
  });

  it('has a text for every refusal code except the stale pair', () => {
    const codes = [...OFFER_CONFLICT_CODES, ...OFFER_UNAVAILABLE_CODES];
    const without = codes.filter(
      (code) => !offerErrorKey(new ApiError(409, code)),
    );
    expect(without).toEqual(['INVALID_TRANSITION', 'STALE_STATE']);
  });
});
