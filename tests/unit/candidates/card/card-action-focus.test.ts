import { afterEach, expect, it, vi } from 'vitest';
import { focusCardAction } from '@/components/candidates/candidate-card-action-focus';
import type { CardDialog } from '@/components/candidates/candidate-card-actions';

function fixture() {
  const root = document.createElement('div');
  root.innerHTML =
    '<h1 tabindex="-1">Candidate</h1><button data-card-action="merge">Merge</button><span data-card-more><button>Phone</button><button>Desktop</button></span>';
  document.body.append(root);
  const own = root.querySelector('button');
  const heading = root.querySelector('h1');
  const triggers = root.querySelectorAll<HTMLButtonElement>(
    '[data-card-more] button',
  );
  const phone = triggers[0];
  const desktop = triggers[1];
  if (!own || !heading || !phone || !desktop)
    throw new Error('Missing fixture');
  return { root, own, heading, phone, desktop };
}
function visibility(element: HTMLElement, visible: boolean | undefined) {
  Object.defineProperty(element, 'checkVisibility', {
    configurable: true,
    value: visible === undefined ? undefined : () => visible,
  });
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
it.each([
  'add',
  'transfer',
  'former',
  'unflag',
  'merge',
  'delete',
] satisfies CardDialog[])(
  'focuses the exact visible %s action ahead of menu fallbacks',
  (kind) => {
    const { root, own } = fixture();
    own.dataset.cardAction = kind;
    visibility(own, true);
    focusCardAction(root, kind);
    expect(document.activeElement).toBe(own);
  },
);
it('treats a missing checkVisibility method as visible', () => {
  const { root, own } = fixture();
  visibility(own, undefined);
  focusCardAction(root, 'merge');
  expect(document.activeElement).toBe(own);
});
it('skips a hidden own action and hidden menu trigger before the first visible trigger', () => {
  const { root, own, phone, desktop } = fixture();
  visibility(own, false);
  visibility(phone, false);
  visibility(desktop, true);
  focusCardAction(root, 'merge');
  expect(document.activeElement).toBe(desktop);
});
it('uses the heading when all matching actions and menu triggers are hidden', () => {
  const { root, own, phone, desktop, heading } = fixture();
  for (const element of [own, phone, desktop]) visibility(element, false);
  focusCardAction(root, 'merge');
  expect(document.activeElement).toBe(heading);
});
it('uses the heading when no matching action or menu trigger exists', () => {
  const { root, own, phone, desktop, heading } = fixture();
  own.remove();
  phone.remove();
  desktop.remove();
  focusCardAction(root, 'merge');
  expect(document.activeElement).toBe(heading);
});
it('leaves current focus intact when the root is absent', () => {
  const { own } = fixture();
  own.focus();
  focusCardAction(null, 'merge');
  expect(document.activeElement).toBe(own);
});
