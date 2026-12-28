import type { VacancyStatus } from '../../authz/types';

export function fillsVacancy(
  vacancy: { readonly status: VacancyStatus; readonly headcount: number },
  taken: number,
): boolean {
  return (
    (vacancy.status === 'OPEN' || vacancy.status === 'ON_HOLD') &&
    taken >= vacancy.headcount
  );
}
