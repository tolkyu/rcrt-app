import { expect, type APIRequestContext, type Page } from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };
import type { VacancyDetail } from '../../../lib/schemas/vacancy';
import { DEMO_VERTICALS, demoId } from '../../../server/db/seed';
import { demoPositionId } from '../../../server/db/seed/vacancies';
import { MUTATION_HEADERS, type E2EUser } from '../../support/e2e-session';
import { openHydrated } from '../../support/hydration';
import { withOwner } from '../../support/vacancy-request-db';
import { as, write } from './pipeline';

export const s = messages.vacancies.cloneSuggestions;
const poolCopy = messages.vacancies.pool;
const HEAD: E2EUser = 'head.recruiter.gambling@demo';

export const userId = (email: E2EUser) => demoId(`user:${email}`);
export const addName = (name: string) =>
  poolCopy.addLabel.replace('{name}', name);

export interface World {
  readonly vacancies: string[];
  readonly candidates: string[];
}

export const emptyWorld = (): World => ({ vacancies: [], candidates: [] });

export const block = (page: Page) =>
  page.getByRole('region', { name: s.title });
export const blockHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: s.title });
export const suggestions = (page: Page) =>
  page.getByRole('list', { name: s.title }).getByRole('listitem');
export const addButton = (page: Page, name: string) =>
  block(page).getByRole('button', { name: addName(name), exact: true });

async function created<T>(
  api: APIRequestContext,
  path: string,
  data: object,
  status: number,
) {
  const response = await write(api, path, data);
  expect(response.status(), await response.text()).toBe(status);
  return (await response.json()) as T;
}

export async function createSource(
  world: World,
  title: string,
  recruiters: readonly E2EUser[] = [],
) {
  const api = await as(HEAD);
  const vacancy = await created<VacancyDetail>(
    api,
    '/vacancies',
    {
      mode: 'PUBLISH',
      verticalId: DEMO_VERTICALS.gambling,
      positionId: demoPositionId('gambling-media-buyer-facebook'),
      title,
    },
    201,
  );
  world.vacancies.push(vacancy.id);
  await api.dispose();
  for (const recruiter of recruiters)
    await withOwner(
      (sql) => sql`
        insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by)
        values (${vacancy.id}, ${userId(recruiter)}, ${userId(HEAD)})`,
    );
  return { id: vacancy.id, number: vacancy.number };
}

export async function addRejected(
  world: World,
  sourceId: string,
  {
    name,
    owner = HEAD,
    title = 'Медіабаєр',
    reason = 'SALARY_MISMATCH',
    closedAt = '2026-11-10T09:00:00.000Z',
    formerEmployee = false,
  }: {
    name: string;
    owner?: E2EUser;
    title?: string | null;
    reason?: string;
    closedAt?: string;
    formerEmployee?: boolean;
  },
) {
  const api = await as(owner);
  const candidate = await created<{ id: string }>(
    api,
    '/candidates',
    {
      verticalId: DEMO_VERTICALS.gambling,
      fullName: name,
      currentTitle: title,
      sourceChannel: 'DJINNI',
    },
    201,
  );
  world.candidates.push(candidate.id);
  const application = await created<{ id: string }>(
    api,
    '/applications',
    { candidateId: candidate.id, vacancyId: sourceId },
    201,
  );
  await api.dispose();
  await withOwner(async (sql) => {
    await sql`
      update app.application
      set stage = 'REJECTED', closed_from_stage = 'NEW', closed_by = owner_id,
        closed_at = ${closedAt}, stage_entered_at = ${closedAt},
        closed_reason_code = ${reason}
      where id = ${application.id}`;
    await sql`
      delete from app.vacancy_stage_count where vacancy_id = ${sourceId}`;
    await sql`
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      select vacancy_id, stage, count(*)::integer from app.application
      where vacancy_id = ${sourceId} and deleted_at is null
      group by vacancy_id, stage`;
    if (formerEmployee)
      await sql`
        update app.candidate set former_employee = true
        where id = ${candidate.id}`;
  });
  return { id: candidate.id, name };
}

export async function cloneByApi(
  world: World,
  sourceId: string,
  author: E2EUser = HEAD,
) {
  const api = await as(author);
  const clone = await created<VacancyDetail>(
    api,
    `/vacancies/${sourceId}/clone`,
    {},
    201,
  );
  world.vacancies.push(clone.id);
  await api.dispose();
  return { id: clone.id, number: clone.number };
}

const read = async (api: APIRequestContext, id: string) => {
  const response = await api.get(`/api/v1/vacancies/${id}`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as VacancyDetail;
};

export async function publishByApi(id: string) {
  const api = await as(HEAD);
  const { version } = await read(api, id);
  await created(
    api,
    `/vacancies/${id}/publish`,
    { expectedVersion: version },
    200,
  );
  await api.dispose();
}

export async function assignRecruiter(id: string, recruiter: E2EUser) {
  const api = await as(HEAD);
  const { version } = await read(api, id);
  const response = await write(api, `/vacancies/${id}/recruiters`, {
    recruiterIds: [userId(recruiter)],
    expectedVersion: version,
  });
  expect(response.ok(), await response.text()).toBe(true);
  await api.dispose();
}

export async function assignTeamLead(id: string, teamLead: E2EUser) {
  const api = await as(HEAD);
  const { version } = await read(api, id);
  const response = await api.put(`/api/v1/vacancies/${id}/team-lead`, {
    headers: MUTATION_HEADERS,
    data: { teamLeadId: userId(teamLead), expectedVersion: version },
  });
  expect(response.ok(), await response.text()).toBe(true);
  await api.dispose();
}

export const putOnHold = (id: string) =>
  withOwner(
    (sql) =>
      sql`update app.vacancy set status = 'ON_HOLD', version = version + 1 where id = ${id}`,
  );

export const openCardOf = async (page: Page, id: string) => {
  await openHydrated(page, `/vacancies/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

export async function removeWorld(world: World) {
  const vacancies = world.vacancies.splice(0);
  const candidates = world.candidates.splice(0);
  if (!vacancies.length && !candidates.length) return;
  const owned = () =>
    withOwner(async (sql) => {
      const rows = await sql<{ id: string }[]>`
        select id from app.vacancy
        where id in ${sql(vacancies)} or cloned_from_vacancy_id in ${sql(vacancies)}`;
      return rows.map((row) => row.id);
    });
  const all = vacancies.length ? await owned().catch(() => vacancies) : [];
  const results = await Promise.allSettled([
    ...candidates.map((id) =>
      withOwner(async (sql) => {
        await sql`
          update app.application
          set deleted_at = now(), deleted_by = owner_id, delete_reason = 'E2E cleanup'
          where candidate_id = ${id} and deleted_at is null`;
        await sql`
          update app.candidate
          set deleted_at = now(), deleted_by = sourcer_id, delete_reason = 'E2E cleanup'
          where id = ${id} and deleted_at is null`;
      }),
    ),
    ...all.map((id) =>
      withOwner(async (sql) => {
        await sql`
          update app.vacancy
          set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
          where id = ${id} and deleted_at is null`;
        await sql`delete from app.vacancy_stage_count where vacancy_id = ${id}`;
      }),
    ),
  ]);
  expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
}
