import { canonicalCandidateReturnPath } from '@/lib/candidate-return-path';

const KEY = 'hris.auth.next';
const MAX_AGE_MS = 15 * 60 * 1000;

export function rememberNextPath(path: string | null) {
  try {
    if (path)
      localStorage.setItem(
        KEY,
        JSON.stringify({
          path: canonicalCandidateReturnPath(path) ?? path,
          at: Date.now(),
        }),
      );
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
}

export function takeNextPath(): string | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    if (!raw) return undefined;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return undefined;
    const path = Reflect.get(value, 'path');
    const at = Reflect.get(value, 'at');
    return typeof path === 'string' &&
      typeof at === 'number' &&
      Date.now() - at < MAX_AGE_MS
      ? path
      : undefined;
  } catch {
    return undefined;
  }
}
