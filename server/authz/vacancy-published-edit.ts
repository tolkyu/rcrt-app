import type { PublishedVacancyColumn } from '../../lib/schemas/vacancy-published-edit';
import type { AuthContext } from './context';
import type { VerticalId } from './types';
import { hasGrantCovering, hasOwnGrant } from './vacancy-assignment';

export function canEditPublishedVacancyField(
  auth: AuthContext,
  vacancy: { verticalId: VerticalId; teamLeadId: string | null },
  field: PublishedVacancyColumn,
): boolean {
  if (field === 'probationDays')
    return hasGrantCovering(
      auth,
      'vacancy.probation_length.set',
      vacancy.verticalId,
    );
  const broad = hasGrantCovering(auth, 'vacancy.update', vacancy.verticalId);
  return (
    broad ||
    (field !== 'positionId' &&
      hasOwnGrant(
        auth,
        'vacancy.update',
        vacancy.verticalId,
        vacancy.teamLeadId,
      ))
  );
}
