const movedElsewhere = (from: Element | null, target?: Element) => {
  const active = document.activeElement;
  return (
    active !== null &&
    active !== document.body &&
    active !== from &&
    active !== target &&
    !active.matches(':disabled') &&
    !active.closest('[role="dialog"], [role="alertdialog"]')
  );
};

export function focusByKey(
  key: string,
  attempts = 60,
  from: Element | null = document.activeElement,
): void {
  const target = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-focus-key="${key}"]`),
  ).find((element) => element.getClientRects().length > 0);
  if (movedElsewhere(from, target)) return;
  target?.focus();
  if (
    target &&
    !target.matches(':disabled') &&
    document.activeElement === target
  )
    return;
  if (attempts > 0)
    requestAnimationFrame(() => focusByKey(key, attempts - 1, from));
}
