import type { SQL } from 'drizzle-orm';
import { can } from '../../authz/can';
import type { AuthContext } from '../../authz/context';
import type { UserId, VacancyRef, VerticalId } from '../../authz/types';
import type { DbExecutor } from '../../db';
import { findAddTarget, type AddTarget } from '../../repositories/application';
import { findVacancyHead } from '../../repositories/vacancy';

export const vacancyRef = (row: AddTarget): VacancyRef => ({
  type: 'vacancy',
  id: row.id,
  verticalId: row.verticalId as VerticalId,
  status: row.status,
  teamLeadId: row.teamLeadId as UserId | null,
  createdBy: row.createdBy as UserId,
  neverOpened: row.openedAt === null,
  recruiterInitiated: row.recruiterInitiated,
  assignedRecruiterIds: [],
  maxApplicationStage: null,
});

export async function mayAddToVacancy(
  db: DbExecutor,
  auth: AuthContext,
  row: AddTarget,
  workScope: SQL,
): Promise<boolean> {
  return (
    can(auth, 'application.create', vacancyRef(row)) &&
    (await findVacancyHead(db, workScope, row.id)) !== null
  );
}

export async function canAddToVacancy(
  db: DbExecutor,
  auth: AuthContext,
  vacancyId: string,
  workScope: SQL,
): Promise<boolean> {
  const row = await findAddTarget(db, workScope, vacancyId);
  return row !== null && can(auth, 'application.create', vacancyRef(row));
}
