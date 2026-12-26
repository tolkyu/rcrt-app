// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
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
import { OpenPolygraphsSection } from '@/components/settings/open-polygraphs-section';
import {
  openPolygraphsQuery,
  userCardMutationKey,
} from '@/lib/queries/user-detail';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn() } }));

const t = messages.settings.users.drawer.openPolygraphs;
const shared = messages.settings.users.drawer.openApplications;
const userId = '11111111-1111-4111-8111-111111111111';
const hrUserId = '22222222-2222-4222-8222-222222222222';
const verticalId = '33333333-3333-4333-8333-333333333333';
const first = '44444444-4444-4444-8444-444444444444';
const second = '44444444-4444-4444-8444-444444444445';

const item = (applicationId: string, candidateName: string) => ({
  applicationId,
  version: 3,
  candidateId: '55555555-5555-4555-8555-555555555555',
  candidateName,
  vacancyId: '66666666-6666-4666-8666-666666666666',
  vacancyNumber: 'V-000001',
  vacancyTitle: 'Медіабаєр',
  verticalId,
  verticalName: 'Гемблінг',
});
const listing = {
  total: 2,
  items: [item(first, 'Катерина Бойко'), item(second, 'Ігор Савченко')],
  assignees: [{ verticalId, userId: hrUserId, fullName: 'Ірина Коваль' }],
};

const application = {
  id: first,
  candidateId: '55555555-5555-4555-8555-555555555555',
  vacancyId: '66666666-6666-4666-8666-666666666666',
  verticalId,
  positionId: null,
  stage: 'POLYGRAPH',
  ownerId: hrUserId,
  sourcerId: hrUserId,
  sourceType: 'DIRECT',
  version: 4,
  stageEnteredAt: '2026-01-14T09:00:00.000Z',
  createdAt: '2026-01-14T09:00:00.000Z',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const failure = (
  status: number,
  code: string,
  errors?: { path: string; code: string }[],
) => json({ type: 'about:blank', title: code, status, code, errors }, status);

function Harness() {
  const query = useQuery(openPolygraphsQuery(userId, []));
  return createElement(OpenPolygraphsSection, { userId, query });
}

function mount(
  post: (url: string, init: RequestInit) => Response,
  list: () => Response = () => json(listing),
) {
  const send = vi.fn(post);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' ? send(url, init) : list(),
    ),
  );
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(Harness),
      }),
    ),
  );
  return { send, invalidate, view, client };
}

const picker = (name: string) =>
  screen.findByRole('combobox', {
    name: t.replacementLabel.replace('{name}', name),
  });
const submit = () => screen.getByRole('button', { name: shared.submit });
async function choose(name: string) {
  fireEvent.change(await picker(name), { target: { value: hrUserId } });
}
const keyOf = (init: RequestInit) =>
  new Headers(init.headers).get('idempotency-key');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('polygraph handover list [ROLE-06]', () => {
  it('sends one handover per chosen attempt once and refreshes the card', async () => {
    const card = mount(() => failure(500, 'INTERNAL'));
    await choose('Катерина Бойко');
    await choose('Ігор Савченко');
    const button = submit();
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByText(t.failed);
    expect(card.send).toHaveBeenCalledTimes(1);
    const [url, init] = card.send.mock.calls[0]!;
    expect(url).toContain(`/applications/${first}/polygraph/assign`);
    expect(JSON.parse(String(init.body))).toEqual({
      expectedVersion: 3,
      hrUserId,
      handover: true,
    });
    expect(card.invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.settingsUser(userId),
    });
    expect(card.invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.candidateAll(),
    });
  });

  it('locks the card actions while a handover runs', async () => {
    const card = mount(() => failure(500, 'INTERNAL'));
    await choose('Катерина Бойко');
    const mutationKey = userCardMutationKey(userId);
    expect(card.client.isMutating({ mutationKey })).toBe(0);
    fireEvent.click(submit());
    expect(card.client.isMutating({ mutationKey })).toBe(1);
    await screen.findByText(t.failed);
    expect(card.client.isMutating({ mutationKey })).toBe(0);
  });

  it('keeps the handed-over ones and the other choices after a 429', async () => {
    let handed = false;
    const card = mount(
      (url) => {
        if (url.includes(second)) return failure(429, 'RATE_LIMITED');
        handed = true;
        return json(application);
      },
      () =>
        json(
          handed
            ? { ...listing, total: 1, items: [listing.items[1]] }
            : listing,
        ),
    );
    await choose('Катерина Бойко');
    await choose('Ігор Савченко');
    fireEvent.click(submit());
    expect(await screen.findByText(t.rateLimited)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole('combobox')).toHaveLength(1),
    );
    expect(await picker('Ігор Савченко')).toHaveProperty('value', hrUserId);
    expect(card.send).toHaveBeenCalledTimes(2);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('retries a lost request with the same key', async () => {
    const card = mount(() => failure(500, 'INTERNAL'));
    await choose('Катерина Бойко');
    fireEvent.click(submit());
    await screen.findByText(t.failed);
    await waitFor(() => expect(submit()).toHaveProperty('disabled', false));
    fireEvent.click(submit());
    await waitFor(() => expect(card.send).toHaveBeenCalledTimes(2));
    expect(keyOf(card.send.mock.calls[1]![1])).toBe(
      keyOf(card.send.mock.calls[0]![1]),
    );
  });

  it.each([
    [failure(409, 'STALE_STATE'), shared.stale],
    [failure(404, 'NOT_FOUND'), shared.stale],
    [failure(429, 'RATE_LIMITED'), t.rateLimited],
    [
      failure(400, 'VALIDATION_FAILED', [
        { path: 'body.hrUserId', code: 'not_eligible' },
      ]),
      t.notEligible,
    ],
    [failure(403, 'FORBIDDEN'), t.failed],
  ])('explains a refusal', async (response, message) => {
    mount(() => response.clone());
    await choose('Катерина Бойко');
    fireEvent.click(submit());
    expect(await screen.findByText(message)).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows nothing without open polygraphs', async () => {
    const card = mount(
      () => json({}),
      () => json({ total: 0, items: [], assignees: [] }),
    );
    await waitFor(() => expect(card.view.container.textContent).toBe(''));
  });

  it('offers a retry when the list fails', async () => {
    mount(
      () => json({}),
      () => failure(403, 'FORBIDDEN'),
    );
    expect(await screen.findByText(t.loadError)).toBeTruthy();
    expect(screen.getByRole('button', { name: shared.retry })).toBeTruthy();
  });
});
