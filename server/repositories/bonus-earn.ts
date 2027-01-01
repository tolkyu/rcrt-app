import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, candidate, vacancy } from '../db/schema';
import type { KyivDate } from '../domain/pipeline/working-days';

export async function listBonusDue(
  db: DbExecutor,
  today: KyivDate,
  after: string | null,
  limit: number,
) {
  const due = sql`(
    (${application.bonusAmountMinor} is not null
      and ${application.stage} in ('OFFER', 'PROBATION', 'PROBATION_PASSED')
      and not exists (select 1 from app.bonus_part b
        where b.application_id = ${application.id})
      and (exists (select 1 from app.offer o
          where o.application_id = ${application.id} and o.status = 'ACCEPTED')
        or exists (select 1 from app.probation p
          where p.application_id = ${application.id})))
    or exists (
      select 1 from app.bonus_part b
      join app.candidate c on c.id = ${application.candidateId}
      left join app.probation p on p.application_id = b.application_id
      where b.application_id = ${application.id} and (
        (b.state = 'PLANNED' and (
          (b.kind = 'DAY_30' and b.expected_on <= ${today})
          or (b.kind = 'PASS' and p.status = 'PASSED' and b.expected_on <= ${today})
          or ${application.stage} in ('REJECTED', 'WITHDRAWN', 'PROBATION_FAILED')
          or c.former_employee
          or exists (
            select 1 from app.application earlier
            join app.probation prior on prior.application_id = earlier.id
            where earlier.candidate_id = ${application.candidateId}
              and earlier.created_at < ${application.createdAt}
              and prior.status in ('PASSED', 'FAILED'))
        ))
        or (b.state = 'CANCELLED' and not b.recipient_is_admin
          and not c.former_employee and (
            ${application.stage} in ('OFFER', 'PROBATION', 'PROBATION_PASSED')
            or (${application.stage} = 'PROBATION_FAILED' and b.kind = 'DAY_30'
              and p.actual_end_date >= p.start_date + 30)))
      )))`;
  return db
    .select({ id: application.id })
    .from(application)
    .where(and(due, after ? gt(application.id, after) : undefined))
    .orderBy(asc(application.id))
    .limit(limit);
}

export async function lockApplicationForBonus(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
    })
    .from(application)
    .where(eq(application.id, applicationId))
    .for('update', { skipLocked: true });
  return row ?? null;
}

export async function lockCandidateForBonus(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
    .for('no key update', { skipLocked: true });
  return row ?? null;
}

export async function lockVacancyForBonus(db: DbExecutor, vacancyId: string) {
  const [row] = await db
    .select({ id: vacancy.id })
    .from(vacancy)
    .where(eq(vacancy.id, vacancyId))
    .for('share', { skipLocked: true });
  return row ?? null;
}
