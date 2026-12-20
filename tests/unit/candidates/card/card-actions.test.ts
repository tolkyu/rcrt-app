import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateCardActions } from '@/components/candidates/candidate-card-actions';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

type Flag = 'canEdit' | 'canAddToVacancy' | 'canTransfer' | 'canDelete';

function show(...allowed: Flag[]) {
  const card = {
    id: 'abcdefab-abcd-4abc-8abc-abcdefabcdef',
    canEdit: allowed.includes('canEdit'),
    canAddToVacancy: allowed.includes('canAddToVacancy'),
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
