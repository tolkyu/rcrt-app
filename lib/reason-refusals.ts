import { ApiError } from '@/lib/api-client';

const valueAt = (body: unknown, keys: readonly string[]) =>
  keys.reduce<unknown>(
    (at, key): unknown =>
      typeof at === 'object' && at !== null ? Reflect.get(at, key) : undefined,
    body,
  );

export function refusedTexts(
  error: unknown,
  body: unknown,
): Partial<Record<string, string>> {
  if (!(error instanceof ApiError) || error.status !== 400) return {};
  return Object.fromEntries(
    error.fieldErrors.flatMap(({ path, code }) => {
      if (code !== 'custom' && code !== 'invalid_chars') return [];
      const keys = path.split('.').slice(1);
      const value = valueAt(body, keys);
      return typeof value === 'string' ? [[keys.join('.'), value]] : [];
    }),
  );
}

export function takeRefused(
  text: string | undefined,
  keep: (value: string) => void,
): boolean {
  if (text === undefined) return false;
  keep(text);
  return true;
}
