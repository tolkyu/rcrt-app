import { randomUUID } from 'node:crypto';
import { DEMO_VERTICALS } from '../../server/db/seed';
import {
  removeDeleteWorld,
  seedDeleteWorld,
  type DeleteWorld,
} from './vacancy-delete-db';
import { withOwner } from './vacancy-request-db';

export interface HandoverWorld {
  readonly delete: DeleteWorld;
  readonly applicationId: string;
  readonly candidateName: string;
  readonly hrId: string;
  readonly hrName: string;
}

export async function seedHandoverWorld(
  suffix: string,
): Promise<HandoverWorld> {
  const candidateName = `Кандидат поліграфа ${suffix}`;
  const hrName = `Тимчасовий HR ${suffix}`;
  const hrId = randomUUID();
  const world = await seedDeleteWorld({
    title: `Поліграф E2E ${suffix}`,
    createdBy: 'head.recruiter.gambling@demo',
    candidates: [{ name: candidateName, owner: 'recruiter1.gambling@demo' }],
  });
  const applicationId = world.applicationIds[0]!;
  try {
    await withOwner((sql) =>
      sql.begin(async (tx) => {
        await tx`
          insert into app.app_user (id, email, full_name, activated_at)
          values (${hrId}, ${`${hrId}@fixture.test`}, ${hrName}, now())`;
        await tx`
          insert into app.user_role (user_id, role, vertical_id)
          values (${hrId}, 'HR', ${DEMO_VERTICALS.gambling})`;
        await tx`
          update app.application set stage = 'POLYGRAPH', max_stage_reached = 5
          where id = ${applicationId}`;
        await tx`
          update app.vacancy_stage_count set stage = 'POLYGRAPH'
          where vacancy_id = ${world.vacancyId} and stage = 'NEW'`;
        await tx`
          insert into app.polygraph (application_id, attempt_no, status, hr_user_id)
          values (${applicationId}, 1, 'ASSIGNED', ${hrId})`;
      }),
    );
  } catch (error) {
    await removeDeleteWorld(world);
    throw error;
  }
  return { delete: world, applicationId, candidateName, hrId, hrName };
}

export async function removeHandoverWorld(world: HandoverWorld) {
  try {
    await withOwner((sql) =>
      sql.begin(async (tx) => {
        await tx`
          delete from app.polygraph where application_id = ${world.applicationId}`;
        await tx`delete from app.user_role where user_id = ${world.hrId}`;
        await tx`delete from app.app_user where id = ${world.hrId}`;
      }),
    );
  } finally {
    await removeDeleteWorld(world.delete);
  }
}
