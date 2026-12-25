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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateCardActions } from '@/components/candidates/candidate-card-actions';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const failedChunk = vi.hoisted(() => ({ attempts: 0 }));
vi.mock('@/components/candidates/candidate-card-more-menu', () => {
  failedChunk.attempts += 1;
  throw new Error('Controlled menu chunk failure');
});

type Flag =
  | 'canEdit'
  | 'canAddToVacancy'
  | 'canSubmitToPosition'
  | 'canTransfer'
  | 'canDelete'
  | 'canSetFormerEmployee'
  | 'canClearFormerEmployee'
  | 'canMerge';

function show(...allowed: Flag[]) {
  const card = {
    formerEmployee: allowed.includes('canClearFormerEmployee'),
    canSetFormerEmployee: allowed.includes('canSetFormerEmployee'),
    canClearFormerEmployee: allowed.includes('canClearFormerEmployee'),
    canMerge: allowed.includes('canMerge'),
    id: 'abcdefab-abcd-4abc-8abc-abcdefabcdef',
    canEdit: allowed.includes('canEdit'),
    canAddToVacancy: allowed.includes('canAddToVacancy'),
    canSubmitToPosition: allowed.includes('canSubmitToPosition'),
    canTransfer: allowed.includes('canTransfer'),
    canDelete: allowed.includes('canDelete'),
  } as CandidateCard;
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages: candidatesClientMessages(messages),
      children: createElement(CandidateCardActions, {
        card,
        onOpen: vi.fn(),
        shareRef: null,
        sharing: false,
        onShare: vi.fn(),
      }),
    }),
  );
}

const hiddenOnPhone = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-card-action]')]
    .filter((item) => item.classList.contains('max-md:hidden'))
    .map((item) => item.getAttribute('data-card-action'));
const more = () =>
  screen.queryByRole('button', { name: messages.candidates.actions.more });
const menus = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-card-more]')].map(
    (item) => item.className,
  );

afterEach(cleanup);

describe('card header actions on a phone [CAND-06]', () => {
  it.each<Flag[]>([
    ['canEdit'],
    ['canEdit', 'canAddToVacancy'],
    ['canTransfer', 'canDelete'],
  ])('keeps up to two actions inline: %s %s', (...allowed) => {
    const { container } = show(...allowed);
    expect(hiddenOnPhone(container)).toEqual([]);
    expect(more()).toBeNull();
  });

  it('keeps «Редагувати» and moves the rest into the menu from three actions', () => {
    const { container } = show('canEdit', 'canTransfer', 'canDelete');
    expect(hiddenOnPhone(container)).toEqual(['transfer', 'delete']);
    expect(more()).not.toBeNull();
  });

  it('keeps the first allowed action when there is no edit right', () => {
    const { container } = show('canAddToVacancy', 'canTransfer', 'canDelete');
    expect(hiddenOnPhone(container)).toEqual(['transfer', 'delete']);
    expect(more()).not.toBeNull();
  });
});

describe('«Подати на посаду» in the header [ROUTE-02]', () => {
  it('comes first and moves into the menu on a phone behind «Редагувати»', () => {
    const { container } = show(
      'canEdit',
      'canSubmitToPosition',
      'canAddToVacancy',
    );
    expect(container.querySelector('[data-card-action]')?.textContent).toBe(
      messages.candidates.actions.submitToPosition,
    );
    expect(hiddenOnPhone(container)).toEqual(['position', 'add']);
  });

  it('is absent without the right', () => {
    const { container } = show('canEdit', 'canAddToVacancy');
    expect(container.querySelector('[data-card-action="position"]')).toBeNull();
  });
});

describe('rare card actions [CAND-05, CAND-02, D66]', () => {
  it.each<Flag>(['canSetFormerEmployee', 'canClearFormerEmployee', 'canMerge'])(
    'keeps %s in the menu on a phone and a desktop',
    (flag) => {
      const { container } = show('canEdit', flag);
      expect(menus(container)).toEqual([
        'md:hidden',
        'max-md:hidden [&>button]:size-11',
      ]);
      expect(container.querySelectorAll('[data-card-action]')).toHaveLength(0);
    },
  );

  it('shows no menu without a right', () => {
    const { container } = show('canEdit');
    expect(menus(container)).toEqual([]);
  });
});

it('keeps a focusable trigger after chunk failure and reloads on the next activation', async () => {
  const view = show('canEdit', 'canMerge');
  const button = view.container.querySelector('[data-card-more] button');
  if (!(button instanceof HTMLButtonElement))
    throw new Error('Missing menu trigger');
  fireEvent.keyDown(button, { key: 'Enter' });
  await waitFor(() => expect(failedChunk.attempts).toBe(1));
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
  const fallback = view.container.querySelector('[data-card-more] button');
  if (!(fallback instanceof HTMLButtonElement))
    throw new Error('Missing fallback');
  fallback.focus();
  expect(document.activeElement).toBe(fallback);
  const reload = vi.fn();
  const original = window;
  vi.stubGlobal(
    'window',
    new Proxy(original, {
      get: (target, key) =>
        key === 'location' ? { reload } : Reflect.get(target, key, target),
    }),
  );
  try {
    fireEvent.keyDown(fallback, { key: 'Enter' });
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(screen.queryByRole('menu')).toBeNull();
});
