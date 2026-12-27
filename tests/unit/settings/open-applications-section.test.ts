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
import { OpenApplicationsSection } from '@/components/settings/open-applications-section';
import { openApplicationsQuery } from '@/lib/queries/user-detail';
import messages from '@/messages/uk.json';

vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn() } }));

const t = messages.settings.users.drawer.openApplications;
const userId = '11111111-1111-4111-8111-111111111111';
const replacementId = '22222222-2222-4222-8222-222222222222';
const verticalId = '33333333-3333-4333-8333-333333333333';
const applicationId = '44444444-4444-4444-8444-444444444444';
const listing = {
  total: 1,
  items: [
    {
      applicationId,
      version: 3,
      stage: 'NEW',
      candidateId: '55555555-5555-4555-8555-555555555555',
      candidateName: 'Катерина Бойко',
      vacancyId: '66666666-6666-4666-8666-666666666666',
      vacancyNumber: 'V-000001',
      vacancyTitle: 'Медіабаєр',
      verticalId,
      verticalName: 'Гемблінг',
    },
  ],
  replacements: [
    { verticalId, userId: replacementId, fullName: 'Ірина Коваль' },
  ],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function Harness() {
  const query = useQuery(openApplicationsQuery(userId, []));
  return createElement(OpenApplicationsSection, { userId, query });
}

async function renderSection(reply: () => Response) {
  const post = vi.fn(reply);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? post() : json(listing),
    ),
  );
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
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
  const picker = await screen.findByRole('combobox', {
    name: t.replacementLabel.replace('{name}', 'Катерина Бойко'),
  });
  return { post, invalidate, picker };
}

const submit = () => screen.getByRole('button', { name: t.submit });
const reason = () => screen.getByRole('textbox', { name: t.reasonLabel });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('open applications section [STORY-ROLE-06-2, ROLE-06]', () => {
  it('stays disabled without a replacement and requires a reason before any request', async () => {
    const { post, picker } = await renderSection(() => json({ items: [] }));
    expect(submit().hasAttribute('disabled')).toBe(true);
    fireEvent.change(picker, { target: { value: replacementId } });
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(t.reasonRequired);
    expect(post).not.toHaveBeenCalled();
  });

  it('sends one request for a double press with the chosen owner and version, then invalidates', async () => {
    const { post, invalidate, picker } = await renderSection(() =>
      json({
        items: [{ applicationId, ownerId: replacementId, version: 4 }],
      }),
    );
    fireEvent.change(picker, { target: { value: replacementId } });
    fireEvent.change(reason(), { target: { value: 'Звільнення' } });
    const button = submit();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
    const sent = vi
      .mocked(fetch)
      .mock.calls.find(([, init]) => init?.method === 'POST')![1]!;
    expect(JSON.parse(sent.body as string)).toEqual({
      reason: 'Звільнення',
      items: [{ applicationId, ownerId: replacementId, expectedVersion: 3 }],
    });
    expect(
      (sent.headers as Record<string, string>)['Idempotency-Key'],
    ).toBeTruthy();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
      expect.arrayContaining([['candidates'], ['candidate']]),
    );
  });

  it.each([
    [409, 'STALE_STATE', t.stale],
    [400, 'OWNER_NOT_ELIGIBLE', t.notEligible],
    [403, 'SELF_BENEFIT_FORBIDDEN', t.selfBenefit],
    [429, 'RATE_LIMITED', t.rateLimited],
    [500, 'INTERNAL', t.failed],
  ])('explains %s %s', async (status, code, message) => {
    const { picker } = await renderSection(() => json({ code }, status));
    fireEvent.change(picker, { target: { value: replacementId } });
    fireEvent.change(reason(), { target: { value: 'Звільнення' } });
    fireEvent.click(submit());
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(message),
    );
  });
});

describe('refused characters in the reassign reason [D113]', () => {
  it('sends nothing and focuses the field', async () => {
    const { post, picker } = await renderSection(() => json({ items: [] }));
    fireEvent.change(picker, { target: { value: replacementId } });
    fireEvent.change(reason(), { target: { value: 'a\u200Bb' } });
    fireEvent.click(submit());
    await waitFor(() =>
      expect(reason().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(reason());
    expect((reason() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(reason().getAttribute('aria-describedby')?.split(' ')).toContain(
      screen.getByRole('alert').id,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('puts a server refusal on the field', async () => {
    const { picker } = await renderSection(() =>
      json(
        {
          code: 'VALIDATION_FAILED',
          errors: [{ path: 'body.reason', code: 'custom' }],
        },
        400,
      ),
    );
    fireEvent.change(picker, { target: { value: replacementId } });
    fireEvent.change(reason(), { target: { value: 'Звільнення' } });
    fireEvent.click(submit());
    await waitFor(() =>
      expect(reason().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(reason());
    expect((reason() as HTMLTextAreaElement).value).toBe('Звільнення');
  });
});
