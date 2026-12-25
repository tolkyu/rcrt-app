import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import {
  api,
  APPLICATION,
  CANDIDATE,
  comment,
  copy,
  field,
  mount,
  page,
  posts,
  problem,
  send,
  setupComments,
  typeAt,
  uid,
} from './comments-harness';

setupComments();

const person = (n: number, fullName: string, role = 'RECRUITER') => ({
  userId: uid(n),
  fullName,
  role,
});
const PEOPLE = [
  person(1, 'Василь Мороз', 'TEAM_LEAD'),
  person(2, 'Олена Мельник', 'HEAD_RECRUITER'),
];

const mentionable = () =>
  api.gets.filter((url) => url.includes('/mentionable'));
const serve = (items = PEOPLE) => {
  api.onGet = (url) =>
    url.pathname.endsWith('/mentionable') ? Response.json({ items }) : page([]);
};
const option = (name: string) =>
  screen.findByRole('option', { name: new RegExp(name) });
const press = async (key: string, extra: Record<string, unknown> = {}) =>
  fireEvent.keyDown(await field(), { key, ...extra });
const chips = () => screen.queryByTestId('mention-chips')?.textContent ?? '';

describe('the mention list [STORY-CAND-04-4]', () => {
  it('asks only after «@» and shows name and role with listbox wiring', async () => {
    serve();
    mount();
    await typeAt('Привіт');
    expect(mentionable()).toEqual([]);
    await typeAt('Привіт @');
    const first = await option('Василь Мороз');
    expect(first.textContent).toContain('Тімлід');
    expect(first.getAttribute('aria-selected')).toBe('true');
    const input = await field();
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    await waitFor(() =>
      expect(input.getAttribute('aria-activedescendant')).toBe(first.id),
    );
    expect(input.getAttribute('aria-controls')).toBe(
      screen.getByRole('listbox', { name: copy.mentionList }).id,
    );
    expect(screen.getByText('Василь Мороз, Тімлід')).toBeTruthy();
  });

  it('moves with the arrows, inserts with Enter and sends the id', async () => {
    serve();
    mount();
    await typeAt('Гей @');
    await option('Олена Мельник');
    await press('ArrowDown');
    expect((await option('Олена Мельник')).getAttribute('aria-selected')).toBe(
      'true',
    );
    await press('ArrowUp');
    await press('ArrowUp');
    await press('Enter');
    const input = await field();
    expect(input.value).toBe('Гей @Олена Мельник ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(chips()).toBe('Олена Мельник');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toEqual({
      body: 'Гей @Олена Мельник ',
      mentionIds: [uid(2)],
    });
  });

  it('chooses with Tab and with a press on the row', async () => {
    serve();
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Tab');
    expect((await field()).value).toBe('@Василь Мороз ');
    await typeAt('@Василь Мороз @');
    fireEvent.click(await option('Олена'));
    expect((await field()).value).toBe('@Василь Мороз @Олена Мельник ');
    expect(chips()).toBe('Василь МорозОлена Мельник');
  });

  it('closes only the list with Escape and keeps the text', async () => {
    serve();
    mount();
    await typeAt('@Ва');
    await option('Василь');
    await press('Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((await field()).value).toBe('@Ва');
    await typeAt('@Вас');
    expect(screen.queryByTestId('mention-popup')).toBeNull();
    await typeAt('@Вас @');
    expect(await option('Василь')).toBeTruthy();
  });

  it('searches by the typed letters after a pause', async () => {
    serve();
    mount();
    await typeAt('@');
    await option('Василь');
    await typeAt('@Ол');
    await typeAt('@Оле');
    await waitFor(() => expect(mentionable()).toHaveLength(2));
    expect(mentionable()[1]).toContain(`?${new URLSearchParams({ q: 'Оле' })}`);
  });

  it('says that nobody is found and leaves Enter to the field', async () => {
    serve([]);
    mount();
    await typeAt('@Ян');
    await waitFor(() =>
      expect(screen.getAllByText(copy.mentionNoMatch).length).toBeGreaterThan(
        0,
      ),
    );
    expect(screen.queryByRole('option')).toBeNull();
    expect(await press('Enter')).toBe(true);
  });

  it('offers a retry after a failed load and still sends without a mention', async () => {
    let fail = true;
    api.onGet = (url) => {
      if (!url.pathname.endsWith('/mentionable')) return page([]);
      return fail
        ? problem(429, 'RATE_LIMITED')
        : Response.json({ items: PEOPLE });
    };
    mount();
    await typeAt('@Ва');
    expect(await screen.findByText(copy.mentionLoadError)).toBeTruthy();
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toEqual({ body: '@Ва' });
    await typeAt('@Ва');
    const retry = await screen.findByRole('button', { name: copy.retry });
    fail = false;
    fireEvent.click(retry);
    expect(await option('Василь')).toBeTruthy();
  });

  it('drops the chip and the id when the name is edited', async () => {
    serve();
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Enter');
    await typeAt('@Василь Моро ', 12);
    expect(chips()).toBe('');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).not.toHaveProperty('mentionIds');
  });

  it('does not insert an eleventh person', async () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      person(100 + index, `Людина ${String.fromCharCode(1040 + index)}`),
    );
    let next = 0;
    api.onGet = (url) =>
      url.pathname.endsWith('/mentionable')
        ? Response.json({ items: [many[next]] })
        : page([]);
    mount();
    let value = '';
    for (next = 0; next < 11; next += 1) {
      await typeAt(`${value}@${many[next]!.fullName}`);
      await option(many[next]!.fullName);
      await press('Enter');
      if (next < 10) value = (await field()).value;
    }
    expect(screen.getByRole('alert').textContent).toBe(
      copy.mentionLimit.replace('{max}', '10'),
    );
    expect((await field()).value).toBe(`${value}@${many[10]!.fullName}`);
    expect(screen.getByTestId('mention-chips').children).toHaveLength(10);
  });

  it.each([
    ['not_reader', copy.mentionRefused],
    ['too_many', copy.mentionLimit.replace('{max}', '10')],
  ])('keeps the draft when the server answers %s', async (code, message) => {
    serve();
    api.onWrite = () =>
      problem(400, 'VALIDATION_FAILED', [{ path: 'body.mentionIds', code }]);
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Enter');
    send();
    expect(await screen.findByText(message)).toBeTruthy();
    expect((await field()).value).toBe('@Василь Мороз ');
    expect(chips()).toBe('Василь Мороз');
    if (code === 'not_reader')
      expect(api.invalidated).toContainEqual(
        queryKeys.mentionableAll(APPLICATION),
      );
  });

  it('highlights the mention while the comment is being sent', async () => {
    serve();
    api.onWrite = () => new Promise<Response>(() => undefined);
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Enter');
    send();
    await waitFor(() =>
      expect(screen.getByText('@Василь Мороз').className).toContain(
        'font-medium',
      ),
    );
  });

  it.each([403, 404])(
    'drops everything when the list answers %i',
    async (status) => {
      let open = true;
      api.onGet = (url) => {
        if (url.pathname.endsWith('/mentionable')) {
          open = false;
          return problem(status, status === 403 ? 'FORBIDDEN' : 'NOT_FOUND');
        }
        return open ? page([comment(1)]) : problem(404, 'NOT_FOUND');
      };
      mount();
      await typeAt('@');
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
      expect(screen.queryByTestId('mention-popup')).toBeNull();
      expect(api.invalidated).toContainEqual(queryKeys.candidate(CANDIDATE));
    },
  );
});

describe('list state after the text is replaced [CAND-04]', () => {
  it('opens again after Escape and a send emptied the field', async () => {
    serve();
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Escape');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    await typeAt('@');
    expect(await option('Василь')).toBeTruthy();
  });

  it('drops the limit alert when the draft is replaced from outside', async () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      person(100 + index, `Людина ${String.fromCharCode(1040 + index)}`),
    );
    let next = 0;
    api.onGet = (url) =>
      url.pathname.endsWith('/mentionable')
        ? Response.json({ items: [many[next]] })
        : page([]);
    mount();
    let value = '';
    for (next = 0; next < 11; next += 1) {
      await typeAt(`${value}@${many[next]!.fullName}`);
      await option(many[next]!.fullName);
      await press('Enter');
      if (next < 10) value = (await field()).value;
    }
    expect(screen.getByRole('alert')).toBeTruthy();
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(
      screen.queryByText(copy.mentionLimit.replace('{max}', '10')),
    ).toBeNull();
  });
});

describe('rows that lag behind the typed letters [CAND-04]', () => {
  it.each(['Enter', 'Tab'])(
    'leaves %s to the field while the rows do not match',
    async (key) => {
      serve([PEOPLE[0]!]);
      mount();
      await typeAt('@');
      await option('Василь');
      await typeAt('@Ол');
      expect(await press(key)).toBe(true);
      expect((await field()).value).toBe('@Ол');
    },
  );

  it('takes Enter for a stale row that still matches in another case', async () => {
    serve([PEOPLE[0]!]);
    mount();
    await typeAt('@');
    await option('Василь');
    await typeAt('@МОРОЗ');
    await press('Enter');
    expect((await field()).value).toBe('@Василь Мороз ');
  });
});

describe('the keyboard way to the retry [CAND-04]', () => {
  it('moves to the retry with Tab, back with Tab, and returns after a retry', async () => {
    let fail = true;
    api.onGet = (url) => {
      if (!url.pathname.endsWith('/mentionable')) return page([]);
      return fail
        ? problem(429, 'RATE_LIMITED')
        : Response.json({ items: PEOPLE });
    };
    mount();
    const input = await field();
    input.focus();
    await typeAt('@Ва');
    const retry = await screen.findByRole('button', { name: copy.retry });
    expect(await press('Tab')).toBe(false);
    expect(document.activeElement).toBe(retry);
    fireEvent.keyDown(retry, { key: 'Tab' });
    expect(document.activeElement).toBe(input);
    expect(screen.queryByTestId('mention-popup')).toBeNull();
    expect(await press('Tab')).toBe(true);
    await typeAt('@Ва @');
    const again = await screen.findByRole('button', { name: copy.retry });
    await press('Tab');
    fail = false;
    fireEvent.click(again);
    expect(document.activeElement).toBe(input);
    expect(await option('Василь')).toBeTruthy();
  });
});

describe('a failed send with new typing [CAND-04]', () => {
  it('restores the people of both texts', async () => {
    serve();
    let fail!: () => void;
    api.onWrite = () =>
      new Promise<Response>((resolve) => {
        fail = () => resolve(problem(500, 'INTERNAL'));
      });
    mount();
    await typeAt('@');
    await option('Василь');
    await press('Enter');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    await typeAt('@Ол');
    fireEvent.click(await option('Олена'));
    expect((await field()).value).toBe('@Олена Мельник ');
    fail();
    await screen.findByText(copy.saveError);
    expect((await field()).value).toBe('@Василь Мороз \n@Олена Мельник ');
    expect(chips()).toBe('Василь МорозОлена Мельник');
    send();
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]!.body.mentionIds).toEqual([uid(1), uid(2)]);
  });
});
