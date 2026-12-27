import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  act,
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
import { CandidateCardView } from '@/components/candidates/candidate-card-view';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { meSchema, type Me } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const PERSON = '00000000-0000-4000-8000-000000000001';
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const VACANCY = '00000000-0000-4000-8000-000000000012';
const AT = '2099-01-14T09:00:00.000Z';
const TEXT = 'Добрий день! Поліграф 14.01.2099 о 11:00 (за Києвом) скасовано.';
const TITLE = messages.applications.pipeline.cancellation.title;
const share = messages.applications.pipeline.message;
const close = messages.candidates.close;
const stages = messages.candidates.stages;
const moveLabel = messages.applications.pipeline.menu.moveBackTo.replace(
  '{stage}',
  stages.TL_INTERVIEW,
);
const WAIT = { timeout: 10_000 };

type Kind = 'reject' | 'withdraw' | 'moveBack';
const KINDS: readonly Kind[] = ['reject', 'withdraw', 'moveBack'];

const application = (version: number, stage: string, losesAccess: boolean) => ({
  id: APPLICATION,
  stage,
  reachedStage: 'POLYGRAPH',
  version,
  canReject: stage === 'POLYGRAPH',
  canWithdraw: stage === 'POLYGRAPH',
  canReactivate: false,
  canManageInterview: false,
  subState: null,
  meetLinkStored: false,
  onBehalf: false,
  actions:
    stage === 'POLYGRAPH'
      ? [
          {
            action: 'MOVE_BACK',
            to: 'TL_INTERVIEW',
            onBehalf: false,
            undoWindow: null,
            losesAccess,
          },
        ]
      : [],
  stageEnteredAt: '2026-11-01T09:00:00.000Z',
  closedAt: null,
  vacancy: { id: VACANCY, number: 'V-0001', title: 'Вакансія' },
  owner: { id: PERSON, fullName: 'Відповідальний', isActive: true },
  polygraph: { state: 'SCHEDULED', scheduledAt: AT },
});

const card = (version: number, stage: string, losesAccess: boolean) =>
  candidateCardSchema.parse({
    id: ID,
    publicNo: '1',
    version: 1,
    photoFileId: null,
    canEdit: false,
    fullName: 'Ігор Бондаренко',
    currentTitle: null,
    currentCompany: null,
    location: null,
    linkedinUrl: null,
    portfolioUrls: [],
    tags: [],
    sourceChannel: 'REFERRAL',
    expectedSalary: null,
    owner: { id: PERSON, fullName: 'Відповідальний', isActive: true },
    lastActivityAt: '2026-12-07T10:00:00.000Z',
    contacts: { email: null, phone: null, telegram: '@test_handle' },
    status: 'ACTIVE',
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: '00000000-0000-4000-8000-000000000002',
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications: [application(version, stage, losesAccess)],
  });

interface Options {
  losesAccess?: boolean;
  session?: string | null;
  write?: () => Promise<Response>;
}

let client: QueryClient;
let written = false;
let cardGone = false;
const posts: string[] = [];
const refresh = vi.fn<() => void>();

function mount({ losesAccess = false, session = AT, write }: Options = {}) {
  const answerWrite =
    write ??
    (() => {
      written = true;
      cardGone = losesAccess;
      return Promise.resolve(
        Response.json({
          id: APPLICATION,
          candidateId: ID,
          vacancyId: VACANCY,
          verticalId: VACANCY,
          positionId: null,
          stage: 'REJECTED',
          ownerId: PERSON,
          sourcerId: PERSON,
          sourceType: 'DIRECT',
          version: 5,
          stageEnteredAt: '2026-12-27T09:00:00.000Z',
          createdAt: '2026-12-27T09:00:00.000Z',
        }),
      );
    });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), 'https://example.org');
      const path = url.pathname;
      if (init?.method === 'POST') {
        posts.push(path);
        return answerWrite();
      }
      if (path.endsWith('/polygraph'))
        return Response.json({
          latest: null,
          actions: [],
          ...(session && !written
            ? { cancellation: { scheduledAt: session } }
            : {}),
        });
      if (path.endsWith('/rejection-reasons'))
        return Response.json({
          items: [
            { code: 'OTHER', label: 'Інша причина', requiresComment: false },
          ],
        });
      if (path.endsWith('/files'))
        return Response.json({
          canUpload: false,
          cvVersions: [],
          attachments: [],
        });
      if (path.endsWith('/private-notes')) return Response.json({ items: [] });
      if (path.endsWith('/comments'))
        return Response.json({
          items: [],
          nextCursor: null,
          closedNotice: false,
        });
      if (path.endsWith('/history'))
        return Response.json({ items: [], nextCursor: null });
      if (cardGone)
        return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      return Response.json(
        written
          ? card(5, 'REJECTED', false)
          : card(4, 'POLYGRAPH', losesAccess),
      );
    }),
  );
  const grants: Me['grants'] = [];
  client = makeQueryClient(null);
  client.setDefaultOptions({ queries: { retry: false } });
  client.setQueryData(
    queryKeys.me(),
    meSchema.parse({
      user: {
        id: PERSON,
        email: 'actor@fixture.test',
        fullName: 'Actor',
        timezone: 'Europe/Kyiv',
      },
      roles: [],
      mfaRequired: false,
      grants,
    }),
  );
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidateCardView, {
          candidateId: ID,
          grants,
          onDeleted: () => undefined,
          onMerged: () => undefined,
          refresh,
        }),
      }),
    }),
  );
}

const planningLoaded = () =>
  waitFor(
    () =>
      expect(
        client.getQueryData(
          candidatePolygraphPlanningQuery(ID, APPLICATION).queryKey,
        ),
      ).toBeDefined(),
    WAIT,
  );
const button = async (name: string) =>
  (await screen.findAllByRole('button', { name }, WAIT))[0]!;
const dialog = () => screen.findByRole('alertdialog', {}, WAIT);

async function open(kind: Kind) {
  await planningLoaded();
  if (kind === 'moveBack') {
    fireEvent.keyDown(
      await button(messages.applications.pipeline.actions.more),
      { key: 'Enter' },
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: moveLabel }, WAIT),
    );
    const box = await dialog();
    fireEvent.change(within(box).getByRole('textbox'), {
      target: { value: 'Причина' },
    });
    return within(box).getByRole('button', { name: moveLabel });
  }
  fireEvent.click(await button(close[kind]));
  const box = await dialog();
  if (kind === 'reject') {
    const field = await within(box).findByRole('combobox', {}, WAIT);
    await waitFor(() =>
      expect((field as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(
      await screen.findByRole('option', { name: 'Інша причина' }),
    );
  }
  return within(box).getByRole('button', {
    name: close[`${kind}Confirm`],
  });
}

const settled = async () => {
  await waitFor(() => expect(posts).toHaveLength(1), WAIT);
  await waitFor(() => expect(client.isMutating()).toBe(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
};
const noNotice = () => {
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(screen.queryByText(TEXT)).toBeNull();
};

beforeEach(() => {
  written = false;
  cardGone = false;
  posts.length = 0;
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('polygraph cancellation text [POLY-02, D244]', () => {
  it.each(KINDS)(
    'offers the text to the actor after %s',
    async (kind) => {
      mount();
      fireEvent.click(await open(kind));
      await screen.findByText(TEXT, {}, WAIT);
      expect(screen.getByRole('heading', { name: TITLE })).toBeTruthy();
      expect(screen.getByRole('button', { name: share.copy })).toBeTruthy();
      expect(
        screen
          .getByRole('link', { name: share.openTelegram })
          .getAttribute('href'),
      ).toBe('https://t.me/test_handle');
      expect(router.push).not.toHaveBeenCalled();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing after %s without the permission or a session',
    async (kind) => {
      mount({ session: null });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing after %s of a past session',
    async (kind) => {
      mount({ session: '2026-01-14T09:00:00.000Z' });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing after %s when the session starts while the dialog is open',
    async (kind) => {
      mount();
      const confirm = await open(kind);
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse(AT));
      fireEvent.click(confirm);
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing when %s fails',
    async (kind) => {
      mount({
        write: () =>
          Promise.resolve(
            Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 }),
          ),
      });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
      expect(await dialog()).toBeTruthy();
    },
    30_000,
  );

  it('keeps the text after the move back removed the access, then leaves', async () => {
    mount({ losesAccess: true });
    fireEvent.click(await open('moveBack'));
    await screen.findByText(TEXT, {}, WAIT);
    await screen.findByText(messages.errors.notFoundTitle, {}, WAIT);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', {
        name: messages.common.close,
      })[0]!,
    );
    expect(router.push).toHaveBeenCalledWith('/candidates');
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
  }, 30_000);

  it('keeps the text when the card closes before the write answers', async () => {
    let answer: ((response: Response) => void) | undefined;
    mount({
      losesAccess: true,
      write: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    fireEvent.click(await open('moveBack'));
    await waitFor(() => expect(answer).toBeDefined(), WAIT);
    written = true;
    cardGone = true;
    await act(() =>
      client.invalidateQueries({ queryKey: queryKeys.candidate(ID) }),
    );
    await screen.findByText(messages.errors.notFoundTitle, {}, WAIT);
    expect(refresh).not.toHaveBeenCalled();
    act(() =>
      answer?.(
        Response.json({
          id: APPLICATION,
          candidateId: ID,
          vacancyId: VACANCY,
          verticalId: VACANCY,
          positionId: null,
          stage: 'TL_INTERVIEW',
          ownerId: PERSON,
          sourcerId: PERSON,
          sourceType: 'DIRECT',
          version: 5,
          stageEnteredAt: '2026-12-27T09:00:00.000Z',
          createdAt: '2026-12-27T09:00:00.000Z',
        }),
      ),
    );
    expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
  }, 30_000);
});
