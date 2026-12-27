import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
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
  problem,
  rows,
  SECOND,
  setupComments,
  typeAt,
  uid,
} from './comments-harness';
import messages from '../../../../messages/uk.json' with { type: 'json' };

setupComments();

const own = (n: number, over: Record<string, unknown> = {}) =>
  comment(n, { canEdit: true, canDelete: true, version: 1, ...over });
const marker = (n: number) =>
  comment(n, { body: null, deleted: true, version: undefined });
const VASYL = { userId: uid(901), fullName: 'Василь Мороз' };

let list: unknown[];
const serve = (items: unknown[]) => {
  list = items;
  api.onGet = () => page(list);
};
const row = (n: number) =>
  document.querySelector<HTMLElement>(`li[data-comment="${uid(n)}"]`)!;
const menuButton = (n: number) =>
  within(row(n)).getByRole('button', { name: copy.menu });
const openMenu = async (n: number) => {
  await waitFor(() => expect(row(n)).not.toBeNull());
  fireEvent.keyDown(menuButton(n), { key: 'Enter' });
  await screen.findByRole('menu');
};
const choose = async (n: number, name: string) => {
  await openMenu(n);
  fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(name) }));
};
const editor = async (n: number) => {
  await waitFor(() =>
    expect(within(row(n)).queryByRole('textbox')).not.toBeNull(),
  );
  return within(row(n)).getByRole('textbox') as HTMLTextAreaElement;
};
const change = async (n: number, value: string) => {
  const input = await editor(n);
  fireEvent.change(input, { target: { value } });
  return input;
};
const save = (n: number) =>
  fireEvent.click(within(row(n)).getByRole('button', { name: copy.save }));
const patches = () => api.writes.filter((write) => write.method === 'PATCH');
const removals = () => api.writes.filter((write) => write.method === 'DELETE');

describe('editing a comment [STORY-CAND-04-5]', () => {
  it('offers only what the flags allow', async () => {
    serve([comment(3), comment(2, { canDelete: true, version: 1 }), own(1)]);
    mount();
    await screen.findByText('Коментар 1');
    expect(screen.getAllByRole('button', { name: copy.menu })).toHaveLength(2);
    await openMenu(2);
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual([copy.delete]);
  });

  it('opens with focus at the end and returns it after Escape', async () => {
    serve([own(1)]);
    mount();
    await choose(1, copy.edit);
    const input = await editor(1);
    expect(input.value).toBe('Коментар 1');
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.selectionStart).toBe(input.value.length);
    expect(await field()).not.toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).toBe(menuButton(1));
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
    expect(api.writes).toEqual([]);
  });

  it('sends nothing for an unchanged text', async () => {
    serve([own(1)]);
    mount();
    await choose(1, copy.edit);
    await editor(1);
    save(1);
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(menuButton(1));
    expect(api.writes).toEqual([]);
  });

  it('shows the new text at once, without a second row, until the server answers', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const saved = own(1, { body: 'Новий текст', edited: true, version: 2 });
    serve([own(1)]);
    api.onWrite = async () => {
      await held;
      list = [saved];
      return Response.json(saved);
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Новий текст');
    save(1);
    expect(rows()).toHaveLength(1);
    expect(row(1).getAttribute('aria-busy')).toBe('true');
    expect(row(1).textContent).toContain('Новий текст');
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
    await openMenu(1);
    for (const item of screen.getAllByRole('menuitem'))
      expect(item.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    release();
    await waitFor(() => expect(row(1).getAttribute('aria-busy')).toBeNull());
    expect(row(1).textContent).toContain(copy.edited);
    expect(patches()).toEqual([
      expect.objectContaining({
        url: `/api/v1/comments/${uid(1)}`,
        body: { expectedVersion: 1, body: 'Новий текст' },
      }),
    ]);
    expect(api.invalidated).toContainEqual(queryKeys.comments(APPLICATION));
    expect(api.invalidated).toContainEqual(
      queryKeys.candidateHistoryAll(CANDIDATE),
    );
  });

  it('saves a change of mentions only', async () => {
    const before = own(1, { body: '@Василь Мороз глянь' });
    serve([before]);
    api.onGet = (url) =>
      url.pathname.endsWith('/mentionable')
        ? Response.json({
            items: [{ ...VASYL, role: 'TEAM_LEAD' }],
          })
        : page([before]);
    api.onWrite = () =>
      Response.json({ ...before, mentions: [VASYL], version: 2 });
    mount();
    await choose(1, copy.edit);
    const input = await editor(1);
    await typeAt('@Василь Мороз глянь @', undefined, input);
    fireEvent.click(await screen.findByRole('option'));
    fireEvent.change(input, {
      target: { value: '@Василь Мороз глянь' },
    });
    save(1);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]!.body).toEqual({
      expectedVersion: 1,
      body: '@Василь Мороз глянь',
      mentionIds: [VASYL.userId],
    });
  });

  it('keeps a mention of a renamed person and drops an edited one', async () => {
    const before = own(1, {
      body: '@Стара Назва і @Василь Мороз',
      mentions: [VASYL, { userId: uid(902), fullName: 'Нова Назва' }],
    });
    serve([before]);
    api.onWrite = () => Response.json(before);
    mount();
    await choose(1, copy.edit);
    await change(1, '@Стара Назва і все');
    save(1);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]!.body.mentionIds).toEqual([uid(902)]);
  });

  it.each([
    ['only spaces', '  ', copy.required],
    ['a long text', 'а'.repeat(2001), copy.tooLong.replace('{max}', '2000')],
  ])('refuses %s on the field', async (_name, value, message) => {
    serve([own(1)]);
    mount();
    await choose(1, copy.edit);
    await change(1, value);
    save(1);
    expect(within(row(1)).getByRole('alert').textContent).toBe(message);
    expect(api.writes).toEqual([]);
  });

  it.each([
    ['403', () => problem(403, 'FORBIDDEN'), copy.saveError],
    ['429', () => problem(429, 'RATE_LIMITED'), copy.saveError],
    ['500', () => problem(500, 'INTERNAL'), copy.saveError],
    ['network', () => Promise.reject(new TypeError('offline')), copy.saveError],
    [
      'not_reader',
      () =>
        problem(400, 'VALIDATION_FAILED', [
          { path: 'body.mentionIds', code: 'not_reader' },
        ]),
      copy.mentionRefused,
    ],
  ])(
    'returns the editor with the draft after a %s failure',
    async (_name, reply, message) => {
      serve([own(1)]);
      api.onWrite = reply;
      mount();
      await choose(1, copy.edit);
      await change(1, 'Моя правка');
      save(1);
      expect(await screen.findByText(message)).toBeTruthy();
      const input = await editor(1);
      expect(input.value).toBe('Моя правка');
      expect(input.readOnly).toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(input));
      save(1);
      await waitFor(() => expect(patches()).toHaveLength(2));
    },
  );

  it('keeps the draft and blocks saving after a conflict', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      list = [own(1, { body: 'Чужа правка', version: 2 })];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Моя правка');
    save(1);
    expect(await screen.findByText(copy.conflict)).toBeTruthy();
    const input = await editor(1);
    expect(input.value).toBe('Моя правка');
    const button = within(row(1)).getByRole('button', { name: copy.save });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(patches()).toHaveLength(1);
    fireEvent.click(within(row(1)).getByRole('button', { name: copy.cancel }));
    expect(row(1).textContent).toContain('Чужа правка');
  });

  it('accepts a conflict when the earlier attempt already stored the text', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      list = [own(1, { body: 'Моя правка', version: 2, edited: true })];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Моя правка');
    save(1);
    await waitFor(() => expect(row(1).getAttribute('aria-busy')).toBeNull());
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(copy.conflict)).toBeNull();
  });

  it('shows the marker and the conflict text when it was deleted before the save', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      list = [marker(1)];
      return problem(409, 'STALE_STATE');
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Моя правка');
    save(1);
    expect(await screen.findByText(copy.conflict)).toBeTruthy();
    expect(row(1).textContent).toContain(copy.deleted);
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
  });

  it('closes the editor when a refetch shows the comment deleted', async () => {
    serve([own(1)]);
    mount();
    await choose(1, copy.edit);
    await change(1, 'Моя правка');
    list = [marker(1)];
    await client.refetchQueries({ queryKey: queryKeys.comments(APPLICATION) });
    expect(await screen.findByText(copy.conflict)).toBeTruthy();
    expect(row(1).textContent).toContain(copy.deleted);
    expect(within(row(1)).queryByRole('textbox')).toBeNull();
    expect(api.writes).toEqual([]);
  });

  it('does not discard an unsaved draft for another editor', async () => {
    serve([own(2), own(1)]);
    mount();
    await choose(1, copy.edit);
    await change(1, 'Незбережене');
    await openMenu(2);
    const edit = screen.getByRole('menuitem', {
      name: new RegExp(copy.edit),
    });
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    expect(edit.textContent).toContain(copy.unsaved);
    fireEvent.click(edit);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect((await editor(1)).value).toBe('Незбережене');
    expect(within(row(2)).queryByRole('textbox')).toBeNull();
  });

  it('keeps the edit draft across a switch and an access check without taking focus', async () => {
    serve([own(1)]);
    const view = mount();
    await choose(1, copy.edit);
    await change(1, 'Незбережене');
    view.update({ applicationId: SECOND });
    view.update({ applicationId: APPLICATION });
    expect((await editor(1)).value).toBe('Незбережене');
    expect(document.activeElement).toBe(document.body);
    view.update({ state: 'checking' });
    expect(screen.queryByRole('textbox')).toBeNull();
    view.update({});
    expect((await editor(1)).value).toBe('Незбережене');
    const composer = await field();
    composer.focus();
    await client.refetchQueries({ queryKey: queryKeys.comments(APPLICATION) });
    expect(document.activeElement).toBe(composer);
  });

  it('drops everything when the save finds no access', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      api.onGet = () => problem(404, 'NOT_FOUND');
      return problem(404, 'NOT_FOUND');
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Моя правка');
    save(1);
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(document.querySelector('li[data-comment]')).toBeNull();
    expect(api.invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });
});

describe('editing beside other work [CAND-04]', () => {
  it('offers no delete for the comment in the editor and keeps the draft when another goes', async () => {
    serve([own(2), own(1)]);
    api.onWrite = () => {
      list = [marker(2), own(1)];
      return Response.json(marker(2));
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Незбережене');
    expect(
      within(row(1)).queryByRole('button', { name: copy.menu }),
    ).toBeNull();
    await choose(2, copy.delete);
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: copy.delete,
      }),
    );
    await waitFor(() => expect(row(2).textContent).toContain(copy.deleted));
    expect((await editor(1)).value).toBe('Незбережене');
  });

  it('keeps the composer draft and the edit draft apart', async () => {
    serve([own(1)]);
    api.onWrite = (write) => {
      if (write.method === 'PATCH') {
        list = [own(1, { body: 'Правка', version: 2 })];
        return Response.json(list[0]);
      }
      return problem(500, 'INTERNAL');
    };
    mount();
    await choose(1, copy.edit);
    await change(1, 'Правка');
    await typeAt('Чернетка');
    save(1);
    await waitFor(() => expect(row(1).getAttribute('aria-busy')).toBeNull());
    expect((await field()).value).toBe('Чернетка');
    expect(patches()[0]!.body.body).toBe('Правка');
    await choose(1, copy.edit);
    await change(1, 'Ще правка');
    fireEvent.click(screen.getByRole('button', { name: copy.send }));
    expect(await screen.findByText(copy.saveError)).toBeTruthy();
    expect((await editor(1)).value).toBe('Ще правка');
  });

  it('keeps a mention of a person without access next to a new one', async () => {
    const before = own(1, {
      body: '@Василь Мороз глянь',
      mentions: [VASYL],
    });
    api.onGet = (url) =>
      url.pathname.endsWith('/mentionable')
        ? Response.json({
            items: [
              { userId: uid(902), fullName: 'Олена Мельник', role: 'HR' },
            ],
          })
        : page([before]);
    api.onWrite = () => Response.json(before);
    mount();
    await choose(1, copy.edit);
    const input = await editor(1);
    await typeAt('@Василь Мороз глянь @', undefined, input);
    fireEvent.click(await screen.findByRole('option'));
    save(1);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]!.body.mentionIds).toEqual([VASYL.userId, uid(902)]);
  });

  it('does not insert an eleventh person in an edit', async () => {
    const mentions = Array.from({ length: 10 }, (_, index) => ({
      userId: uid(100 + index),
      fullName: `Людина ${String.fromCharCode(1040 + index)}`,
    }));
    const body = mentions.map((item) => `@${item.fullName}`).join(' ');
    const before = own(1, { body, mentions });
    api.onGet = (url) =>
      url.pathname.endsWith('/mentionable')
        ? Response.json({
            items: [{ userId: uid(200), fullName: 'Зайва', role: 'HR' }],
          })
        : page([before]);
    mount();
    await choose(1, copy.edit);
    const input = await editor(1);
    await typeAt(`${body} @`, undefined, input);
    fireEvent.click(await screen.findByRole('option'));
    expect(input.value).toBe(`${body} @`);
    expect(within(row(1)).getByRole('alert').textContent).toBe(
      copy.mentionLimit.replace('{max}', '10'),
    );
  });
});

const openDelete = async (n: number) => {
  await choose(n, copy.delete);
  return screen.findByRole('alertdialog', { name: copy.deleteTitle });
};
const confirm = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: copy.delete }));

describe('deleting a comment [STORY-CAND-04-5]', () => {
  it('confirms, then shows the marker and focuses it', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      list = [marker(1)];
      return Response.json(marker(1));
    };
    mount();
    const dialog = await openDelete(1);
    expect(dialog.textContent).toContain(copy.deleteBody);
    expect(row(1).textContent).toContain('Коментар 1');
    confirm(dialog);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(row(1).textContent).toContain(copy.deleted);
    await waitFor(() => expect(document.activeElement).toBe(row(1)));
    expect(removals()[0]!.url).toBe(
      `/api/v1/comments/${uid(1)}?expectedVersion=1`,
    );
    expect(api.invalidated).toContainEqual(
      queryKeys.candidateHistoryAll(CANDIDATE),
    );
  });

  it('sends one delete for two presses before the next render', async () => {
    serve([own(1)]);
    api.onWrite = () => new Promise<Response>(() => undefined);
    mount();
    const dialog = await openDelete(1);
    const button = within(dialog).getByRole('button', { name: copy.delete });
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(removals().length).toBeGreaterThan(0));
    expect(removals()).toHaveLength(1);
  });

  it('returns focus to the menu after cancel', async () => {
    serve([own(1)]);
    mount();
    const dialog = await openDelete(1);
    fireEvent.click(within(dialog).getByRole('button', { name: copy.cancel }));
    await waitFor(() => expect(document.activeElement).toBe(menuButton(1)));
    expect(api.writes).toEqual([]);
  });

  it.each([
    ['500', () => problem(500, 'INTERNAL'), copy.deleteFailed],
    ['403', () => problem(403, 'FORBIDDEN'), copy.deleteFailed],
    ['409', () => problem(409, 'STALE_STATE'), copy.conflict],
  ])('explains a %s failure in the dialog', async (_name, reply, message) => {
    serve([own(1)]);
    api.onWrite = reply;
    mount();
    const dialog = await openDelete(1);
    confirm(dialog);
    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(row(1).textContent).toContain('Коментар 1');
  });

  it('closes when someone else already deleted it', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      list = [marker(1)];
      return problem(409, 'STALE_STATE');
    };
    mount();
    confirm(await openDelete(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(row(1).textContent).toContain(copy.deleted);
  });

  it('drops everything when the delete finds no access', async () => {
    serve([own(1)]);
    api.onWrite = () => {
      api.onGet = () => problem(404, 'NOT_FOUND');
      return problem(404, 'NOT_FOUND');
    };
    mount();
    confirm(await openDelete(1));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
  });
});

describe('refused characters in an edited comment [D113]', () => {
  it('shows the field error, sends nothing and then maps a server refusal', async () => {
    serve([own(1)]);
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
    await choose(1, copy.edit);
    let input = await change(1, 'a\u200Bb');
    input.blur();
    save(1);
    await waitFor(() =>
      expect(input.getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(patches()).toEqual([]);
    await change(1, 'Текст');
    save(1);
    await waitFor(() => expect(patches()).toHaveLength(1));
    input = await editor(1);
    await waitFor(() =>
      expect(input.getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('Текст');
  });
});
