export function focusByKey(key: string, attempts = 60): void {
  const target = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-focus-key="${key}"]`),
  ).find((element) => element.getClientRects().length > 0);
  target?.focus();
  if (
    target &&
    !target.matches(':disabled') &&
    document.activeElement === target
  )
    return;
  if (attempts > 0) requestAnimationFrame(() => focusByKey(key, attempts - 1));
}
