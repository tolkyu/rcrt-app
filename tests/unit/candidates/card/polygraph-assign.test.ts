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
import { afterEach, describe, expect, it, vi } from 'vitest';
import AssignHrDialog from '@/components/candidates/polygraph/assign-hr-dialog';
import { candidatePolygraphAssigneesQuery } from '@/lib/queries/candidate-polygraph';
import messages from '@/messages/uk.json';

const id = '11111111-1111-4111-8111-111111111111';
const hr = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const copy = messages.applications.polygraph;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

function mount(
  items = [
    { id: hr, fullName: 'HR' },
    { id: other, fullName: 'Head HR' },
  ],
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(candidatePolygraphAssigneesQuery(id, id).queryKey, {
    items,
  });
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(() => Promise.resolve(json({ items })));
  vi.stubGlobal('fetch', request);
  const current = vi.fn(() => true);
  const props = {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
    candidateName: 'Candidate',
    version: 3,
    hrUserId: hr,
    access: {
      state: { kind: 'readable' as const },
      enabled: current,
      capture: () => ({ isCurrent: current }),
    },
    refreshing: false,
    onClose: vi.fn(),
    onDone: vi.fn(),
    onStale: vi.fn(),
    onCloseAutoFocus: vi.fn(),
  };
  const tree = () =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(AssignHrDialog, props),
      }),
    });
  const view = render(tree());
  return {
    props,
    current,
    request,
    client,
    rerender: () => view.rerender(tree()),
  };
}
const confirm = () => screen.getByRole('button', { name: copy.assign });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('polygraph assignment dialog [POLY-01, D246]', () => {
  it('checks the current HR and blocks unchanged selection', async () => {
    mount();
    expect(
      (await screen.findByRole('radio', { name: 'HR' })).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    expect(
      screen.getByRole('radiogroup', { name: copy.assignee }),
    ).toBeTruthy();
  });

  it('sends the chosen HR and captured version without handover and blocks duplicates', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('radio', { name: 'Head HR' }));
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    view.request.mockImplementation(() => new Promise(() => undefined));
    view.props.version = 4;
    view.rerender();
    fireEvent.click(confirm());
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(
        view.request.mock.calls.filter(([, init]) => init?.method === 'POST'),
      ).toHaveLength(1),
    );
    expect(view.request).toHaveBeenCalledWith(
      expect.stringContaining('/polygraph/assign'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ expectedVersion: 3, hrUserId: other }),
        headers: expect.objectContaining({
          'Idempotency-Key': expect.any(String),
        }),
      }),
    );
  });

  it('shows the empty eligible list and prevents writes', async () => {
    const view = mount([]);
    expect(await screen.findByText(copy.noAssignees)).toBeTruthy();
    view.current.mockReturnValue(false);
    fireEvent.click(confirm());
    expect(
      view.request.mock.calls.some(([, init]) => init?.method === 'POST'),
    ).toBe(false);
  });

  it('refuses a selected HR after the captured authority ends', async () => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('radio', { name: 'Head HR' }));
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    view.current.mockReturnValue(false);
    fireEvent.click(confirm());
    expect(
      view.request.mock.calls.some(([, init]) => init?.method === 'POST'),
    ).toBe(false);
  });

  it.each([
    [500, 'INTERNAL_ERROR'],
    [429, 'RATE_LIMITED'],
  ])('keeps the retry key after a %i', async (status, code) => {
    const view = mount();
    await waitFor(() => expect(view.request).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('radio', { name: 'Head HR' }));
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({ code }, status)
          : json({
              items: [
                { id: hr, fullName: 'HR' },
                { id: other, fullName: 'Head HR' },
              ],
            }),
      ),
    );
    fireEvent.click(confirm());
    await screen.findByText(copy.failed);
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(
        view.request.mock.calls.filter(([, init]) => init?.method === 'POST'),
      ).toHaveLength(2),
    );
    const writes = view.request.mock.calls.filter(
      ([, init]) => init?.method === 'POST',
    );
    expect(writes[0]?.[1]?.headers).toEqual(writes[1]?.[1]?.headers);
  });
});
