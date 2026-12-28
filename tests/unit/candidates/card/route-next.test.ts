import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatePipelineRouting from '@/components/candidates/candidate-pipeline-routing';
import RouteNextDialog from '@/components/candidates/route-next-dialog';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import type * as ApplicationSchemas from '@/lib/schemas/application';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline.offer;
const errors = messages.applications.routing;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const APPLICATION = id(1);
const CANDIDATE = id(2);
const VACANCY = id(3);
const SUCCESSOR = id(9);

const application = (offer: 'SUGGEST' | 'PICK' | 'PICK_HEAD') =>
  candidateCardApplicationSchema.parse({
    id: APPLICATION,
    version: 4,
    canReject: false,
    canWithdraw: false,
    canReactivate: false,
    canManageInterview: false,
    subState: null,
    meetLinkStored: true,
    onBehalf: false,
    actions: [],
    stage: 'REJECTED',
    reachedStage: 'SUBMITTED_TO_TL',
    stageEnteredAt: '2026-11-13T09:00:00.000Z',
    closedAt: '2026-11-13T09:00:00.000Z',
    vacancy: { id: VACANCY, number: 'V-0001', title: 'Вакансія' },
    owner: { id: id(4), fullName: 'Відповідальний', isActive: true },
    offer,
  });

const item = (
  n: number,
  teamLeadName: string,
  priority: number | null,
  skip: string | null = null,
) => ({
  vacancyId: id(n),
  publicNo: n,
  title: 'Медіабаєр',
  teamLeadName,
  priority,
  skip,
  rejectedOn: null,
});

const options = (overrides: Record<string, unknown> = {}) => ({
  offer: 'SUGGEST',
  version: 4,
  items: [
    item(11, 'Пропущений Тімлід', 0, 'REJECTED_RECENTLY'),
    item(12, 'Тарас Лисенко', 1),
    item(15, 'Ігор Бондар', null),
  ],
  owner: null,
  ...overrides,
});

const successor = {
  id: SUCCESSOR,
  version: 1,
  candidateId: CANDIDATE,
  vacancyId: id(12),
  stage: 'SUBMITTED_TO_TL',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const posts: { body: unknown; key: string | undefined }[] = [];
let readAnswer: () => Response;
let writeAnswer: () => Response;
const onRouted = vi.fn<(applicationId: string) => void>();
const onPick = vi.fn<() => void>();
const onClose = vi.fn<() => void>();

vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/schemas/application', async (importOriginal) => {
  const actual = await importOriginal<typeof ApplicationSchemas>();
  const { z } = await import('zod');
  return {
    ...actual,
    applicationSchema: z.looseObject({ id: z.uuid() }),
  };
});

beforeEach(() => {
  posts.length = 0;
  readAnswer = () => json(options());
  writeAnswer = () => json(successor);
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return Promise.resolve(readAnswer());
      posts.push({
        body: JSON.parse(String(init.body)),
        key: new Headers(init.headers).get('Idempotency-Key') ?? undefined,
      });
      return Promise.resolve(writeAnswer());
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const mount = (children: ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  const view = render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children,
      }),
    }),
  );
  return { ...view, client };
};

const refetchOptions = (client: QueryClient) =>
  act(() =>
    client.refetchQueries({ queryKey: queryKeys.routingOptions(APPLICATION) }),
  );

function expireOptions(client: QueryClient) {
  readAnswer = () => json({ code: 'ROUTING_OFFER_UNAVAILABLE' }, 409);
  return refetchOptions(client);
}

const capture = () => ({ isCurrent: () => true });

const block = (
  offer: 'SUGGEST' | 'PICK' | 'PICK_HEAD',
  captureAccess = capture,
) =>
  mount(
    createElement(CandidatePipelineRouting, {
      candidateId: CANDIDATE,
      application: application(offer),
      actions: { capture: captureAccess, onRouted, onPick },
    }),
  );

const dialog = () =>
  mount(
    createElement(RouteNextDialog, {
      candidateId: CANDIDATE,
      applicationId: APPLICATION,
      vacancyId: VACANCY,
      candidateName: 'Андрій Мельник',
      capture,
      onRouted,
      onClose,
      onCloseAutoFocus: () => undefined,
    }),
  );

const send = () => screen.getByRole('button', { name: copy.send });

describe('offer block [ROUTE-08, D215]', () => {
  it('suggests the first vacancy that is not skipped and sends it once', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    block('SUGGEST');
    expect(await screen.findByText(/Тарас Лисенко · V-0012/)).toBeTruthy();
    expect(screen.queryByText(/Пропущений/)).toBeNull();
    const button = send();
    await userEvent.dblClick(button);
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(SUCCESSOR));
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ expectedVersion: 4, vacancyId: id(12) });
    expect(posts[0]!.key).toBeTruthy();
    expect(onPick).not.toHaveBeenCalled();
    await waitFor(() => {
      for (const vacancyId of [VACANCY, id(12)])
        expect(invalidate).toHaveBeenCalledWith({
          queryKey: queryKeys.vacancy(vacancyId),
          exact: true,
        });
    });
    invalidate.mockRestore();
  });

  it('retires a submission when access changes before the POST', async () => {
    let current = true;
    const { client } = block('SUGGEST', () => ({ isCurrent: () => current }));
    let finishCancel = () => {};
    const cancellation = new Promise<void>((resolve) => {
      finishCancel = resolve;
    });
    const cancel = vi
      .spyOn(client, 'cancelQueries')
      .mockReturnValueOnce(cancellation);
    await userEvent.click(
      await screen.findByRole('button', { name: copy.send }),
    );
    await waitFor(() => expect(cancel).toHaveBeenCalledOnce());
    current = false;
    await act(async () => finishCancel());
    await waitFor(() => expect(send().hasAttribute('aria-busy')).toBe(false));
    expect(posts).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
    current = true;
    await userEvent.click(send());
    await waitFor(() => expect(posts).toHaveLength(1));
  });

  it('opens the new application when the refreshed card removes the offer', async () => {
    const { client, unmount } = block('SUGGEST');
    vi.spyOn(client, 'refetchQueries').mockImplementationOnce(async () => {
      unmount();
    });
    await userEvent.click(
      await screen.findByRole('button', { name: copy.send }),
    );
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(SUCCESSOR));
  });

  it('opens the dialog instead when the new owner has to be chosen', async () => {
    readAnswer = () =>
      json(options({ owner: { defaultOwnerId: null, items: [] } }));
    block('SUGGEST');
    await screen.findByText(/Тарас Лисенко/);
    await userEvent.click(send());
    expect(onPick).toHaveBeenCalledOnce();
    expect(posts).toHaveLength(0);
  });

  it('keeps the key of a lost answer through a rate limit on the retry', async () => {
    writeAnswer = () => {
      throw new TypeError('offline');
    };
    block('SUGGEST');
    await screen.findByText(/Тарас Лисенко/);
    await userEvent.click(send());
    await screen.findByRole('alert');
    writeAnswer = () => json({ code: 'RATE_LIMITED' }, 429);
    await userEvent.click(send());
    await waitFor(() => expect(posts).toHaveLength(2));
    await screen.findByRole('alert');
    await userEvent.click(send());
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts.map(({ key }) => key)).toEqual(Array(3).fill(posts[0]!.key));
  });

  it('keeps the same key when the same command is retried after a lost answer', async () => {
    writeAnswer = () => {
      throw new TypeError('offline');
    };
    block('SUGGEST');
    await screen.findByText(/Тарас Лисенко/);
    await userEvent.click(send());
    await screen.findByRole('alert');
    await userEvent.click(send());
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.key).toBe(posts[0]!.key);
  });

  it.each([
    ['ALREADY_PASSED_ON', errors.alreadyPassed],
    ['VACANCY_NOT_ELIGIBLE', errors.notEligible],
    ['ROUTING_OFFER_UNAVAILABLE', errors.offerUnavailable],
    ['ACTIVE_APPLICATION_IN_GROUP', errors.offerUnavailable],
    ['STALE_STATE', messages.applications.pipeline.error.stale],
  ])('explains a refused command %s', async (code, text) => {
    writeAnswer = () => json({ code }, 409);
    block('SUGGEST');
    await screen.findByText(/Тарас Лисенко/);
    await userEvent.click(send());
    expect((await screen.findByRole('alert')).textContent).toContain(text);
    expect(onRouted).not.toHaveBeenCalled();
  });

  it('says that there is no vacancy and offers no button', async () => {
    readAnswer = () => json(options({ items: [] }));
    block('SUGGEST');
    expect(await screen.findByText(errors.noVacancy)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    [409, 'ROUTING_OFFER_UNAVAILABLE', errors.offerUnavailable],
    [404, 'NOT_FOUND', messages.applications.pipeline.error.gone],
  ])(
    'hides the cached suggestion after a %s, including on retry failure',
    async (status, code, message) => {
      const { client } = block('SUGGEST');
      await screen.findByRole('button', { name: copy.send });
      readAnswer = () => json({ code }, status);
      await refetchOptions(client);
      expect((await screen.findByRole('alert')).textContent).toContain(message);
      expect(screen.queryByRole('button', { name: copy.send })).toBeNull();
      readAnswer = () => json({ code: 'INTERNAL' }, 500);
      await refetchOptions(client);
      expect(
        await screen.findByRole('button', { name: messages.common.retry }),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: copy.send })).toBeNull();
      expect(posts).toHaveLength(0);
    },
  );

  it('offers a retry after a failed read', async () => {
    readAnswer = () => json({ code: 'INTERNAL' }, 500);
    block('SUGGEST');
    const retry = await screen.findByRole('button');
    readAnswer = () => json(options());
    await userEvent.click(retry);
    expect(await screen.findByText(/Тарас Лисенко/)).toBeTruthy();
  });

  it.each([
    ['PICK', true],
    ['PICK_HEAD', false],
  ] as const)(
    'asks to choose for %s without reading the options',
    async (offer, switchedOff) => {
      block(offer);
      expect(screen.getByText(copy.choose)).toBeTruthy();
      expect(screen.queryByText(copy.switchedOff) !== null).toBe(switchedOff);
      await userEvent.click(send());
      expect(onPick).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});

describe('choice dialog [ROUTE-09, D217, D219]', () => {
  it('preselects nothing, lists only eligible vacancies and sends the chosen one', async () => {
    dialog();
    const radios = await screen.findAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
    ]);
    expect(screen.getByText('П1')).toBeTruthy();
    expect(screen.getByText(copy.noPriority)).toBeTruthy();
    expect(screen.queryByText(/Пропущений/)).toBeNull();
    expect(send().getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(send());
    expect(posts).toHaveLength(0);
    await userEvent.click(radios[1]!);
    await userEvent.click(send());
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(SUCCESSOR));
    expect(posts[0]!.body).toEqual({ expectedVersion: 4, vacancyId: id(15) });
  });

  it('asks for the owner in a second step and keeps the choice on the way back', async () => {
    readAnswer = () =>
      json(
        options({
          offer: 'PICK_HEAD',
          owner: {
            defaultOwnerId: null,
            items: [{ id: id(20), fullName: 'Марія Шевченко' }],
          },
        }),
      );
    dialog();
    await userEvent.click((await screen.findAllByRole('radio'))[0]!);
    await userEvent.click(send());
    await userEvent.click(
      screen.getByRole('button', { name: messages.applications.owner.back }),
    );
    expect(screen.getAllByRole('radio')[0]!.getAttribute('aria-checked')).toBe(
      'true',
    );
    await userEvent.click(send());
    await userEvent.click(
      screen.getByRole('radio', { name: 'Марія Шевченко' }),
    );
    await userEvent.click(
      screen.getAllByRole('button', { name: copy.send })[0]!,
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({
      expectedVersion: 4,
      vacancyId: id(12),
      ownerId: id(20),
    });
  });

  it.each([
    ['another vacancy is left', [item(15, 'Ігор Бондар', null)]],
    ['no vacancy is left', []],
  ])(
    'returns to the list when the chosen vacancy disappears and %s',
    async (_name, left) => {
      const owner = {
        defaultOwnerId: null,
        items: [{ id: id(20), fullName: 'Марія Шевченко' }],
      };
      readAnswer = () => json(options({ offer: 'PICK_HEAD', owner }));
      writeAnswer = () => json({ code: 'VACANCY_NOT_ELIGIBLE' }, 409);
      dialog();
      await userEvent.click((await screen.findAllByRole('radio'))[0]!);
      await userEvent.click(send());
      await userEvent.click(
        screen.getByRole('radio', { name: 'Марія Шевченко' }),
      );
      readAnswer = () =>
        json(options({ offer: 'PICK_HEAD', owner, items: left }));
      await userEvent.click(
        screen.getAllByRole('button', { name: copy.send })[0]!,
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('radio', { name: 'Марія Шевченко' }),
        ).toBeNull(),
      );
      expect(screen.queryAllByRole('radio')).toHaveLength(left.length);
      expect(send().getAttribute('aria-disabled')).toBe('true');
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
        true,
      );
      expect(screen.getByRole('alert').textContent).toContain(
        errors.notEligible,
      );
    },
  );

  it('keeps the dialog and the choice after a refusal', async () => {
    writeAnswer = () => json({ code: 'VACANCY_NOT_ELIGIBLE' }, 409);
    dialog();
    await userEvent.click((await screen.findAllByRole('radio'))[0]!);
    await userEvent.click(send());
    expect((await screen.findByRole('alert')).textContent).toContain(
      errors.notEligible,
    );
    expect(screen.getAllByRole('radio')[0]!.getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'blocks a cached vacancy after the offer expires (owner step: %s)',
    async (ownerStep) => {
      readAnswer = () =>
        json(
          options({
            offer: 'PICK_HEAD',
            owner: {
              defaultOwnerId: ownerStep ? null : id(20),
              items: ownerStep ? [{ id: id(20), fullName: 'Owner' }] : [],
            },
          }),
        );
      const { client } = dialog();
      await userEvent.click((await screen.findAllByRole('radio'))[0]!);
      if (ownerStep) {
        await userEvent.click(send());
        await userEvent.click(screen.getByRole('radio', { name: 'Owner' }));
      }

      await expireOptions(client);
      expect((await screen.findByRole('alert')).textContent).toContain(
        errors.offerUnavailable,
      );
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(send().getAttribute('aria-disabled')).toBe('true');
      await userEvent.click(send());
      expect(posts).toHaveLength(0);
      await userEvent.click(
        screen.getByRole('button', { name: messages.common.cancel }),
      );
      expect(onClose).toHaveBeenCalledOnce();
    },
  );

  it('shows the empty state and a closed offer', async () => {
    readAnswer = () => json(options({ items: [] }));
    dialog();
    expect(await screen.findByText(errors.noVacancy)).toBeTruthy();
    expect(send().getAttribute('aria-disabled')).toBe('true');
    cleanup();
    readAnswer = () => json({ code: 'ROUTING_OFFER_UNAVAILABLE' }, 409);
    dialog();
    expect((await screen.findByRole('alert')).textContent).toContain(
      errors.offerUnavailable,
    );
  });
});
