import { CandidateActionHistory } from '@/components/candidates/candidate-action-opening';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { queryKeys } from '@/lib/query-keys';
import { meSchema } from '@/lib/schemas/me';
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
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useLayoutEffect, useState } from 'react';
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
  canSubmitToPosition: false,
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

const fixtureGrants = meSchema.shape.grants.parse([
  {
    permission: 'candidate.read',
    scope: 'GLOBAL',
    stage: null,
    verticalIds: null,
  },
]);
function mount(mode: 'set' | 'clear', beforeMount?: () => void) {
  const candidate = card({
    formerEmployee: mode === 'clear',
    canClearFormerEmployee: mode === 'clear',
  });
  client.setQueryData(queryKeys.candidate(ID), candidate);
  client.setQueryData(
    queryKeys.me(),
    meSchema.parse({
      user: {
        id: VERTICAL,
        email: 'viewer@demo',
        fullName: 'Viewer',
        timezone: 'UTC',
      },
      roles: [],
      grants: fixtureGrants,
      mfaRequired: false,
    }),
  );
  const opening = {
    candidateId: ID,
    version: 4,
    mode,
    allowed: true,
    formerEmployee: candidate.formerEmployee,
    token: crypto.randomUUID(),
  };
  const history = new CandidateActionHistory(client, opening);
  beforeMount?.();
  function Fixture() {
    const [closed, setClosed] = useState(false);
    const authority = useCandidateCardAccess({
      candidateId: ID,
      grants: fixtureGrants,
      readKeys: [queryKeys.candidate(ID)],
      clearLocal: () => setClosed(true),
      refresh: () => {},
    });
    useLayoutEffect(() => () => history.dispose(), []);
    return closed
      ? null
      : createElement(FormerEmployeeDialog, {
          mode,
          candidate,
          opening,
          history,
          authority,
          onClose,
          onCloseAutoFocus: () => undefined,
        });
  }
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(Fixture),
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

  it('reports a real conflict and retires the private date', async () => {
    respond([() => problem(409, 'STALE_STATE')]);
    mount('set');
    date('2026-10-01');
    await press(copy.set.confirm);
    await screen.findByText(copy.error.stale);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(new RegExp(copy.leftOn))).toBeNull();
    expect(
      screen.getByRole('button', { name: messages.common.close }),
    ).toBeDefined();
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

it('retires a typed date on version transient without resurrecting private state', async () => {
  respond();
  mount('set');
  date('2026-10-01');
  act(() => {
    client.setQueryData(queryKeys.candidate(ID), card({ version: 5 }));
    client.setQueryData(queryKeys.candidate(ID), card());
  });
  await screen.findByText(copy.error.stale);
  expect(screen.queryByLabelText(new RegExp(copy.leftOn))).toBeNull();
  expect(screen.queryByText(card().fullName)).toBeNull();
  expect(
    screen.getByRole('button', { name: messages.common.close }),
  ).toBeDefined();
});
it('sends no late write after cancel barrier and dismissal', async () => {
  respond();
  const view = mount('set');
  date('2026-10-01');
  let release = () => {};
  const barrier = new Promise<void>((done) => {
    release = done;
  });
  vi.spyOn(client, 'cancelQueries').mockImplementationOnce(() => barrier);
  await press(copy.set.confirm);
  view.unmount();
  await act(async () => {
    release();
    await barrier;
  });
  expect(writes()).toEqual([]);
});

it.each(['actor', 'grants'])(
  'blocks dispatch after held cancellation and %s retirement',
  async (kind) => {
    respond();
    mount('set');
    date('2026-10-01');
    let release = () => {};
    const barrier = new Promise<void>((done) => {
      release = done;
    });
    vi.spyOn(client, 'cancelQueries').mockImplementationOnce(() => barrier);
    await press(copy.set.confirm);
    const me = client.getQueryData(queryKeys.me());
    act(() =>
      client.setQueryData(
        queryKeys.me(),
        kind === 'actor'
          ? {
              ...meSchema.parse(me),
              user: { ...meSchema.parse(me).user, id: ID },
            }
          : {
              ...meSchema.parse(me),
              grants: [],
            },
      ),
    );
    await act(async () => {
      release();
      await barrier;
    });
    expect(writes()).toEqual([]);
  },
);
it.each(['actor', 'grants', 'navigation'])(
  'retains cleanup but no private publication or UI after held response and %s',
  async (kind) => {
    let release = (response: Response) => {
      void response;
    };
    const held = new Promise<Response>((done) => {
      release = done;
    });
    respond([() => held]);
    const view = mount('set');
    date('2026-10-01');
    await press(copy.set.confirm);
    await waitFor(() => expect(writes()).toHaveLength(1));
    const me = meSchema.parse(client.getQueryData(queryKeys.me()));
    if (kind === 'navigation') view.unmount();
    else
      act(() => {
        client.setQueryData(
          queryKeys.me(),
          kind === 'actor'
            ? { ...me, user: { ...me.user, id: ID } }
            : {
                ...me,
                grants: [],
              },
        );
        client.setQueryData(queryKeys.me(), me);
      });
    const invalidated = vi.spyOn(client, 'invalidateQueries');
    await act(async () => {
      release(Response.json(stored()));
      await held;
    });
    await waitFor(() =>
      expect(invalidated).toHaveBeenCalledWith({
        queryKey: queryKeys.candidatesAll(),
      }),
    );
    expect(client.getQueryData(queryKeys.candidate(ID))).not.toEqual(stored());
    expect(onClose).not.toHaveBeenCalled();
    expect(toasts.success).not.toHaveBeenCalled();
  },
);
it.each(['capability', 'former'])(
  'retires %s transient after typing',
  async (kind) => {
    respond();
    mount('set');
    date('2026-10-01');
    act(() => {
      client.setQueryData(
        queryKeys.candidate(ID),
        card(
          kind === 'capability'
            ? { canSetFormerEmployee: false }
            : { formerEmployee: true },
        ),
      );
      client.setQueryData(queryKeys.candidate(ID), card());
    });
    await screen.findByText(copy.error.stale);
    expect(screen.queryByLabelText(new RegExp(copy.leftOn))).toBeNull();
  },
);
it('preserves a draft on benign equal canonical refresh', async () => {
  respond();
  mount('set');
  date('2026-10-01');
  act(() => client.setQueryData(queryKeys.candidate(ID), card()));
  expect(screen.getByLabelText(new RegExp(copy.leftOn))).toHaveProperty(
    'value',
    '2026-10-01',
  );
});

it('starts no reconciliation read after retirement while a stale response is held', async () => {
  let release = (response: Response) => {
    void response;
  };
  const held = new Promise<Response>((done) => {
    release = done;
  });
  respond([() => held]);
  const view = mount('set');
  date('2026-10-01');
  await press(copy.set.confirm);
  await waitFor(() => expect(writes()).toHaveLength(1));
  view.unmount();
  await act(async () => {
    release(problem(409, 'STALE_STATE'));
    await held;
  });
  expect(
    fetchMock.mock.calls.filter(
      ([, init]) => init?.method !== 'PUT' && init?.method !== 'DELETE',
    ),
  ).toHaveLength(0);
});
it('keeps terminal feedback through refresh and starts a fresh draft only on reopen', async () => {
  respond([() => problem(403, 'FORBIDDEN')]);
  const view = mount('set');
  date('2026-10-01');
  await press(copy.set.confirm);
  await screen.findByText(copy.error.forbidden);
  act(() => client.setQueryData(queryKeys.candidate(ID), card()));
  expect(screen.queryByLabelText(new RegExp(copy.leftOn))).toBeNull();
  expect(
    screen.getByRole('button', { name: messages.common.close }),
  ).toBeDefined();
  view.unmount();
  mount('set');
  expect(screen.getByLabelText(new RegExp(copy.leftOn))).toHaveProperty(
    'value',
    '',
  );
});

it.each(['version', 'capability', 'former'])(
  'keeps pre-first-mount %s transient terminal using the parent history',
  async (kind) => {
    respond();
    mount('set', () => {
      client.setQueryData(
        queryKeys.candidate(ID),
        card(
          kind === 'version'
            ? { version: 5 }
            : kind === 'capability'
              ? { canSetFormerEmployee: false }
              : { formerEmployee: true },
        ),
      );
      client.setQueryData(queryKeys.candidate(ID), card());
    });
    await screen.findByText(copy.error.stale);
    expect(screen.queryByLabelText(new RegExp(copy.leftOn))).toBeNull();
    expect(writes()).toEqual([]);
  },
);

describe('refused characters in the clear reason [D113]', () => {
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
    mount('clear');
    fireEvent.change(field(), { target: { value: 'a\u200Bb' } });
    await press(copy.clear.confirm);
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(writes()).toEqual([]);
    fireEvent.change(field(), { target: { value: 'Дубль' } });
    await press(copy.clear.confirm);
    await waitFor(() => expect(writes()).toHaveLength(1));
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('Дубль');
  });
});
