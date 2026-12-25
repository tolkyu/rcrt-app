import { z } from 'zod';
import { acknowledgedWarnings } from './application';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

const common = {
  expectedVersion,
  ownerId: uuid.optional().meta({
    description:
      'Allowed only when the candidate has no eligible default owner, as when adding to a vacancy',
  }),
  acknowledged: acknowledgedWarnings,
};

export const reactivateApplicationSchema = z.union([
  z.object({ ...common, vacancyId: uuid }).strict(),
  z.object({ ...common, positionId: uuid, expectedVacancyId: uuid }).strict(),
]);
export type ReactivateApplicationInput = z.output<
  typeof reactivateApplicationSchema
>;
