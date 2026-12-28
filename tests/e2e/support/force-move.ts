import { expect, type Page, type TestInfo } from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };
import { E2E_USERS, type E2EUser } from '../../support/e2e-session';
import { withOwner } from '../../support/vacancy-request-db';
import {
  assignRecruiter,
  assignTeamLead,
  createSource,
  emptyWorld,
  type World,
} from './clone-suggestions';
import {
  as,
  candidateName,
  dialogOf,
  MEET,
  pickMenuItem,
  seedApplication,
  write,
  type Seeded,
} from './pipeline';

export const ADMIN = 'admin@demo';
export const RECRUITER = 'recruiter1.gambling@demo';
export const HEAD = 'head.recruiter.gambling@demo';
export const force = messages.applications.pipeline.forceMove;
export const menuItem = messages.applications.pipeline.menu.forceMove;
export const stages = messages.candidates.stages;
export const COMMENT = 'Узгоджено з керівником вертикалі';
export const AT_INPUT = '2030-03-01T14:30';
export const AT_ISO = '2030-03-01T12:30:00.000Z';
export const AT_DAY = '2030-03-01';
export const ROLES = Object.keys(E2E_USERS) as E2EUser[];

export interface ForceWorld extends World {
  vacancy: { id: string; number: string } | null;
}

export const forceWorld = (): ForceWorld => ({
  ...emptyWorld(),
  vacancy: null,
});

export async function ownVacancy(world: ForceWorld, title: string) {
  if (world.vacancy && world.vacancies.includes(world.vacancy.id))
    return world.vacancy;
  const vacancy = await createSource(world, title);
  await assignTeamLead(vacancy.id, 'vasyl.tl@demo');
  await assignRecruiter(vacancy.id, RECRUITER);
  world.vacancy = vacancy;
  return vacancy;
}

export async function seedForced(
  world: ForceWorld,
  title: string,
  name: string,
): Promise<Seeded & { name: string; vacancyId: string }> {
  const vacancy = await ownVacancy(world, title);
  const seeded = await seedApplication(RECRUITER, name, vacancy.id);
  world.candidates.push(seeded.candidateId);
  return { ...seeded, name, vacancyId: vacancy.id };
}

export const seedFor = (
  world: ForceWorld,
  info: TestInfo,
  label: string,
  title = `Примусове переміщення ${label} ${info.project.name}`,
) => seedForced(world, title, candidateName(info, label));

export async function addProvenPolygraph(applicationId: string) {
  await withOwner(async (sql) => {
    await sql`
      with target as (
        select a.id, a.vertical_id, u.id as hr
        from app.application a join app.app_user u on u.email = 'hr@demo'
        where a.id = ${applicationId}
      ), attempt as (
        insert into app.polygraph (application_id, attempt_no, status, hr_user_id,
          city, address, scheduled_at, created_at, updated_at)
        select id, 1, 'PASSED', hr, 'Київ', 'вул. Демонстраційна, 14',
          '2026-11-12T10:00:00.000Z', '2026-11-12T10:00:00.000Z',
          '2026-11-12T10:00:00.000Z' from target
        returning id
      ), file as (
        insert into app.file_object (id, bucket, storage_key, vertical_id,
          owner_type, owner_id, status, completed_at, mime_type, size_bytes,
          uploaded_by)
        select f.id, 'polygraph', t.vertical_id::text || '/' || f.id::text,
          t.vertical_id, 'polygraph', attempt.id, 'READY',
          '2026-11-12T11:00:00.000Z', 'application/pdf', 10, t.hr
        from target t, attempt, (select gen_random_uuid() as id) f
        returning id, owner_id, uploaded_by
      )
      insert into app.polygraph_result (polygraph_id, revision_no, outcome,
        file_id, recorded_by, recorded_at)
      select owner_id, 1, 'PASS', id, uploaded_by, '2026-11-12T11:00:00.000Z'
      from file`;
  });
}

export const scheduleOpenPolygraph = (applicationId: string) =>
  withOwner(async (sql) => {
    const rows = await sql`
      update app.polygraph p
      set status = 'SCHEDULED', hr_user_id = u.id, scheduled_at = ${AT_ISO},
        city = 'Київ', address = 'вул. Демонстраційна, 14'
      from app.app_user u
      where u.email = 'hr@demo' and p.application_id = ${applicationId}
        and p.status in ('UNASSIGNED', 'ASSIGNED')
      returning p.id`;
    expect(rows).toHaveLength(1);
  });

export async function forceByApi(
  applicationId: string,
  targetStage: string,
  actor: E2EUser = ADMIN,
) {
  const api = await as(actor);
  const current = await api.get(`/api/v1/applications/${applicationId}`);
  const version = current.ok()
    ? ((await current.json()) as { version: number }).version
    : 1;
  const response = await write(
    api,
    `/applications/${applicationId}/force-move`,
    {
      expectedVersion: version,
      targetStage,
      comment: COMMENT,
      ...(targetStage === 'TL_INTERVIEW'
        ? { scheduledAt: AT_ISO, meetUrl: MEET }
        : {}),
    },
  );
  const result = { status: response.status(), body: await response.text() };
  await api.dispose();
  return result;
}

export const openDialog = async (page: Page) => {
  await pickMenuItem(page, menuItem);
  await expect(dialogOf(page)).toBeVisible();
  return dialogOf(page);
};

export const stageSelect = (page: Page) =>
  dialogOf(page).getByRole('combobox', { name: new RegExp(force.stage) });

export async function chooseStage(page: Page, stage: keyof typeof stages) {
  await stageSelect(page).click();
  await page.getByRole('option', { name: stages[stage], exact: true }).click();
}

export const field = (page: Page, label: string) =>
  dialogOf(page).getByLabel(new RegExp(`^${label}`));

export const confirm = (page: Page) =>
  dialogOf(page).getByRole('button', { name: force.confirm, exact: true });

export const fillComment = (page: Page, text = COMMENT) =>
  field(page, force.comment).fill(text);

export async function fillInterview(page: Page) {
  const pipeline = messages.applications.pipeline;
  await field(page, pipeline.schedule.scheduledAt).fill(AT_INPUT);
  await field(page, pipeline.submit.meetUrl).fill(MEET);
}

export const moved = (stage: keyof typeof stages) =>
  force.done.replace('{stage}', stages[stage]);
