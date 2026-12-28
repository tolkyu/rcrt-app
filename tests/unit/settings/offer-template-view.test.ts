// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { OfferTemplateView } from '@/components/settings/offer-template-view';
import { ApiError, apiRequest } from '@/lib/api-client';
import { offerTemplateClientMessages } from '@/lib/i18n/offer-template-messages';
import { openOfferTemplatePreview } from '@/lib/offer-template-preview';
import { queryKeys } from '@/lib/query-keys';
import type { OfferTemplate } from '@/lib/schemas/offer-template';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));
vi.mock('@/lib/offer-template-preview', () => ({
  openOfferTemplatePreview: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const t = messages.settings.offerTemplate;
const stored: OfferTemplate = {
  body: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Вітаємо!' }] },
    ],
  },
  companyName: 'Тестова компанія',
  signerTitle: 'Керівник HR',
  version: 3,
};

let server: OfferTemplate | null;
let readFailure: ApiError | null;
const write =
  vi.fn<
    (body: Record<string, unknown>, key: string) => Promise<OfferTemplate>
  >();

beforeAll(() => {
  Range.prototype.getClientRects = () =>
    Object.assign([], { item: () => null });
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  server = stored;
  readFailure = null;
  write.mockReset();
  vi.mocked(openOfferTemplatePreview).mockReset().mockResolvedValue();
  vi.mocked(apiRequest).mockImplementation((async (
    _path: string,
    options: {
      method?: string;
      body?: Record<string, unknown>;
      headers?: Record<string, string>;
    },
  ) => {
    if (options.method)
      return write(options.body!, options.headers!['Idempotency-Key']!);
    if (readFailure) throw readFailure;
    return server;
  }) as unknown as typeof apiRequest);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderView({ hydrated = true } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  if (hydrated) client.setQueryData(queryKeys.settingsOfferTemplate(), server);
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: offerTemplateClientMessages(messages),
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(OfferTemplateView),
      }),
    }),
  );
  return client;
}

const company = () =>
  screen.getByRole<HTMLInputElement>('textbox', {
    name: new RegExp(`^${t.companyName}`),
  });
const signer = () =>
  screen.getByRole<HTMLInputElement>('textbox', {
    name: new RegExp(`^${t.signerTitle}`),
  });
const saveButton = () => screen.getByRole('button', { name: t.save });
const previewButton = () => screen.queryByRole('button', { name: t.preview });

async function editor() {
  const root = await waitFor(() => {
    const found = document.getElementById('offer-template-body');
    if (!found) throw new Error('editor not mounted');
    return found;
  });
  const insert = screen.getByRole<HTMLButtonElement>('button', {
    name: t.insertField,
  });
  await waitFor(() => expect(insert.disabled).toBe(false));
  const instance: unknown = Reflect.get(root, 'editor');
  if (!(instance instanceof Editor)) throw new Error('no editor');
  return { root, instance };
}

const type = (instance: Editor, text: string) =>
  act(() => {
    instance.commands.setContent({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    instance.commands.insertContent(' ');
  });

describe('offer template screen [OFFER-02]', () => {
  it('starts a missing template with the approved text and title, saved only on demand', async () => {
    server = null;
    renderView();
    const { instance } = await editor();
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(instance.getText()).toContain('Пропозиція про роботу');
    expect(instance.getText()).toContain('{{ПІБ кандидата}}');
    expect(company().value).toBe('');
    expect(signer().value).toBe('Керівник HR');
    expect(previewButton()).toBeNull();
    expect(write).not.toHaveBeenCalled();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('refuses an emptied form, marks the text and title and focuses the text first', async () => {
    server = null;
    renderView();
    const { root, instance } = await editor();
    act(() => {
      instance.commands.clearContent(true);
    });
    await userEvent.clear(signer());
    await userEvent.click(saveButton());
    expect(
      screen.getAllByText(messages.candidates.form.errors.required),
    ).toHaveLength(2);
    expect(root.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(root));
    expect(write).not.toHaveBeenCalled();
  });

  it('asks for the company name only while the text uses it', async () => {
    server = null;
    renderView();
    const { instance } = await editor();
    type(instance, '{{назва компанії}}');
    expect(company().getAttribute('aria-required')).toBe('true');
    await userEvent.click(saveButton());
    expect(
      screen.getByText(messages.candidates.form.errors.required),
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(company()));
    expect(write).not.toHaveBeenCalled();
  });

  it('creates with expectedVersion 0, an empty company name and one request for a double press', async () => {
    server = null;
    let finish: (value: OfferTemplate) => void = () => {};
    write.mockImplementation(
      () => new Promise<OfferTemplate>((resolve) => (finish = resolve)),
    );
    renderView();
    await editor();
    expect(company().hasAttribute('aria-required')).toBe(false);
    const form = screen.getByRole('form', { name: t.title });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write.mock.calls[0]![0]).toMatchObject({
      expectedVersion: 0,
      companyName: '',
      signerTitle: 'Керівник HR',
    });
    await act(async () => finish({ ...stored, companyName: '', version: 1 }));
    expect(toast.success).toHaveBeenCalledWith(
      messages.vacancies.contentEdit.saved,
    );
    expect(screen.queryByText(t.empty)).toBeNull();
    expect(previewButton()).toBeTruthy();
  });

  it('keeps Save disabled until something changes and sends the read version', async () => {
    write.mockImplementation(async () => ({
      ...stored,
      companyName: 'Нова',
      version: 4,
    }));
    renderView();
    await editor();
    expect(saveButton().hasAttribute('disabled')).toBe(true);
    await userEvent.clear(company());
    await userEvent.type(company(), 'Нова');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write.mock.calls[0]![0]).toMatchObject({
      expectedVersion: 3,
      companyName: 'Нова',
      body: stored.body,
    });
    await waitFor(() =>
      expect(saveButton().hasAttribute('disabled')).toBe(true),
    );
  });

  it('shows the conflict, keeps the typed text and does not adopt the newer version', async () => {
    write.mockRejectedValue(new ApiError(409, 'OFFER_TEMPLATE_CHANGED'));
    const client = renderView();
    await editor();
    await userEvent.type(company(), ' моя');
    await userEvent.click(saveButton());
    expect((await screen.findByRole('alert')).textContent).toContain(
      t.conflict,
    );
    act(() => {
      client.setQueryData(queryKeys.settingsOfferTemplate(), {
        ...stored,
        companyName: 'Чужа',
        version: 4,
      });
    });
    expect(company().value).toBe('Тестова компанія моя');
    await userEvent.click(saveButton());
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('adopts a newer version while nothing is typed', async () => {
    const client = renderView();
    await editor();
    act(() => {
      client.setQueryData(queryKeys.settingsOfferTemplate(), {
        ...stored,
        companyName: 'Свіжа',
        version: 4,
      });
    });
    await waitFor(() => expect(company().value).toBe('Свіжа'));
  });

  it('puts server field errors on their fields, focuses the first and reuses the key on retry', async () => {
    write.mockRejectedValue(
      new ApiError(400, 'VALIDATION_FAILED', [
        { path: 'body.companyName', code: 'unsupported_char' },
      ]),
    );
    renderView();
    await editor();
    await userEvent.type(company(), 'x');
    await userEvent.click(saveButton());
    expect(await screen.findByText(messages.common.invalidChars)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(company()));
    await userEvent.click(saveButton());
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]![1]).toBe(write.mock.calls[0]![1]);
  });

  it('marks an unknown merge field without a request', async () => {
    renderView();
    const { instance, root } = await editor();
    type(instance, '{{оклад}}');
    await userEvent.click(saveButton());
    expect(screen.getByText(t.errors.unknownField)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(root));
    expect(write).not.toHaveBeenCalled();
  });

  it('inserts a picked field into the text', async () => {
    renderView();
    const { instance } = await editor();
    await userEvent.click(screen.getByRole('button', { name: t.insertField }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(14);
    await userEvent.click(screen.getByRole('menuitem', { name: 'посада' }));
    await waitFor(() => expect(instance.getText()).toContain('{{посада}}'));
  });

  it.each([
    [
      new ApiError(429, 'RATE_LIMITED'),
      messages.applications.errors.rateLimited,
    ],
    [new ApiError(500, 'INTERNAL'), messages.settings.common.saveFailed],
    [new TypeError('offline'), messages.settings.common.saveFailed],
    [new ApiError(403, 'FORBIDDEN'), messages.settings.common.saveFailed],
    [new ApiError(401, 'MFA_REQUIRED'), messages.settings.mfaRequired],
  ])('keeps the text after a failed save: %s', async (error, shown) => {
    write.mockRejectedValue(error);
    renderView();
    await editor();
    await userEvent.type(company(), 'x');
    await userEvent.click(saveButton());
    expect(await screen.findByText(shown)).toBeTruthy();
    expect(company().value).toBe('Тестова компаніяx');
  });

  it.each([
    [new ApiError(503, 'OFFER_RENDER_FAILED'), t.previewFailed],
    [
      new ApiError(429, 'RATE_LIMITED'),
      messages.applications.errors.rateLimited,
    ],
    [new ApiError(409, 'OFFER_TEMPLATE_MISSING'), t.empty],
  ])('opens the preview and reports its failure: %s', async (error, shown) => {
    vi.mocked(openOfferTemplatePreview).mockRejectedValue(error);
    renderView();
    await editor();
    await userEvent.click(previewButton()!);
    expect(await screen.findByText(shown)).toBeTruthy();
  });

  it('asks before leaving only with unsaved text', async () => {
    renderView();
    await editor();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await userEvent.type(company(), 'x');
    expect(leave()).toBe(true);
  });

  it('shows a skeleton, then a retry when the read fails', async () => {
    readFailure = new ApiError(403, 'FORBIDDEN');
    renderView({ hydrated: false });
    expect(screen.getByRole('status').textContent).toContain(
      messages.states.loading,
    );
    readFailure = null;
    await userEvent.click(
      await screen.findByRole(
        'button',
        { name: messages.common.retry },
        {
          timeout: 5000,
        },
      ),
    );
    await editor();
    expect(company().value).toBe(stored.companyName);
  }, 20_000);

  it('asks an Admin without the second factor to confirm the sign-in', async () => {
    readFailure = new ApiError(401, 'MFA_REQUIRED');
    renderView({ hydrated: false });
    expect(await screen.findByText(messages.settings.mfaRequired)).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
  });
});
