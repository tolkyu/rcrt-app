import { randomUUID } from 'node:crypto';
import type { BuiltinRole } from '../../server/authz/types';
import type { createTemporaryDatabase } from './temporary-database';

type TestDb = Awaited<ReturnType<typeof createTemporaryDatabase>>;

export interface App {
  id: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
}

export interface User {
  id: string;
  roles: { role: BuiltinRole; verticalId: string | null }[];
}

export async function addUser(
  db: TestDb,
  role: BuiltinRole,
  verticalId: string | null,
  fullName = `Користувач ${role}`,
): Promise<User> {
  const id = randomUUID();
  await db.admin`insert into app.app_user
    (id, auth_user_id, email, full_name, activated_at)
    values (${id}, ${randomUUID()}, ${`${id}@fixture.test`}, ${fullName}, now())`;
  await db.admin`insert into app.user_role (user_id, role, vertical_id)
    values (${id}, ${role}, ${verticalId})`;
  return { id, roles: [{ role, verticalId }] };
}

export async function pickApplication(
  db: TestDb,
  stage: string,
  except: string[] = [],
  verticalId: string | null = null,
): Promise<App> {
  const rows = await db.admin<App[]>`
    select a.id, a.candidate_id as "candidateId", a.vacancy_id as "vacancyId",
      a.vertical_id as "verticalId"
    from app.application a join app.candidate c on c.id = a.candidate_id
    where a.stage = ${stage} and a.deleted_at is null and c.deleted_at is null
      and c.vertical_id = a.vertical_id and a.id <> all(${except}::uuid[])
      and (${verticalId}::uuid is null or a.vertical_id = ${verticalId}::uuid)
    order by a.id limit 1`;
  if (!rows[0]) throw new Error(`No demo application at ${stage}`);
  return rows[0];
}
