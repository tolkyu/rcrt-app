import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import CandidateComments from '@/components/candidates/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import messages from '../../../../messages/uk.json' with { type: 'json' };

export const copy = messages.candidates.comments;
export const CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
export const APPLICATION = '10000000-0000-4000-8000-000000000001';
export const SECOND = '10000000-0000-4000-8000-000000000002';
export const uid = (n: number) =>
  `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const comment = (n: number, over: Record<string, unknown> = {}) => ({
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
export const page = (
  items: unknown[],
  nextCursor: string | null = null,
  closedNotice = false,
) => Response.json({ items, nextCursor, closedNotice });
export const problem = (
  status: number,
  code: string,
  errors?: readonly { path: string; code: string }[],
) => Response.json({ code, errors }, { status });

export interface Write {
  method: string;
  url: string;
  body: Record<string, unknown>;
  key: string | null;
}
export const api = {
  writes: [] as Write[],
  gets: [] as string[],
  invalidated: [] as unknown[],
  onGet: (url: URL): Response | Promise<Response> => page([url.pathname]),
  onWrite: (write: Write): Response | Promise<Response> =>
    Response.json(write.body),
};
export let client: QueryClient;

export const posts = () =>
  api.writes.filter((write) => write.method === 'POST');

export function setupComments() {
  beforeEach(() => {
    api.writes = [];
    api.gets = [];
    api.invalidated = [];
    api.onGet = () => page([]);
    api.onWrite = (write) =>
      Response.json(comment(50, { body: write.body.body }), { status: 201 });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input), 'https://example.org');
        const method = init?.method ?? 'GET';
        if (method !== 'GET') {
          const write = {
            method,
            url: url.pathname + url.search,
            body: JSON.parse(String(init?.body)) as Record<string, unknown>,
            key: new Headers(init?.headers).get('Idempotency-Key'),
          };
          api.writes.push(write);
          return api.onWrite(write);
        }
        api.gets.push(url.pathname + url.search);
        return api.onGet(url);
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
        api.invalidated.push(filters?.queryKey);
        return invalidate(filters, options);
      },
    );
  });

  afterEach(() => {
    cleanup();
    client.clear();
    vi.unstubAllGlobals();
  });
}

type Props = {
  applicationId?: string | undefined;
  canWrite?: boolean;
  state?: 'readable' | 'checking';
};
const tree = ({ state = 'readable', ...props }: Props) =>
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
        access: {
          state:
            state === 'readable'
              ? { kind: 'readable' }
              : { kind: 'checking', card: 'pending' },
          enabled: () => true,
        },
        ...props,
      }),
    }),
  });
export const mount = (props: Props = {}) => {
  const view = render(tree(props));
  return { ...view, update: (next: Props) => view.rerender(tree(next)) };
};

export const field = async () => {
  const found = await screen.findAllByRole('textbox', { name: copy.field });
  return found.at(-1) as HTMLTextAreaElement;
};
export const type = async (value: string) =>
  fireEvent.change(await field(), { target: { value } });
export const typeAt = async (
  value: string,
  caret = value.length,
  target?: HTMLTextAreaElement,
) =>
  fireEvent.change(target ?? (await field()), {
    target: { value, selectionStart: caret, selectionEnd: caret },
  });
export const send = () =>
  fireEvent.click(screen.getByRole('button', { name: copy.send }));
export const rows = () =>
  [...document.querySelectorAll('li[data-comment]')].map(
    (row) => row.textContent ?? '',
  );
