let current: string | null = null;

export function tabMutationId(): string {
  current ??= crypto.randomUUID();
  return current;
}
