import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import {
  api,
  APPLICATION,
  CANDIDATE,
  client,
  comment,
  copy,
  field,
  mount,
  page,
  posts,
  problem,
  rows,
  SECOND,
  send,
  setupComments,
  type,
  uid,
} from './comments-harness';
import messages from '../../../../messages/uk.json' with { type: 'json' };

setupComments();

const shortcut = async (extra: Record<string, unknown> = {}) =>
  fireEvent.keyDown(await field(), { key: 'Enter', ctrlKey: true, ...extra });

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
    api.onGet = () => page([], null, true);
    mount();
    expect(await screen.findByText(copy.hintClosed)).toBeTruthy();
  });

  it('lists oldest first with author, role and marks, and offers no menu', async () => {
    api.onGet = () =>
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
    api.onGet = (url) =>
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
    api.onGet = (url) => {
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
    api.onGet = () => (fail ? problem(500, 'INTERNAL') : page([comment(1)]));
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
    api.onGet = () => problem(404, 'NOT_FOUND');
    mount();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: copy.title })).toBeNull(),
    );
    expect(api.invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });

  it('explains the talent pool and asks for nothing', () => {
    mount({ applicationId: undefined });
    expect(screen.getByText(copy.pool)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(api.gets).toEqual([]);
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
    api.onWrite = async ({ body }) => {
      await held;
      return Response.json(comment(50, { body: body.body }), { status: 201 });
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
    api.onGet = () => page([comment(50, { body: 'Добрий кандидат' })]);
    release();
    await waitFor(() =>
      expect(document.querySelector('li[aria-busy="true"]')).toBeNull(),
    );
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.invalidated).toContainEqual(queryKeys.comments(APPLICATION));
    expect(api.invalidated).toContainEqual(
      queryKeys.candidateHistoryAll(CANDIDATE),
    );
  });

  it('leaves Enter and composing input to the field', async () => {
    mount();
    await type('Текст');
    await shortcut({ ctrlKey: false });
    await shortcut({ isComposing: true });
    expect(posts()).toEqual([]);
    await shortcut({ ctrlKey: false, metaKey: true });
    await waitFor(() => expect(posts()).toHaveLength(1));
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
    expect(posts()).toEqual([]);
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
      api.onWrite = reply;
      mount();
      await type('Перший');
      send();
      expect(await screen.findByText(copy.saveError)).toBeTruthy();
      expect((await field()).value).toBe('Перший');
      expect(document.querySelector('li[data-comment]')).toBeNull();
      send();
      await waitFor(() => expect(posts()).toHaveLength(2));
      expect(posts()[1]!.key).toBe(posts()[0]!.key);
      await screen.findByText(copy.saveError);
      await type('Перший, змінений');
      send();
      await waitFor(() => expect(posts()).toHaveLength(3));
      expect(posts()[2]!.key).not.toBe(posts()[0]!.key);
    },
  );

  it('puts a failed text before what was typed since', async () => {
    let fail!: () => void;
    api.onWrite = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    mount();
    await type('Перший');
    send();
    await type('Другий');
    await waitFor(() => expect(posts()).toHaveLength(1));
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
    api.onWrite = () => {
      api.onGet = () => problem(404, 'NOT_FOUND');
      return problem(404, 'NOT_FOUND');
    };
    mount();
    await type('Зайве');
    send();
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(api.invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });
});

describe('the thread while requests overlap [CAND-04]', () => {
  it('keeps focus in the composer after a failed older page', async () => {
    let newest = [comment(4), comment(3)];
    api.onGet = (url) =>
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
    api.onGet = () => page(items);
    api.onWrite = async () => {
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
    api.onWrite = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    const view = mount();
    await type('Лише для першої');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    view.update({ applicationId: SECOND });
    await waitFor(async () => expect((await field()).value).toBe(''));
    expect(document.querySelector('li[aria-busy="true"]')).toBeNull();
    fail();
    await waitFor(() =>
      expect(api.invalidated).toContainEqual(queryKeys.comments(APPLICATION)),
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

describe('refused characters in a new comment [D113]', () => {
  it('shows the field error, sends nothing and then maps a server refusal', async () => {
    api.onWrite = () =>
      Promise.resolve(
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'body.body', code: 'custom' }],
          },
          { status: 400 },
        ),
      );
    mount();
    await type('a\u200Bb');
    const input = await field();
    input.blur();
    send();
    await waitFor(() =>
      expect(input.getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(posts()).toEqual([]);
    await type('Текст');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    await waitFor(() =>
      expect(input.getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('Текст');
  });
});
