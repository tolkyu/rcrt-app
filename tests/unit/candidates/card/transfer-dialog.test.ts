import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import TransferCandidateDialog from '@/components/candidates/transfer-candidate-dialog';
import { ApiError } from '@/lib/api-client';
import { classifyCandidateTransferFailure } from '@/lib/candidate-transfer';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.transfer;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const TARGET = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const toasts = vi.hoisted(() => ({
  success: vi.fn<(text: string) => void>(),
  error: vi.fn<(text: string) => void>(),
}));
vi.mock('@/lib/toast', () => ({ toast: toasts }));
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onLeft = vi.fn<() => void>();
let client: QueryClient;

const card = {
  id: ID,
  publicNo: '1',
  fullName: 'Ігор Бондаренко',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: 'OTHER',
  expectedSalary: null,
  owner: { id: OWNER, fullName: 'Олена Мельник', isActive: true },
  lastActivityAt: '2026-12-10T09:30:00.000Z',
  version: 4,
  photoFileId: null,
  verticalId: TARGET,
  canAddToVacancy: false,
  canSubmitToPosition: false,
  canEdit: false,
  canDelete: false,
  canTransfer: true,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: false,
  applications: [],
};
const offered = {
  verticals: [
    {
      id: TARGET,
      name: 'Крипто',
      owners: [{ id: OWNER, fullName: 'Ірина Коваль' }],
    },
  ],
};
const problem = (status: number, code: string) =>
  Response.json({ type: 'urn:hris:problem:x', status, code }, { status });
const moved = () => Response.json({ id: ID, verticalId: TARGET });

function respond(
  posts: (() => Response | Promise<Response>)[],
  read: () => Response = () => Response.json(card),
  options: () => Response = () => Response.json(offered),
) {
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === 'POST') return (posts.shift() ?? moved)();
    return String(input).endsWith('/transfer-options') ? options() : read();
  });
}

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String(init?.body)) as unknown,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    }));

function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(TransferCandidateDialog, {
          candidate: { id: ID, fullName: card.fullName, version: 3 },
          onClose,
          onLeft,
          onCloseAutoFocus: () => undefined,
        }),
      }),
    }),
  );
}

const choose = async (label: string, option: string) => {
  await userEvent.click(
    await screen.findByRole('combobox', { name: new RegExp(label) }),
  );
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const fill = async () => {
  await choose(copy.vertical, 'Крипто');
  await choose(copy.owner, 'Ірина Коваль');
  await userEvent.type(
    screen.getByRole('textbox', { name: new RegExp(copy.reason) }),
    'Є вакансія',
  );
};
const confirm = () =>
  userEvent.click(screen.getByRole('button', { name: copy.confirm }));

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  await Promise.all([
    import('@/components/ui/select-content'),
    import('@/lib/schemas/candidate-card'),
    import('@/lib/schemas/candidate-transfer'),
  ]);
}, 30_000);
beforeEach(() => {
  fetchMock.mockReset();
  toasts.success.mockReset();
  onClose.mockReset();
  onLeft.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('transfer dialog [STORY-CAND-06-1, CAND-06, D50]', () => {
  it('sends nothing until vertical, owner and reason are given', async () => {
    respond([]);
    mount();
    await choose(copy.vertical, 'Крипто');
    await confirm();
    expect(screen.getByText(copy.incomplete)).toBeDefined();
    expect(posts()).toEqual([]);
  }, 20_000);

  it('posts once with the card version and closes while the card stays readable', async () => {
    respond([]);
    mount();
    await fill();
    await confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts()).toEqual([
      {
        url: `/api/v1/candidates/${ID}/transfer`,
        body: {
          expectedVersion: 3,
          toVerticalId: TARGET,
          newOwnerId: OWNER,
          reason: 'Є вакансія',
        },
        key: expect.any(String) as string,
      },
    ]);
    expect(onLeft).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(copy.done));
  }, 20_000);

  it('leaves the card when the new vertical is out of reach', async () => {
    respond([], () => problem(404, 'NOT_FOUND'));
    mount();
    await fill();
    await confirm();
    await waitFor(() => expect(onLeft).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  }, 20_000);

  it.each([
    [409, 'CANDIDATE_HAS_ACTIVE_APPLICATIONS', copy.error.active],
    [403, 'FORBIDDEN', copy.error.forbidden],
    [404, 'NOT_FOUND', copy.error.gone],
  ])(
    'blocks the confirm after %i %s',
    async (status, code, text) => {
      respond([() => problem(status, code)]);
      mount();
      await fill();
      await confirm();
      expect((await screen.findByRole('alert')).textContent).toContain(text);
      await confirm();
      expect(posts()).toHaveLength(1);
    },
    20_000,
  );

  it('keeps the form after a stale version and sends again', async () => {
    respond([() => problem(409, 'STALE_STATE')]);
    mount();
    await fill();
    await confirm();
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.error.stale,
    );
    await confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts()).toHaveLength(2);
  }, 20_000);

  it('drops an owner the server refuses', async () => {
    respond([() => problem(400, 'OWNER_NOT_ELIGIBLE')]);
    mount();
    await fill();
    await confirm();
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.error.owner,
    );
    expect(screen.getByText(copy.incomplete)).toBeDefined();
  }, 20_000);

  it('rereads the options after a refused owner and offers the new list', async () => {
    let reads = 0;
    respond([() => problem(400, 'OWNER_NOT_ELIGIBLE')], undefined, () => {
      reads += 1;
      return Response.json(
        reads === 1
          ? offered
          : {
              verticals: [
                {
                  id: TARGET,
                  name: 'Крипто',
                  owners: [{ id: ID, fullName: 'Марко Новий' }],
                },
              ],
            },
      );
    });
    mount();
    await fill();
    await confirm();
    await waitFor(() => expect(reads).toBe(2));
    await userEvent.click(
      screen.getByRole('combobox', { name: new RegExp(copy.owner) }),
    );
    await screen.findByRole('option', { name: 'Марко Новий' });
    expect(screen.queryByRole('option', { name: 'Ірина Коваль' })).toBeNull();
  }, 20_000);

  it('reuses the key when a lost answer is retried', async () => {
    respond([() => Promise.reject(new TypeError('offline'))]);
    mount();
    await fill();
    await confirm();
    expect((await screen.findByRole('alert')).textContent).toContain(
      copy.error.network,
    );
    await confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [first, second] = posts();
    expect(second!.key).toBe(first!.key);
  }, 20_000);

  it('offers a retry when the options fail to load', async () => {
    let fail = true;
    respond([], undefined, () =>
      fail ? problem(503, 'UNAVAILABLE') : Response.json(offered),
    );
    mount();
    const [retry] = await screen.findAllByRole('button', {
      name: messages.common.retry,
    });
    fail = false;
    await userEvent.click(retry!);
    await screen.findByRole('combobox', { name: new RegExp(copy.vertical) });
  }, 20_000);

  it.each([
    [409, 'IDEMPOTENCY_KEY_REUSED', 'keyConflict'],
    [409, 'OTHER', 'failed'],
    [400, 'VALIDATION', 'invalid'],
    [429, 'RATE_LIMITED', 'rateLimited'],
    [401, 'MFA_REQUIRED', 'mfaRequired'],
    [500, 'INTERNAL', 'failed'],
  ])('maps %i %s', (status, code, expected) => {
    expect(
      classifyCandidateTransferFailure(new ApiError(status, code, [])),
    ).toBe(expected);
  });
});

describe('refused characters in the transfer reason [D113]', () => {
  const field = () =>
    screen.getByRole('textbox', { name: new RegExp(copy.reason) });

  it('sends nothing, then puts a server refusal on the field', async () => {
    respond([
      () =>
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'body.reason', code: 'custom' }],
          },
          { status: 400 },
        ),
    ]);
    mount();
    await fill();
    fireEvent.change(field(), { target: { value: 'a\u200Bb' } });
    await confirm();
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(posts()).toEqual([]);
    fireEvent.change(field(), { target: { value: 'Дубль' } });
    await confirm();
    await waitFor(() => expect(posts()).toHaveLength(1));
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('Дубль');
  }, 20_000);
});
