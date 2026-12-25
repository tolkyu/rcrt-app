import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CandidateComments from '@/components/candidates/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.comments;
const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const APPLICATION = '10000000-0000-4000-8000-000000000001';
const SECOND = '10000000-0000-4000-8000-000000000002';
const uid = (n: number) =>
  `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const comment = (n: number, over: Record<string, unknown> = {}) => ({
  id: uid(n),
  author: {
    userId: uid(900),
    fullName: 'Олена Мельник',
    role: 'HEAD_RECRUITER',
    active: true,
  },
  createdAt: `2026-11-12T12:${String(n % 60).padStart(2, '0')}:00.000Z`,
  body: `Коментар ${n}`,
  deleted: false,
  edited: false,
  mentions: [],
  canEdit: false,
  canDelete: false,
  ...over,
});
const page = (
  items: unknown[],
  nextCursor: string | null = null,
  closedNotice = false,
) => Response.json({ items, nextCursor, closedNotice });
const problem = (status: number, code: string) =>
  Response.json({ code }, { status });

type Sent = { body: string; key: string | null };
let sent: Sent[];
let gets: string[];
let onGet: (url: URL) => Response | Promise<Response>;
let onPost: (body: string) => Response | Promise<Response>;
let client: QueryClient;
const invalidated: unknown[] = [];

beforeEach(() => {
  sent = [];
  gets = [];
  invalidated.length = 0;
  onGet = () => page([]);
  onPost = (body) => Response.json(comment(50, { body }), { status: 201 });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), 'https://example.org');
      if (init?.method === 'POST') {
        const { body } = JSON.parse(String(init.body)) as { body: string };
        sent.push({
          body,
          key: new Headers(init.headers).get('Idempotency-Key'),
        });
        return onPost(body);
      }
      gets.push(url.pathname + url.search);
      return onGet(url);
    }),
  );
  window.scrollBy = vi.fn();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  client.setQueryData(queryKeys.me(), {
    user: { id: uid(900), fullName: 'Марія Шевченко' },
  });
  const invalidate = client.invalidateQueries.bind(client);
  vi.spyOn(client, 'invalidateQueries').mockImplementation(
    (filters, options) => {
      invalidated.push(filters?.queryKey);
      return invalidate(filters, options);
    },
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

type Props = { applicationId?: string | undefined; canWrite?: boolean };
const tree = (props: Props) =>
  createElement(QueryClientProvider, {
    client,
    children: createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(CandidateComments, {
        candidateId: CANDIDATE,
        applicationId: APPLICATION,
        canWrite: true,
        access: { state: { kind: 'readable' }, enabled: () => true },
        ...props,
      }),
    }),
  });
const mount = (props: Props = {}) => {
  const view = render(tree(props));
  return { ...view, update: (next: Props) => view.rerender(tree(next)) };
};

const field = () =>
  screen.findByRole('textbox', {
    name: copy.field,
  }) as Promise<HTMLTextAreaElement>;
const type = async (value: string) =>
  fireEvent.change(await field(), { target: { value } });
const send = () =>
  fireEvent.click(screen.getByRole('button', { name: copy.send }));
const shortcut = async (extra: Record<string, unknown> = {}) =>
  fireEvent.keyDown(await field(), { key: 'Enter', ctrlKey: true, ...extra });
const rows = () =>
  [...document.querySelectorAll('li[data-comment]')].map(
    (row) => row.textContent ?? '',
  );

describe('reading comments [STORY-CAND-04-2]', () => {
  it('shows the empty text, the composer and both hints', async () => {
    mount();
    expect(await screen.findByText(copy.empty)).toBeTruthy();
    const input = await field();
    expect(input.placeholder).toBe(copy.placeholder);
    const hints = document.getElementById(
      input.getAttribute('aria-describedby')!,
    )!;
    expect(hints.textContent).toContain(copy.hintReaders);
    expect(hints.textContent).toContain(copy.hintPrivacy);
    expect(screen.queryByText(copy.hintClosed)).toBeNull();
  });

  it('tells a writer on a closed application what the Team Lead will not see', async () => {
    onGet = () => page([], null, true);
    mount();
    expect(await screen.findByText(copy.hintClosed)).toBeTruthy();
  });

  it('lists oldest first with author, role and marks, and offers no menu', async () => {
    onGet = () =>
      page([
        comment(3, { body: null, deleted: true }),
        comment(2, {
          edited: true,
          author: {
            userId: uid(901),
            fullName: 'Василь Мороз',
            role: 'TEAM_LEAD',
            active: false,
          },
        }),
        comment(1, {
          body: '@Василь Мороз подивись',
          mentions: [{ userId: uid(901), fullName: 'Василь Мороз' }],
        }),
      ]);
    mount();
    await screen.findByText(copy.deleted);
    const [first, second, third] = rows();
    expect(first).toContain('Керівник рекрутингу');
    expect(first).toContain('12.11, 14:01');
    expect(second).toContain('Тімлід · неактивний');
    expect(second).toContain(copy.edited);
    expect(third).toContain(copy.deleted);
    expect(screen.getByText('@Василь Мороз').className).toContain(
      'font-medium',
    );
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      copy.send,
    ]);
  });

  it('loads older comments above and focuses the first of them', async () => {
    onGet = (url) =>
      url.searchParams.get('cursor') === 'next'
        ? page([comment(2), comment(1)])
        : page([comment(4), comment(3)], 'next');
    mount();
    fireEvent.click(await screen.findByRole('button', { name: copy.loadMore }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows()[0]).toContain('Коментар 1');
    expect(document.activeElement?.textContent).toContain('Коментар 1');
    expect(screen.queryByRole('button', { name: copy.loadMore })).toBeNull();
  });

  it('keeps the loaded comments when an older page fails and retries it', async () => {
    let fail = true;
    onGet = (url) => {
      if (!url.searchParams.get('cursor')) return page([comment(4)], 'next');
      return fail ? problem(500, 'INTERNAL') : page([comment(1)]);
    };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: copy.loadMore }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(rows()).toHaveLength(1);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: copy.retry }));
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it('offers a retry when the list cannot load', async () => {
    let fail = true;
    onGet = () => (fail ? problem(500, 'INTERNAL') : page([comment(1)]));
    mount();
    expect(
      await screen.findByText(copy.loadError, {}, { timeout: 10_000 }),
    ).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: copy.retry }));
    expect(await screen.findByText('Коментар 1')).toBeTruthy();
  });

  it('renders nothing when the application is not readable and checks the card again', async () => {
    onGet = () => problem(404, 'NOT_FOUND');
    mount();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: copy.title })).toBeNull(),
    );
    expect(invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });

  it('explains the talent pool and asks for nothing', () => {
    mount({ applicationId: undefined });
    expect(screen.getByText(copy.pool)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(gets).toEqual([]);
  });

  it('gives no composer to a reader without the right to write', async () => {
    mount({ canWrite: false });
    await screen.findByText(copy.empty);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('writing a comment [STORY-CAND-04-3]', () => {
  it('sends once for a double press and shows the comment at once', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    onPost = async (body) => {
      await held;
      return Response.json(comment(50, { body }), { status: 201 });
    };
    mount();
    await type('Добрий кандидат');
    send();
    send();
    await shortcut();
    const pending = await waitFor(() => {
      const row = document.querySelector('li[aria-busy="true"]');
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });
    expect(pending.textContent).toContain('Марія Шевченко');
    expect(within(pending).getByRole('status').textContent).toBe(copy.sending);
    expect((await field()).value).toBe('');
    onGet = () => page([comment(50, { body: 'Добрий кандидат' })]);
    release();
    await waitFor(() =>
      expect(document.querySelector('li[aria-busy="true"]')).toBeNull(),
    );
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(invalidated).toContainEqual(queryKeys.comments(APPLICATION));
    expect(invalidated).toContainEqual(
      queryKeys.candidateHistoryAll(CANDIDATE),
    );
  });

  it('leaves Enter and composing input to the field', async () => {
    mount();
    await type('Текст');
    await shortcut({ ctrlKey: false });
    await shortcut({ isComposing: true });
    expect(sent).toEqual([]);
    await shortcut({ ctrlKey: false, metaKey: true });
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it.each([
    ['only spaces', '   \n ', copy.required],
    [
      'too long a text',
      'а'.repeat(2001),
      copy.tooLong.replace('{max}', '2000'),
    ],
  ])('refuses %s on the field and keeps it', async (_name, value, message) => {
    mount();
    await type(value);
    send();
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect((await field()).value).toBe(value);
    expect(sent).toEqual([]);
  });

  it.each([
    ['400', () => problem(400, 'VALIDATION_FAILED')],
    ['403', () => problem(403, 'FORBIDDEN')],
    ['409', () => problem(409, 'IDEMPOTENCY_KEY_REUSED')],
    ['429', () => problem(429, 'RATE_LIMITED')],
    ['500', () => problem(500, 'INTERNAL')],
    ['network', () => Promise.reject(new TypeError('offline'))],
  ])(
    'gives the text back after a %s failure and retries with the same key',
    async (_name, reply) => {
      onPost = reply;
      mount();
      await type('Перший');
      send();
      expect(await screen.findByText(copy.saveError)).toBeTruthy();
      expect((await field()).value).toBe('Перший');
      expect(document.querySelector('li[data-comment]')).toBeNull();
      send();
      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[1]!.key).toBe(sent[0]!.key);
      await screen.findByText(copy.saveError);
      await type('Перший, змінений');
      send();
      await waitFor(() => expect(sent).toHaveLength(3));
      expect(sent[2]!.key).not.toBe(sent[0]!.key);
    },
  );

  it('puts a failed text before what was typed since', async () => {
    let fail!: () => void;
    onPost = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    mount();
    await type('Перший');
    send();
    await type('Другий');
    await waitFor(() => expect(sent).toHaveLength(1));
    fail();
    await screen.findByText(copy.saveError);
    expect((await field()).value).toBe('Перший\nДругий');
  });

  it('keeps one draft for each application', async () => {
    const view = mount();
    await type('Для першої');
    view.update({ applicationId: SECOND });
    await waitFor(async () => expect((await field()).value).toBe(''));
    view.update({ applicationId: APPLICATION });
    await waitFor(async () => expect((await field()).value).toBe('Для першої'));
  });

  it('drops the draft when the application is gone at send time', async () => {
    onPost = () => {
      onGet = () => problem(404, 'NOT_FOUND');
      return problem(404, 'NOT_FOUND');
    };
    mount();
    await type('Зайве');
    send();
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });
});

describe('the thread while requests overlap [CAND-04]', () => {
  it('keeps focus in the composer after a failed older page', async () => {
    let newest = [comment(4), comment(3)];
    onGet = (url) =>
      url.searchParams.get('cursor')
        ? problem(500, 'INTERNAL')
        : page(newest, 'next');
    mount();
    fireEvent.click(await screen.findByRole('button', { name: copy.loadMore }));
    await screen.findByRole('alert');
    const input = await field();
    input.focus();
    newest = [comment(5), comment(4)];
    await client.refetchQueries({ queryKey: queryKeys.comments(APPLICATION) });
    await waitFor(() => expect(rows()[1]).toContain('Коментар 5'));
    expect(document.activeElement).toBe(input);
  });

  it('shows a comment once when a refetch brings it before the send answers', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const saved = comment(50, { body: 'Двічі не треба' });
    let items = [comment(1, { body: 'Двічі не треба' })];
    onGet = () => page(items);
    onPost = async () => {
      await held;
      return Response.json(saved, { status: 201 });
    };
    mount();
    await screen.findByText('Двічі не треба');
    await type('  Двічі не треба ');
    send();
    await waitFor(() => expect(rows()).toHaveLength(2));
    items = [saved, ...items];
    await client.refetchQueries({ queryKey: queryKeys.comments(APPLICATION) });
    await waitFor(() =>
      expect(document.querySelector('li[aria-busy="true"]')).toBeNull(),
    );
    expect(rows()).toHaveLength(2);
    release();
  });

  it('keeps a failed text with its own application after a switch', async () => {
    let fail!: () => void;
    onPost = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    const view = mount();
    await type('Лише для першої');
    send();
    await waitFor(() => expect(sent).toHaveLength(1));
    view.update({ applicationId: SECOND });
    await waitFor(async () => expect((await field()).value).toBe(''));
    expect(document.querySelector('li[aria-busy="true"]')).toBeNull();
    fail();
    await waitFor(() =>
      expect(invalidated).toContainEqual(queryKeys.comments(APPLICATION)),
    );
    expect((await field()).value).toBe('');
    expect(screen.queryByText(copy.saveError)).toBeNull();
    view.update({ applicationId: APPLICATION });
    await waitFor(async () =>
      expect((await field()).value).toBe('Лише для першої'),
    );
    expect(screen.getByText(copy.saveError)).toBeTruthy();
  });
});
