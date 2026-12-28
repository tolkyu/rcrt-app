import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { expect, vi } from 'vitest';
import { CandidateCardView } from '@/components/candidates/candidate-card-view';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { meSchema, type Me } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

export const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const PERSON = '00000000-0000-4000-8000-000000000001';
export const APPLICATION = '00000000-0000-4000-8000-000000000011';
export const OTHER = '00000000-0000-4000-8000-000000000013';
const VACANCY = '00000000-0000-4000-8000-000000000012';
export const AT = '2099-01-14T09:00:00.000Z';
export const TEXT =
  'Добрий день! Поліграф 14.01.2099 о 11:00 (за Києвом) скасовано.';
export const TITLE = messages.applications.pipeline.cancellation.title;
export const share = messages.applications.pipeline.message;
export const close = messages.candidates.close;
export const stages = messages.candidates.stages;
export const moveLabel = messages.applications.pipeline.menu.moveBackTo.replace(
  '{stage}',
  stages.TL_INTERVIEW,
);
export const WAIT = { timeout: 10_000 };

export type Kind = 'reject' | 'withdraw' | 'moveBack';
export const KINDS: readonly Kind[] = ['reject', 'withdraw', 'moveBack'];
export type CardKind = Kind | 'forceMove';
export const CARD_KINDS: readonly CardKind[] = [...KINDS, 'forceMove'];

const application = (version: number, stage: string, losesAccess: boolean) => ({
  id: APPLICATION,
  stage,
  reachedStage: 'POLYGRAPH',
  version,
  canReject: stage === 'POLYGRAPH',
  canWithdraw: stage === 'POLYGRAPH',
  canReactivate: false,
  canManageInterview: false,
  ...(stage === 'POLYGRAPH' ? { forceTargets: ['OFFER'] } : {}),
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

export const candidateCard = (
  version: number,
  stage: string,
  losesAccess: boolean,
  second = false,
) =>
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
    applications: [
      ...(second && stage !== 'POLYGRAPH' ? [otherApplication()] : []),
      application(version, stage, losesAccess),
      ...(second && stage === 'POLYGRAPH' ? [otherApplication()] : []),
    ],
  });

const otherApplication = () => ({
  ...application(2, 'IN_WORK', false),
  id: OTHER,
  reachedStage: 'IN_WORK',
  canReject: true,
  canWithdraw: true,
  vacancy: { id: VACANCY, number: 'V-0002', title: 'Друга вакансія' },
  polygraph: undefined,
});

interface Options {
  losesAccess?: boolean;
  session?: string | null;
  permitted?: string;
  second?: boolean;
  write?: () => Promise<Response>;
}

export const server = {
  written: false,
  cardGone: false,
  posts: [] as string[],
};
export let client: QueryClient;
export const refresh = vi.fn<() => void>();

export function resetServer() {
  server.written = false;
  server.cardGone = false;
  server.posts.length = 0;
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
}

export const applicationResponse = (stage: string) =>
  Response.json({
    id: APPLICATION,
    candidateId: ID,
    vacancyId: VACANCY,
    verticalId: VACANCY,
    positionId: null,
    stage,
    ownerId: PERSON,
    sourcerId: PERSON,
    sourceType: 'DIRECT',
    version: 5,
    stageEnteredAt: '2026-12-27T09:00:00.000Z',
    createdAt: '2026-12-27T09:00:00.000Z',
  });

export function mount({
  losesAccess = false,
  session = AT,
  permitted,
  second = false,
  write,
}: Options = {}) {
  const answerWrite =
    write ??
    (() => {
      server.written = true;
      server.cardGone = losesAccess;
      return Promise.resolve(applicationResponse('REJECTED'));
    });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), 'https://example.org');
      const path = url.pathname;
      if (init?.method === 'POST') {
        server.posts.push(path);
        return answerWrite();
      }
      if (path.endsWith('/polygraph'))
        return Response.json({
          latest: null,
          actions: [],
          ...(session && !server.written && path.includes(APPLICATION)
            ? { cancellation: { scheduledAt: permitted ?? session } }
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
      if (server.cardGone)
        return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      return Response.json(
        server.written
          ? candidateCard(5, 'REJECTED', false, second)
          : candidateCard(4, 'POLYGRAPH', losesAccess, second),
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

export const planningLoaded = () =>
  waitFor(
    () =>
      expect(
        client.getQueryData(
          candidatePolygraphPlanningQuery(ID, APPLICATION).queryKey,
        ),
      ).toBeDefined(),
    WAIT,
  );
export const button = async (name: string) =>
  (await screen.findAllByRole('button', { name }, WAIT))[0]!;
export const dialog = () => screen.findByRole('alertdialog', {}, WAIT);

export async function open(kind: CardKind) {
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
  if (kind === 'forceMove') {
    const copy = messages.applications.pipeline.forceMove;
    fireEvent.keyDown(
      await button(messages.applications.pipeline.actions.more),
      { key: 'Enter' },
    );
    fireEvent.click(
      await screen.findByRole(
        'menuitem',
        { name: messages.applications.pipeline.menu.forceMove },
        WAIT,
      ),
    );
    const box = await screen.findByRole('dialog', {}, WAIT);
    const field = within(box).getByRole('combobox');
    await waitFor(() =>
      expect((field as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: stages.OFFER }));
    fireEvent.change(within(box).getByRole('textbox'), {
      target: { value: 'Причина' },
    });
    return within(box).getByRole('button', { name: copy.confirm });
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

export const settled = async () => {
  await waitFor(() => expect(server.posts).toHaveLength(1), WAIT);
  await waitFor(() => expect(client.isMutating()).toBe(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
};
export const noNotice = () => {
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(screen.queryByText(TEXT)).toBeNull();
};
