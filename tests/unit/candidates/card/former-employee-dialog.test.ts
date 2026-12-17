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
import FormerEmployeeDialog from '@/components/candidates/former-employee-dialog';
import { ApiError } from '@/lib/api-client';
import { classifyFormerEmployeeFailure } from '@/lib/candidate-flag-request';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.former;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const VERTICAL = '22222222-2222-4222-8222-222222222222';
const toasts = vi.hoisted(() => ({
  success: vi.fn<(text: string) => void>(),
  error: vi.fn<(text: string) => void>(),
}));
vi.mock('@/lib/toast', () => ({ toast: toasts }));
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
let client: QueryClient;

const card = (over: Partial<CandidateCard> = {}): CandidateCard => ({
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
  owner: { id: VERTICAL, fullName: 'Олена Мельник', isActive: true },
  lastActivityAt: '2026-12-10T09:30:00.000Z',
  version: 4,
  photoFileId: null,
  verticalId: VERTICAL,
  canAddToVacancy: false,
  canEdit: false,
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: true,
  canClearFormerEmployee: false,
  canMerge: false,
  formerEmployee: false,
  formerEmployeeLeftOn: null,
  applications: [],
  ...over,
});
const stored = () =>
  card({
    formerEmployee: true,
    formerEmployeeLeftOn: '2026-10-01',
    version: 5,
  });
const problem = (status: number, code: string) =>
  Response.json({ type: 'urn:hris:problem:x', status, code }, { status });

function respond(
  writes: (() => Response | Promise<Response>)[] = [],
  read: () => Response = () => Response.json(card()),
) {
  fetchMock.mockImplementation(async (_input, init) =>
    init?.method === 'PUT' || init?.method === 'DELETE'
      ? (writes.shift()?.() ?? Response.json(stored()))
      : read(),
  );
}

const writes = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PUT' || init?.method === 'DELETE')
    .map(([url, init]) => ({
      method: init?.method,
      url: String(url),
      body: JSON.parse(String(init?.body)) as unknown,
    }));

function mount(mode: 'set' | 'clear') {
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(FormerEmployeeDialog, {
          mode,
          candidate: card(),
          onClose,
          onCloseAutoFocus: () => undefined,
        }),
      }),
    }),
  );
}

const date = (value: string) =>
  fireEvent.change(screen.getByLabelText(new RegExp(copy.leftOn)), {
    target: { value },
  });
const reason = (value: string) =>
  userEvent.type(
    screen.getByRole('textbox', { name: new RegExp(copy.reason) }),
    value,
  );
const press = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));

beforeAll(async () => {
  await import('@/lib/schemas/candidate-card');
}, 30_000);
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetchMock.mockReset();
  toasts.success.mockReset();
  onClose.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('former-employee failures', () => {
  it.each([
    [409, 'STALE_STATE', 'stale'],
    [409, 'FORMER_EMPLOYEE_ALREADY_SET', 'alreadySet'],
    [400, 'VALIDATION_FAILED', 'invalid'],
    [401, 'MFA_REQUIRED', 'mfaRequired'],
    [403, 'SELF_BENEFIT_FORBIDDEN', 'forbidden'],
    [404, 'NOT_FOUND', 'gone'],
    [429, 'RATE_LIMITED', 'rateLimited'],
    [500, 'INTERNAL', 'failed'],
  ])('maps %i %s', (status, code, expected) => {
    expect(
      classifyFormerEmployeeFailure(new ApiError(status, code, undefined)),
    ).toBe(expected);
  });
});

describe('set «Колишній працівник» [STORY-CAND-05-1, D66, D158]', () => {
  it('needs a leave date that is not in the future', async () => {
    respond();
    mount('set');
    expect(screen.getByText(copy.incomplete)).toBeDefined();
    await press(copy.set.confirm);
    date('2999-01-01');
    expect(screen.getByText(copy.dateInvalid)).toBeDefined();
    await press(copy.set.confirm);
    expect(writes()).toEqual([]);
  });

  it('puts the date with the card version once on a double press', async () => {
    respond();
    mount('set');
    date('2026-10-01');
    const button = screen.getByRole('button', { name: copy.set.confirm });
    button.click();
    button.click();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes()).toEqual([
      {
        method: 'PUT',
        url: `/api/v1/candidates/${ID}/former-employee`,
        body: { expectedVersion: 4, leftOn: '2026-10-01' },
      },
    ]);
    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith(copy.set.done),
    );
  });

  it('treats a conflict after its own stored write as success', async () => {
    respond([() => problem(409, 'STALE_STATE')], () => Response.json(stored()));
    mount('set');
    date('2026-10-01');
    await press(copy.set.confirm);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('reports a real conflict and keeps the date', async () => {
    respond([() => problem(409, 'STALE_STATE')]);
    mount('set');
    date('2026-10-01');
    await press(copy.set.confirm);
    await screen.findByText(copy.error.stale);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(new RegExp(copy.leftOn))).toHaveProperty(
      'value',
      '2026-10-01',
    );
  });

  it.each([
    [404, 'NOT_FOUND', copy.error.gone],
    [403, 'FORBIDDEN', copy.error.forbidden],
  ])('explains %i %s', async (status, code, text) => {
    respond([() => problem(status, code)]);
    mount('set');
    date('2026-10-01');
    await press(copy.set.confirm);
    await screen.findByText(text);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('clear the flag [STORY-CAND-05-1, D66, D113]', () => {
  it('needs a reason and deletes with it', async () => {
    respond([() => Response.json(card({ version: 5 }))]);
    mount('clear');
    await press(copy.clear.confirm);
    expect(writes()).toEqual([]);
    await reason('Помилкова позначка');
    await press(copy.clear.confirm);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes()).toEqual([
      {
        method: 'DELETE',
        url: `/api/v1/candidates/${ID}/former-employee`,
        body: { expectedVersion: 4, reason: 'Помилкова позначка' },
      },
    ]);
  });

  it('asks for the second factor', async () => {
    respond([() => problem(401, 'MFA_REQUIRED')]);
    mount('clear');
    await reason('Помилкова позначка');
    await press(copy.clear.confirm);
    await screen.findByText(copy.error.mfaRequired);
  });
});
