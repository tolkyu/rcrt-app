import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DeleteCandidateDialog from '@/components/candidates/delete-candidate-dialog';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.delete;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const ACTOR = '00000000-0000-4000-8000-000000000001';
const success = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock('@/lib/toast', () => ({ toast: { success } }));
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onDeleted = vi.fn<() => void>();
let client: QueryClient;

function mount() {
  client = new QueryClient();
  client.setQueryData(queryKeys.candidatesAll(), { items: [ID] });
  client.setQueryData(queryKeys.candidate(ID), { fullName: 'Ігор' });
  client.setQueryData(queryKeys.candidateHistory(ID, 'all'), { pages: [] });
  client.setQueryData(queryKeys.me(), { user: { id: ACTOR } });
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(DeleteCandidateDialog, {
          candidate: { id: ID, fullName: 'Ігор Бондаренко', version: 3 },
          onClose,
          onDeleted,
          onCloseAutoFocus: () => undefined,
        }),
      }),
    }),
  );
}

const meOf = (id: string) => ({
  user: {
    id,
    email: 'head@fixture.test',
    fullName: 'Керівник',
    timezone: 'Europe/Kyiv',
  },
  roles: [],
  mfaRequired: false,
  grants: [],
});
const reason = () => screen.getByRole('textbox');
const confirm = () => screen.getByRole('button', { name: copy.confirm });
const press = (text: string) => {
  fireEvent.change(reason(), { target: { value: text } });
  fireEvent.click(confirm());
};
const sent = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    body: JSON.parse(String(init?.body)) as unknown,
    key: new Headers(init?.headers).get('Idempotency-Key'),
  }));
const refusal = (status: number, code: string) => () =>
  Promise.resolve(Response.json({ code }, { status }));

beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  onDeleted.mockReset();
  success.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe('delete candidate dialog [STORY-CAND-DEL-1]', () => {
  it('asks for a reason before it sends anything', () => {
    mount();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(confirm());
    press('   ');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the card version and the trimmed reason once, drops the lists and leaves the card', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ id: ID })),
    );
    mount();
    press('  Дубль\nз імпорту  ');
    fireEvent.click(confirm());
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([
      {
        url: `/api/v1/candidates/${ID}/delete`,
        body: { expectedVersion: 3, reason: 'Дубль\nз імпорту' },
        key: expect.any(String) as string,
      },
    ]);
    expect(client.getQueryData(queryKeys.candidatesAll())).toBeUndefined();
  });

  it('reuses the key and the body after a network failure and takes a new key for another reason', async () => {
    fetchMock.mockImplementation(() =>
      Promise.reject(new TypeError('offline')),
    );
    mount();
    press('Дубль');
    await screen.findByText(copy.error.network);
    fireEvent.click(confirm());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await screen.findByText(copy.error.network);
    press('Інша причина');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [first, second, third] = sent();
    expect(second).toEqual(first);
    expect(third!.key).not.toBe(first!.key);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.candidatesAll())).toBeDefined();
  });

  it('removes the card and its history and keeps a late answer out of the cache', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ id: ID })),
    );
    mount();
    press('Дубль');
    let answer: (card: { fullName: string }) => void = () => undefined;
    const late = client
      .fetchQuery({
        queryKey: queryKeys.candidate(ID),
        staleTime: 0,
        queryFn: () =>
          new Promise<{ fullName: string }>((resolve) => {
            answer = resolve;
          }),
      })
      .catch(() => undefined);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    answer({ fullName: 'Ігор' });
    await late;
    expect(client.getQueryData(queryKeys.candidate(ID))).toBeUndefined();
    expect(
      client.getQueryData(queryKeys.candidateHistory(ID, 'all')),
    ).toBeUndefined();
    expect(success).toHaveBeenCalledWith(copy.done);
  });

  it.each([
    ['the same actor', () => Response.json(meOf(ACTOR)), 1],
    ['another actor', () => Response.json(meOf(ID)), 0],
    [
      'a lost session',
      () => Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }),
      0,
    ],
  ] as const)(
    'confirms a delete that finishes after the card was left, for %s',
    async (_, me, toasts) => {
      let finish: (response: Response) => void = () => undefined;
      let checked = 0;
      fetchMock.mockImplementation((url) => {
        if (String(url).endsWith('/me')) {
          checked += 1;
          return Promise.resolve(me());
        }
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      });
      const view = mount();
      press('Дубль');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      view.unmount();
      finish(Response.json({ id: ID }));
      await waitFor(() => expect(checked).toBe(1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(success).toHaveBeenCalledTimes(toasts);
      expect(onDeleted).not.toHaveBeenCalled();
      expect(client.getQueryData(queryKeys.candidate(ID))).toBeUndefined();
    },
  );

  it.each([
    [409, 'CANDIDATE_HAS_ACTIVE_APPLICATIONS', copy.error.blocked, true],
    [403, 'FORBIDDEN', copy.error.forbidden, true],
    [404, 'NOT_FOUND', copy.error.gone, true],
    [409, 'STALE_STATE', copy.error.stale, false],
    [401, 'MFA_REQUIRED', copy.error.mfaRequired, false],
    [429, 'RATE_LIMITED', copy.error.rateLimited, false],
    [400, 'VALIDATION_FAILED', copy.error.invalid, false],
    [409, 'IDEMPOTENCY_KEY_REUSED', copy.error.keyConflict, false],
    [500, 'INTERNAL', copy.error.failed, false],
  ] as const)(
    'explains %i %s and stays open',
    async (status, code, text, blocked) => {
      fetchMock.mockImplementation(refusal(status, code));
      mount();
      press('Дубль');
      await screen.findByText(text);
      expect(confirm().getAttribute('aria-disabled')).toBe(
        blocked ? 'true' : null,
      );
      expect(onDeleted).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    },
  );
});

describe('refused characters in the delete reason [D113]', () => {
  it('sends nothing, keeps the text and focuses the field', async () => {
    mount();
    press('a\u200Bb');
    await waitFor(() =>
      expect(reason().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(reason());
    expect((reason() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('puts a server refusal on the field', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'body.reason', code: 'custom' }],
          },
          { status: 400 },
        ),
      ),
    );
    mount();
    press('Дубль');
    await waitFor(() =>
      expect(reason().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(reason());
    expect((reason() as HTMLTextAreaElement).value).toBe('Дубль');
    expect(screen.queryByText(copy.error.invalid)).toBeNull();
  });
});
