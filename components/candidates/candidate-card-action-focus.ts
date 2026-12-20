import type { CardDialog } from './candidate-card-actions';

const shown = (element: HTMLElement) => element.checkVisibility?.() !== false;

export function focusCardAction(root: HTMLElement | null, dialog: CardDialog) {
  const own = root?.querySelector<HTMLElement>(
    `[data-card-action="${dialog}"]`,
  );
  if (own && shown(own)) return own.focus();
  const triggers = root?.querySelectorAll<HTMLElement>(
    '[data-card-more] button',
  );
  const trigger = [...(triggers ?? [])].find(shown);
  (trigger ?? root?.querySelector<HTMLElement>('h1'))?.focus();
}
