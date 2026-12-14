export function createAttemptKeys(
  newKey: () => string = () => crypto.randomUUID(),
) {
  let current: { signature: string; key: string } | null = null;
  return {
    keyFor(body: unknown): string {
      const signature = JSON.stringify(body);
      if (current?.signature !== signature)
        current = { signature, key: newKey() };
      return current.key;
    },
    reset() {
      current = null;
    },
  };
}
