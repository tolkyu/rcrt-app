import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { meSchema } from '@/lib/schemas/me';
import { queryKeys } from '@/lib/query-keys';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  CandidateCardActions,
  type CardDialog,
} from '@/components/candidates/candidate-card-actions';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };
const boundary = vi.hoisted(() => {
  let release = () => {};
  const promise = new Promise<void>((done) => {
    release = done;
  });
  return { promise, release };
});
vi.mock('@/components/candidates/candidate-card-more-menu', async (load) => {
  await boundary.promise;
  return load();
});
const copy = messages.candidates.actions;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '1',
  version: 1,
  fullName: 'Fixture',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: null,
  owner: { id: ID, fullName: 'Owner', isActive: true },
  lastActivityAt: '2026-11-16T08:00:00.000Z',
  photoFileId: null,
  verticalId: ID,
  canEdit: true,
  canAddToVacancy: true,
  canSubmitToPosition: false,
  canDelete: true,
  canTransfer: true,
  canSetFormerEmployee: true,
  canClearFormerEmployee: false,
  canMerge: true,
  formerEmployee: false,
  applications: [],
});
function tree(
  value = card,
  onOpen: (dialog: CardDialog) => void = vi.fn(),
  onShare: () => void = vi.fn(),
) {
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    messages,
    children: createElement(CandidateCardActions, {
      card: value,
      onOpen,
      onShare,
      shareRef: null,
      sharing: false,
    }),
  });
}
function trigger(container: HTMLElement) {
  const button = container.querySelector('[data-card-more] button');
  if (!(button instanceof HTMLButtonElement))
    throw new Error('Missing menu trigger');
  return button;
}
afterEach(cleanup);
it('keeps common/share immediate and prevents pending dismissed or revoked menus reopening', async () => {
  const onShare = vi.fn();
  const opened = vi.fn();
  const first = render(tree(card, opened, onShare));
  expect(screen.getByRole('link', { name: copy.edit })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: copy.share }));
  expect(onShare).toHaveBeenCalledTimes(1);
  const button = trigger(first.container);
  expect(button.classList.contains('h-11')).toBe(true);
  fireEvent.keyDown(button, { key: 'Enter' });
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.keyDown(button, { key: 'Escape' });
  fireEvent.keyDown(button, { key: 'x' });
  fireEvent.pointerDown(button, { button: 2, ctrlKey: false });
  fireEvent.pointerDown(button, { button: 0, ctrlKey: true });
  const revoked = render(tree());
  fireEvent.keyDown(trigger(revoked.container), { key: 'Enter' });
  revoked.rerender(
    tree({ ...card, canMerge: false, canSetFormerEmployee: false }),
  );
  const removed = render(tree());
  fireEvent.keyDown(trigger(removed.container), { key: 'Enter' });
  removed.unmount();
  const client = new QueryClient();
  const me = meSchema.parse({
    user: { id: ID, email: 'viewer@demo', fullName: 'Viewer', timezone: 'UTC' },
    grants: [],
    roles: [],
    mfaRequired: false,
  });
  client.setQueryData(queryKeys.me(), me);
  client.setQueryData(queryKeys.candidate(ID), card);
  const actorOpened = vi.fn();
  function ActorOwner() {
    const access = useCandidateCardAccess({
      candidateId: ID,
      grants: [],
      readKeys: [queryKeys.candidate(ID)],
      clearLocal: () => {},
      refresh: () => {},
    });
    return access.state.kind === 'unavailable'
      ? null
      : tree(card, (dialog) => {
          if (access.enabled()) actorOpened(dialog);
        });
  }
  const actor = render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(ActorOwner),
    }),
  );
  fireEvent.keyDown(trigger(actor.container), { key: 'Enter' });
  act(() =>
    client.setQueryData(queryKeys.me(), {
      ...me,
      user: { ...me.user, id: '11111111-1111-4111-8111-111111111111' },
    }),
  );
  const blurred = render(tree());
  fireEvent.keyDown(trigger(blurred.container), { key: ' ' });
  fireEvent.blur(trigger(blurred.container), {
    relatedTarget: first.container.querySelector('a'),
  });
  const oldHandler = vi.fn();
  const latestHandler = vi.fn();
  const live = render(tree(card, oldHandler));
  fireEvent.keyDown(trigger(live.container), { key: 'ArrowDown' });
  fireEvent.keyDown(trigger(live.container), { key: 'ArrowDown' });
  live.rerender(tree(card, latestHandler));
  await act(async () => {
    boundary.release();
    await boundary.promise;
  });
  await screen.findByRole('menu');
  fireEvent.click(screen.getByRole('menuitem', { name: copy.transfer }));
  expect(latestHandler).toHaveBeenCalledTimes(1);
  expect(oldHandler).not.toHaveBeenCalled();
  expect(actorOpened).not.toHaveBeenCalled();
  live.unmount();
  actor.unmount();
  client.clear();
  revoked.unmount();
  blurred.unmount();
  expect(screen.queryByRole('menu')).toBeNull();
  expect(opened).not.toHaveBeenCalled();
  fireEvent.keyDown(button, { key: 'Enter' });
  await screen.findByRole('menu');
  const labels = screen
    .getAllByRole('menuitem')
    .map((item) => item.textContent);
  expect(labels).toEqual([
    copy.addToVacancy,
    copy.transfer,
    copy.setFormerEmployee,
    copy.merge,
    copy.delete,
  ]);
  expect(screen.getByRole('separator')).toBeDefined();
  fireEvent.click(screen.getByRole('menuitem', { name: copy.merge }));
  expect(opened).toHaveBeenCalledWith('merge');
});
it.each(['Enter', ' ', 'ArrowDown'])(
  'opens on first %s and dispatches once with latest handler',
  async (key) => {
    const old = vi.fn();
    const latest = vi.fn();
    const view = render(tree(card, old));
    view.rerender(tree(card, latest));
    fireEvent.keyDown(trigger(view.container), { key });
    await screen.findByRole('menu');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: copy.transfer }));
    expect(latest).toHaveBeenCalledTimes(1);
    expect(old).not.toHaveBeenCalled();
  },
);
it('supports pointer activation and updated capability removal without stale menu items', async () => {
  const opened = vi.fn();
  const view = render(tree(card, opened));
  fireEvent.pointerDown(trigger(view.container), { button: 0, ctrlKey: false });
  await screen.findByRole('menu');
  view.rerender(
    tree({ ...card, canMerge: false, canSetFormerEmployee: false }, opened),
  );
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.keyDown(trigger(view.container), { key: 'Enter' });
  await screen.findByRole('menu');
  expect(screen.queryByRole('menuitem', { name: copy.merge })).toBeNull();
  expect(
    screen.queryByRole('menuitem', { name: copy.setFormerEmployee }),
  ).toBeNull();
});
