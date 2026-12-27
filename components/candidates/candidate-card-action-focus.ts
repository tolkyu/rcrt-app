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

export function focusTargetAfterClose(
  root: HTMLElement | null,
  kind: 'reject' | 'withdraw',
  reasonCode?: string,
) {
  const candidates = [
    reasonCode
      ? root?.querySelector<HTMLElement>(`[data-close-reason="${reasonCode}"]`)
      : null,
    root?.querySelector<HTMLElement>(`[data-close-action="${kind}"]`),
    ...(root?.querySelectorAll<HTMLElement>(
      '[data-pipeline-status] [data-slot="row-actions-trigger"]',
    ) ?? []),
  ];
  return candidates.find((element) => element && shown(element)) ?? null;
}

export function focusTargetAfterSuccess(
  root: HTMLElement | null,
  reasonCode?: string,
) {
  const status = reasonCode
    ? root?.querySelector<HTMLElement>(
        '[data-polygraph-panel] > [role="status"]',
      )
    : null;
  return status ?? root?.querySelector<HTMLElement>('h1') ?? null;
}
