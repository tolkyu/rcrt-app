import type { VacancyApplicationState } from './schemas/vacancy-application';

export const APPLICATION_STATE_PARAM = 'applications';

export function parseApplicationState(
  value: string | readonly string[] | null | undefined,
): VacancyApplicationState {
  const single =
    typeof value === 'string'
      ? value
      : value?.length === 1
        ? value[0]
        : undefined;
  return single === 'closed' ? 'closed' : 'active';
}

export function applicationStateSearch(
  current: URLSearchParams,
  state: VacancyApplicationState,
): string {
  const next = new URLSearchParams(current);
  for (const key of ['cursor', 'q', 'search', 'email', 'phone'])
    next.delete(key);
  if (state === 'closed') next.set(APPLICATION_STATE_PARAM, 'closed');
  else next.delete(APPLICATION_STATE_PARAM);
  const text = next.toString();
  return text ? `?${text}` : '';
}
