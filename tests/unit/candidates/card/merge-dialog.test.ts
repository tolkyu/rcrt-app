import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
import MergeCandidateDialog from '@/components/candidates/merge-candidate-dialog';
import { ApiError } from '@/lib/api-client';
import {
  classifyCandidateMergeFailure,
  mergeSides,
} from '@/lib/candidate-merge-request';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.merge;
const HERE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER = '11111111-1111-4111-8111-111111111111';
const VERTICAL = '22222222-2222-4222-8222-222222222222';
const OLD = '2026-10-01T09:00:00.000Z';
const NEW = '2026-11-15T09:00:00.000Z';
const toasts = vi.hoisted(() => ({
  success: vi.fn<(text: string) => void>(),
  error: vi.fn<(text: string) => void>(),
}));
vi.mock('@/lib/toast', () => ({ toast: toasts }));
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onMergedAway = vi.fn<(id: string) => void>();
let client: QueryClient;

const card = (over: Partial<CandidateCard> = {}): CandidateCard => ({
  id: HERE,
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
  lastActivityAt: NEW,
  version: 4,
  photoFileId: null,
  verticalId: VERTICAL,
  canAddToVacancy: false,
  canEdit: false,
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: true,
  createdAt: NEW,
  applications: [],
  ...over,
});
const other = (over: Partial<CandidateCard> = {}) =>
  card({
    id: OTHER,
    publicNo: '2',
    fullName: 'Ігор Б.',
    version: 7,
    createdAt: OLD,
    ...over,
  });
const item = (row: CandidateCard) => ({
  id: row.id,
  publicNo: row.publicNo,
  fullName: row.fullName,
  currentTitle: null,
  currentCompany: null,
  owner: row.owner,
  sourceChannel: 'OTHER',
  tags: [],
  applications: [],
  lastActivityAt: row.lastActivityAt,
});
const problem = (status: number, code: string) =>
  Response.json({ type: 'urn:hris:problem:x', status, code }, { status });

function respond(
  second: CandidateCard,
  posts: (() => Response | Promise<Response>)[] = [],
) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/candidates/search'))
      return Response.json({
        items: [item(card()), item(second)],
        nextCursor: null,
      });
    if (init?.method === 'POST')
      return posts.shift()?.() ?? Response.json(second);
    return Response.json(second);
  });
}

const calls = (suffix: string) =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith(suffix))
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String(init?.body)) as unknown,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    }));
const merges = () => calls('/merge');

function mount(current = card()) {
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(MergeCandidateDialog, {
          candidate: current,
          onClose,
          onMergedAway,
          onCloseAutoFocus: () => undefined,
        }),
      }),
    }),
  );
}

const reason = () =>
  screen.getByRole('textbox', { name: new RegExp(copy.reason) });
const confirm = () =>
  userEvent.click(screen.getByRole('button', { name: copy.confirm }));
const pick = async () => {
  await userEvent.type(
    screen.getByRole('searchbox', { name: new RegExp(copy.search) }),
    'Ігор',
  );
  await userEvent.click(
    await screen.findByRole('button', { name: /Ігор Б\./ }),
  );
  await screen.findByText(copy.stays);
};
const fill = async () => {
  await pick();
  await userEvent.type(reason(), 'Той самий кандидат');
};

beforeAll(async () => {
  await Promise.all([
    import('@/lib/schemas/candidate-card'),
    import('@/lib/schemas/candidate'),
  ]);
}, 30_000);
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetchMock.mockReset();
  toasts.success.mockReset();
  onClose.mockReset();
  onMergedAway.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('which record stays [D156]', () => {
  it.each([
    ['the older one', { id: 'b', createdAt: NEW }, OLD, 'a'],
    [
      'the older one, whatever the order',
      { id: 'b', createdAt: OLD },
      NEW,
      'b',
    ],
    ['the lower id on a tie', { id: 'b', createdAt: OLD }, OLD, 'a'],
  ])('keeps %s', (_name, first, createdAt, winner) => {
    expect(mergeSides(first, { id: 'a', createdAt })?.winner.id).toBe(winner);
  });

  it('decides nothing without both creation times', () => {
    expect(mergeSides({ id: 'a', createdAt: OLD }, { id: 'b' })).toBeNull();
  });
});

describe('merge failures', () => {
  it.each([
    [409, 'MERGE_ACTIVE_SAME_GROUP', 'sameGroup'],
    [409, 'MERGE_CROSS_VERTICAL', 'crossVertical'],
    [409, 'STALE_STATE', 'stale'],
    [409, 'IDEMPOTENCY_KEY_REUSED', 'keyConflict'],
    [400, 'MERGE_TARGET_NOT_OLDER', 'invalid'],
    [401, 'MFA_REQUIRED', 'mfaRequired'],
    [403, 'FORBIDDEN', 'forbidden'],
    [404, 'NOT_FOUND', 'gone'],
    [429, 'RATE_LIMITED', 'rateLimited'],
    [500, 'INTERNAL', 'failed'],
  ])('maps %i %s', (status, code, expected) => {
    expect(
      classifyCandidateMergeFailure(new ApiError(status, code, undefined)),
    ).toBe(expected);
  });

  it('maps a lost connection', () => {
    expect(classifyCandidateMergeFailure(new TypeError('offline'))).toBe(
      'network',
    );
  });
});

describe('merge dialog [STORY-CAND-02-3, CAND-02]', () => {
  it('searches the same vertical and never offers the open record', async () => {
    respond(other());
    mount();
    await userEvent.type(
      screen.getByRole('searchbox', { name: new RegExp(copy.search) }),
      'Ігор',
    );
    await screen.findByRole('button', { name: /Ігор Б\./ });
    expect(
      screen.queryByRole('button', { name: /Ігор Бондаренко · №1/ }),
    ).toBeNull();
    expect(calls('/candidates/search')[0]!.body).toMatchObject({
      q: 'Ігор',
      filters: { verticalId: VERTICAL },
    });
  }, 20_000);

  it('sends nothing before the second record and the reason are given', async () => {
    respond(other());
    mount();
    expect(screen.getByText(copy.incomplete)).toBeDefined();
    await confirm();
    await pick();
    await confirm();
    expect(merges()).toEqual([]);
  }, 20_000);

  it('merges the open newer record into the older one and leaves for it', async () => {
    respond(other());
    mount();
    await fill();
    expect(screen.getByText(/№2 · створено 01\.10\.2026/)).toBeDefined();
    expect(screen.getByText(copy.irreversible)).toBeDefined();
    await confirm();
    await waitFor(() => expect(onMergedAway).toHaveBeenCalledWith(OTHER));
    expect(merges()).toEqual([
      {
        url: `/api/v1/candidates/${HERE}/merge`,
        body: {
          intoCandidateId: OTHER,
          expectedVersion: 4,
          intoExpectedVersion: 7,
          reason: 'Той самий кандидат',
        },
        key: expect.any(String) as string,
      },
    ]);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(copy.done));
  }, 20_000);

  it('keeps the open older record and merges the newer one into it', async () => {
    respond(other({ createdAt: NEW }), [() => Response.json(card())]);
    mount(card({ createdAt: OLD }));
    await fill();
    await confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(merges()[0]).toMatchObject({
      url: `/api/v1/candidates/${OTHER}/merge`,
      body: {
        intoCandidateId: HERE,
        expectedVersion: 7,
        intoExpectedVersion: 4,
      },
    });
    expect(onMergedAway).not.toHaveBeenCalled();
  }, 20_000);

  it('sends one request on a double press', async () => {
    let release: (response: Response) => void = () => undefined;
    respond(other(), [
      () => new Promise<Response>((resolve) => (release = resolve)),
    ]);
    mount();
    await fill();
    const button = screen.getByRole('button', { name: copy.confirm });
    button.click();
    button.click();
    await waitFor(() => expect(merges()).toHaveLength(1));
    release(Response.json(other()));
    await waitFor(() => expect(onMergedAway).toHaveBeenCalledTimes(1));
    expect(merges()).toHaveLength(1);
  }, 20_000);

  it('keeps the key for a repeat and takes a new one for a changed reason', async () => {
    respond(other(), [
      () => problem(500, 'INTERNAL'),
      () => problem(500, 'INTERNAL'),
      () => problem(500, 'INTERNAL'),
    ]);
    mount();
    await fill();
    await confirm();
    await screen.findByText(copy.error.failed);
    await confirm();
    await waitFor(() => expect(merges()).toHaveLength(2));
    await screen.findByText(copy.error.failed);
    await userEvent.type(reason(), ' ще');
    await confirm();
    await waitFor(() => expect(merges()).toHaveLength(3));
    const keys = merges().map((call) => call.key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  }, 20_000);

  it.each([
    [409, 'MERGE_ACTIVE_SAME_GROUP', copy.error.sameGroup],
    [409, 'STALE_STATE', copy.error.stale],
    [404, 'NOT_FOUND', copy.error.gone],
    [401, 'MFA_REQUIRED', copy.error.mfaRequired],
  ])(
    'explains %i %s and keeps the dialog',
    async (status, code, text) => {
      respond(other(), [() => problem(status, code)]);
      mount();
      await fill();
      await confirm();
      await screen.findByText(text);
      expect(onClose).not.toHaveBeenCalled();
      expect(onMergedAway).not.toHaveBeenCalled();
      expect(reason()).toHaveProperty('value', 'Той самий кандидат');
    },
    20_000,
  );

  it('refuses a record the caller may not merge', async () => {
    respond(other({ canMerge: false }));
    mount();
    await userEvent.type(
      screen.getByRole('searchbox', { name: new RegExp(copy.search) }),
      'Ігор',
    );
    await userEvent.click(
      await screen.findByRole('button', { name: /Ігор Б\./ }),
    );
    await screen.findByText(copy.error.forbidden);
    expect(screen.queryByText(copy.stays)).toBeNull();
  }, 20_000);
});
