import { randomUUID } from 'node:crypto';
import { DEMO_VERTICALS, demoId } from '../../server/db/seed';
import { demoPositionId } from '../../server/db/seed/vacancies';
import { withOwner } from './vacancy-request-db';

export type DeleteActor =
  | 'head.recruiter.gambling@demo'
  | 'recruiter1.gambling@demo'
  | 'recruiter2.gambling@demo'
  | 'vasyl.tl@demo';

export interface DeleteCandidateSeed {
  readonly name: string;
  readonly owner: DeleteActor;
  readonly sourcer?: DeleteActor;
  readonly stage?: 'NEW' | 'IN_WORK' | 'SUBMITTED_TO_TL';
}

export interface DeleteWorldSeed {
  readonly title: string;
  readonly createdBy: DeleteActor;
  readonly candidates: readonly DeleteCandidateSeed[];
}

export interface DeleteWorld {
  readonly vacancyId: string;
  readonly title: string;
  readonly candidateIds: string[];
  readonly applicationIds: string[];
}

const userId = (email: DeleteActor) => demoId(`user:${email}`);
const verticalId = DEMO_VERTICALS.gambling;
const positionId = demoPositionId('gambling-media-buyer-facebook');

export function addDeleteCandidate(
  world: DeleteWorld,
  { name, owner, sourcer = owner, stage = 'NEW' }: DeleteCandidateSeed,
) {
  const candidateId = randomUUID();
  const applicationId = randomUUID();
  const ownerId = userId(owner);
  const sourcerId = userId(sourcer);
  const rank = { NEW: 1, IN_WORK: 2, SUBMITTED_TO_TL: 3 }[stage];
  return withOwner(async (sql) => {
    await sql`
      insert into app.candidate (
        id, vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, created_by
      ) values (
        ${candidateId}, ${verticalId}, ${name}, lower(${name}), ${sourcerId}, ${ownerId}, now(), now(), ${ownerId}
      )`;
    await sql`
      insert into app.application (
        id, candidate_id, vacancy_id, vertical_id, position_id, stage, max_stage_reached,
        owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, created_by,
        bonus_amount_minor, bonus_scheme, bonus_fixed_at
      ) select
        ${applicationId}, ${candidateId}, v.id, ${verticalId}, ${positionId}, ${stage}, ${rank},
        ${ownerId}, ${sourcerId}, 'DIRECT', now(), now(), ${ownerId},
        terms.amount, case when terms.amount is not null then p.bonus_scheme end, now()
      from app.vacancy v
      join app.position p on p.id = v.position_id
      cross join lateral (select case when p.bonus_scheme is null then null
        when v.bonus_override then v.bonus_amount_minor
        else p.bonus_amount_minor end as amount) terms
      where v.id = ${world.vacancyId}`;
    await sql`
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      values (${world.vacancyId}, ${stage}, 1)
      on conflict (vacancy_id, stage) do update set count = app.vacancy_stage_count.count + 1`;
    world.candidateIds.push(candidateId);
    world.applicationIds.push(applicationId);
    return applicationId;
  });
}

export async function seedDeleteWorld({
  title,
  createdBy,
  candidates,
}: DeleteWorldSeed) {
  const authorId = userId(createdBy);
  const recruiter = createdBy.startsWith('recruiter') ? authorId : null;
  const vacancyId = await withOwner(async (sql) => {
    const [row] = await sql<{ id: string }[]>`
      insert into app.vacancy (
        vertical_id, position_id, team_lead_id, title, recruiter_initiated, status, headcount, opened_at, created_by
      ) values (
        ${verticalId}, ${positionId}, ${recruiter ? null : userId('vasyl.tl@demo')}, ${title}, ${recruiter !== null}, 'OPEN', 1, now(), ${authorId}
      ) returning id`;
    if (recruiter)
      await sql`
        insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by)
        values (${row!.id}, ${recruiter}, ${recruiter})`;
    return row!.id;
  });
  const world: DeleteWorld = {
    vacancyId,
    title,
    candidateIds: [],
    applicationIds: [],
  };
  for (const candidate of candidates)
    await addDeleteCandidate(world, candidate);
  return world;
}

export const storedDelete = (world: DeleteWorld) =>
  withOwner(async (sql) => {
    const [vacancy] = await sql<{ deleted: boolean }[]>`
      select deleted_at is not null as deleted from app.vacancy where id = ${world.vacancyId}`;
    const applications = await sql<
      { id: string; stage: string; reason: string | null }[]
    >`
      select id, stage, closed_reason_code as reason from app.application
      where vacancy_id = ${world.vacancyId}`;
    return {
      deleted: vacancy!.deleted,
      applications: new Map(
        applications.map(({ id, stage, reason }) => [id, { stage, reason }]),
      ),
    };
  });

export const removeDeleteWorld = (world: DeleteWorld) =>
  withOwner(async (sql) => {
    await sql`
      update app.vacancy
      set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
      where id = ${world.vacancyId} and title = ${world.title} and deleted_at is null`;
    if (world.candidateIds.length === 0) return;
    await sql`
      update app.application
      set stage = 'WITHDRAWN', closed_at = now()
      where id in ${sql(world.applicationIds)}
        and stage in ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION')`;
    await sql`
      update app.candidate
      set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
      where id in ${sql(world.candidateIds)} and deleted_at is null`;
  });

export const storedPlacement = (applicationIds: readonly string[]) =>
  withOwner(async (sql) => {
    const rows = await sql<
      {
        id: string;
        vacancyId: string;
        stage: string;
        reason: string | null;
      }[]
    >`
      select id, vacancy_id as "vacancyId", stage, closed_reason_code as reason
      from app.application where id in ${sql([...applicationIds])}`;
    return new Map(rows.map(({ id, ...row }) => [id, row]));
  });
