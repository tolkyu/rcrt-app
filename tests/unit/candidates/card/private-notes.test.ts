import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  act,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatePrivateNotes from '@/components/candidates/candidate-private-notes';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { queryKeys } from '@/lib/query-keys';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates.notes;
const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const uid = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const note = (n: number, over: Record<string, unknown> = {}) => ({
  id: uid(n),
  body: `Нотатка ${n}`,
  version: 1,
  createdAt: '2026-11-14T11:00:00.000Z',
  updatedAt: '2026-11-14T11:00:00.000Z',
  ...over,
});
const problem = (status: number, code: string) =>
  Response.json({ code }, { status });

type Sent = {
  method: string;
  url: string;
  body: Record<string, unknown>;
  key: string | null;
};
let sent: Sent[];
let stored: ReturnType<typeof note>[];
let onWrite: (request: Sent) => Response | Promise<Response>;
let onList: () => Response;
let client: QueryClient;

beforeEach(() => {
  sent = [];
  stored = [note(1)];
  onList = () => Response.json({ items: stored });
  onWrite = ({ method, body }) => {
    const saved = note(method === 'POST' ? 2 : 1, {
      body: body.body ?? stored[0]!.body,
      version: method === 'POST' ? 1 : 2,
    });
    stored =
      method === 'DELETE'
        ? []
        : method === 'POST'
          ? [saved, ...stored]
          : [saved];
    return Response.json(saved, { status: method === 'POST' ? 201 : 200 });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      if (!init?.method || init.method === 'GET') return onList();
      const request = {
        method: init.method,
        url: String(input),
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
        key: new Headers(init.headers).get('Idempotency-Key'),
      };
      sent.push(request);
      return onWrite(request);
    }),
  );
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

const mount = (kind: 'readable' | 'unavailable' = 'readable') =>
  render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidatePrivateNotes, {
          candidateId: CANDIDATE,
          access: {
            state:
              kind === 'readable'
                ? { kind }
                : {
                    kind,
                    reason: 'read',
                    clearFailed: false,
                    refreshFailed: false,
                  },
            enabled: () => kind === 'readable',
          },
        }),
      }),
    }),
  );

const button = (name: string) => screen.getByRole('button', { name });
const field = () =>
  screen.getByRole('textbox', { name: copy.field }) as HTMLTextAreaElement;
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const openAdd = async () =>
  fireEvent.click(await screen.findByRole('button', { name: copy.add }));
const openMenu = async (item: string) => {
  fireEvent.keyDown(await screen.findByRole('button', { name: copy.menu }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};

describe('reading private notes [STORY-CAND-07-1]', () => {
  it('says who sees them and lists the notes', async () => {
    mount();
    expect(screen.getByRole('heading', { name: copy.title })).toBeTruthy();
    expect(screen.getByText(copy.onlyYou)).toBeTruthy();
    expect(await screen.findByText('Нотатка 1')).toBeTruthy();
    expect(screen.getByText('14.11, 13:00')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows the empty text', async () => {
    stored = [];
    mount();
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('offers a retry when the list cannot load', async () => {
    const working = onList;
    onList = () => problem(500, 'INTERNAL');
    mount();
    expect(
      await screen.findByText(copy.loadError, {}, { timeout: 10_000 }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.add })).toBeNull();
    onList = working;
    fireEvent.click(button(copy.retry));
    expect(await screen.findByText('Нотатка 1')).toBeTruthy();
  });

  it('renders nothing once the card is closed to the reader', () => {
    const view = mount('unavailable');
    expect(view.container.innerHTML).toBe('');
  });

  it('refuses the fifty-first note with a visible reason', async () => {
    stored = Array.from({ length: 50 }, (_, index) => note(index + 1));
    mount();
    const add = await screen.findByRole('button', { name: copy.add });
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(add.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.click(add);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('adding a private note', () => {
  it('saves once, keeps «@» as text and returns focus to the add button', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const working = onWrite;
    onWrite = async (request) => {
      await held;
      return working(request);
    };
    mount();
    await openAdd();
    expect(document.activeElement).toBe(field());
    type('@Василь перевірити');
    fireEvent.click(button(copy.save));
    fireEvent.click(button(copy.save));
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true });
    await waitFor(() =>
      expect(button(copy.save).getAttribute('aria-busy')).toBe('true'),
    );
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    release();
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.getByText('@Василь перевірити')).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(document.activeElement).toBe(button(copy.add)));
  });

  it.each([
    ['empty', '  ', copy.required],
    ['too long', 'а'.repeat(2001), copy.tooLong.replace('{max}', '2000')],
  ])('refuses an %s note on the field', async (_name, value, message) => {
    mount();
    await openAdd();
    type(value);
    fireEvent.click(button(copy.save));
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(sent).toEqual([]);
  });

  it.each([
    ['a server error', () => problem(500, 'INTERNAL'), copy.saveError],
    ['a lost network', () => Promise.reject(new TypeError()), copy.saveError],
    ['a rate limit', () => problem(429, 'RATE_LIMITED'), copy.saveError],
    [
      'the note limit',
      () => problem(409, 'PRIVATE_NOTE_LIMIT'),
      copy.limit.replace('{max}', '50'),
    ],
  ])(
    'keeps the text after %s and retries with the same key',
    async (_name, reply, message) => {
      onWrite = reply;
      mount();
      await openAdd();
      type('Моя нотатка');
      fireEvent.click(button(copy.save));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(field().value).toBe('Моя нотатка');
      fireEvent.click(button(copy.save));
      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[1]!.key).toBe(sent[0]!.key);
    },
  );

  it('closes on Escape without a request', async () => {
    mount();
    await openAdd();
    type('Чернетка');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(sent).toEqual([]);
  });
});

describe('editing and deleting a private note', () => {
  it('sends the version, and nothing for an unchanged text', async () => {
    mount();
    await openMenu(copy.edit);
    fireEvent.click(button(copy.save));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(sent).toEqual([]);
    await openMenu(copy.edit);
    type('Оновлена');
    fireEvent.click(button(copy.save));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.getByText('Оновлена')).toBeTruthy();
    expect(sent).toMatchObject([
      { method: 'PATCH', body: { body: 'Оновлена', expectedVersion: 1 } },
    ]);
  });

  it('keeps the draft and blocks saving after a change made elsewhere', async () => {
    onWrite = () => {
      stored = [note(1, { body: 'Чужа вкладка', version: 2 })];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await openMenu(copy.edit);
    type('Моя версія');
    fireEvent.click(button(copy.save));
    expect(await screen.findByText(copy.conflict)).toBeTruthy();
    expect(field().value).toBe('Моя версія');
    expect(button(copy.save).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button(copy.save));
    expect(sent).toHaveLength(1);
    fireEvent.click(button(copy.cancel));
    expect(screen.getByText('Чужа вкладка')).toBeTruthy();
  });

  it('treats a conflict as saved when the stored text is already the draft', async () => {
    onWrite = () => {
      stored = [note(1, { body: 'Уже збережено', version: 2 })];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await openMenu(copy.edit);
    type('Уже збережено');
    fireEvent.click(button(copy.save));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.queryByText(copy.conflict)).toBeNull();
  });

  it('keeps the editor when the note was deleted elsewhere', async () => {
    onWrite = () => {
      stored = [];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await openMenu(copy.edit);
    type('Не загубити');
    fireEvent.click(button(copy.save));
    expect(await screen.findByText(copy.conflict)).toBeTruthy();
    expect(field().value).toBe('Не загубити');
  });

  const confirm = async () => {
    await openMenu(copy.delete);
    const dialog = await screen.findByRole('alertdialog', {
      name: copy.deleteTitle,
    });
    expect(within(dialog).getByText(copy.deleteBody)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: copy.delete }));
    return dialog;
  };

  it('deletes with the version after a confirmation', async () => {
    mount();
    await confirm();
    expect(await screen.findByText(copy.empty)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sent).toMatchObject([{ method: 'DELETE' }]);
    expect(sent[0]!.url).toContain('expectedVersion=1');
  });

  it('closes the dialog when the note is already gone', async () => {
    onWrite = () => {
      stored = [];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await confirm();
    expect(await screen.findByText(copy.empty)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('refuses to delete a note that changed elsewhere', async () => {
    onWrite = () => problem(409, 'STALE_STATE');
    mount();
    const dialog = await confirm();
    expect(await within(dialog).findByText(copy.conflict)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: copy.delete }));
    expect(sent).toHaveLength(1);
  });

  it('keeps the dialog with an error after a failed delete', async () => {
    onWrite = () => problem(500, 'INTERNAL');
    mount();
    const dialog = await confirm();
    expect(await within(dialog).findByText(copy.deleteFailed)).toBeTruthy();
    expect(screen.getByText('Нотатка 1')).toBeTruthy();
  });
});

const UNSAVED = 'Є незбережені зміни';
const menuItem = (name: string) =>
  screen.getByRole('menuitem', { name: new RegExp(`^${name}`) });

describe('a double press on delete [CAND-07]', () => {
  it('sends one delete for two presses before the next render', async () => {
    onWrite = () => new Promise<Response>(() => undefined);
    mount();
    await openMenu(copy.delete);
    const dialog = await screen.findByRole('alertdialog', {
      name: copy.deleteTitle,
    });
    const confirm = within(dialog).getByRole('button', { name: copy.delete });
    act(() => {
      confirm.click();
      confirm.click();
    });
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    expect(sent).toHaveLength(1);
  });
});

describe('an unsaved note draft [CAND-07]', () => {
  beforeEach(() => {
    stored = [note(1), note(3)];
  });

  const openFirst = async () => {
    await screen.findByText('Нотатка 3');
    fireEvent.keyDown(screen.getAllByRole('button', { name: copy.menu })[0]!, {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: copy.edit }));
  };
  const openOtherMenu = async () => {
    fireEvent.keyDown(button(copy.menu), { key: 'Enter' });
    await screen.findByRole('menu');
  };

  it('blocks a second editor, with a reason, while the draft differs', async () => {
    mount();
    await openFirst();
    type('Чернетка');
    expect(button(copy.add).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByText(UNSAVED).length).toBeGreaterThan(0);
    fireEvent.click(button(copy.add));
    await openOtherMenu();
    expect(menuItem(copy.edit).getAttribute('aria-disabled')).toBe('true');
    expect(menuItem(copy.edit).textContent).toContain(UNSAVED);
    expect(menuItem(copy.delete).getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(menuItem(copy.edit));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(field().value).toBe('Чернетка');
  });

  it('allows another editor while nothing changed', async () => {
    mount();
    await openFirst();
    expect(button(copy.add).getAttribute('aria-disabled')).toBeNull();
    await openOtherMenu();
    fireEvent.click(menuItem(copy.edit));
    expect(field().value).toBe('Нотатка 3');
  });

  it('keeps the field read-only and the other editors closed during a save', async () => {
    let fail!: () => void;
    onWrite = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    mount();
    await openFirst();
    type('Надсилаю');
    fireEvent.click(button(copy.save));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(field().readOnly).toBe(true);
    type('Набрано під час збереження');
    expect(field().value).toBe('Надсилаю');
    expect(button(copy.add).getAttribute('aria-disabled')).toBe('true');
    fail();
    expect(await screen.findByText(copy.saveError)).toBeTruthy();
    expect(field().value).toBe('Надсилаю');
    expect(field().readOnly).toBe(false);
  });

  it('moves focus to the title after cancelling the edit of a note deleted elsewhere', async () => {
    onWrite = () => {
      stored = [note(3)];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await openFirst();
    type('Не загубити');
    fireEvent.click(button(copy.save));
    await screen.findByText(copy.conflict);
    fireEvent.click(button(copy.cancel));
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: copy.title }),
    );
  });
});

describe('notes under the real card access [CAND-07]', () => {
  function Card({ filter }: { filter: 'all' | 'stages' }) {
    const access = useCandidateCardAccess({
      candidateId: CANDIDATE,
      grants: [],
      readKeys: [
        queryKeys.candidate(CANDIDATE),
        queryKeys.candidateHistory(CANDIDATE, filter),
      ],
      clearLocal: () => undefined,
      refresh: () => undefined,
    });
    return createElement(
      'div',
      null,
      createElement('button', { type: 'button' }, 'filter'),
      createElement(CandidatePrivateNotes, {
        candidateId: CANDIDATE,
        access,
      }),
    );
  }
  const tree = (filter: 'all' | 'stages') =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(Card, { filter }),
      }),
    });
  const openEditor = async () => {
    client.setQueryData(queryKeys.candidate(CANDIDATE), { id: CANDIDATE });
    const view = render(tree('all'));
    await openMenu(copy.edit);
    type('Чернетка');
    return view;
  };

  it('does not take focus back when the history filter changes', async () => {
    const view = await openEditor();
    button('filter').focus();
    view.rerender(tree('stages'));
    await waitFor(() => expect(field().value).toBe('Чернетка'));
    expect(document.activeElement).toBe(button('filter'));
  });

  it('removes notes and draft at once when the read is denied', async () => {
    await openEditor();
    onList = () => problem(404, 'NOT_FOUND');
    await client.invalidateQueries({
      queryKey: queryKeys.privateNotes(CANDIDATE),
    });
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.queryByText('Нотатка 1')).toBeNull();
  });
});

describe('refused characters in a private note [D113]', () => {
  it('shows the field error, sends nothing and then maps a server refusal', async () => {
    mount();
    await openAdd();
    type('a\u200Bb');
    field().blur();
    fireEvent.click(button(copy.save));
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(sent).toEqual([]);
    onWrite = () =>
      Response.json(
        {
          code: 'VALIDATION_FAILED',
          errors: [{ path: 'body.body', code: 'custom' }],
        },
        { status: 400 },
      );
    type('Текст');
    field().blur();
    fireEvent.click(button(copy.save));
    await waitFor(() =>
      expect(field().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLTextAreaElement).value).toBe('Текст');
  });
});
