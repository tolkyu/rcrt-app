import { randomUUID } from 'node:crypto';
import {
  expect,
  request,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };
import { demoVacancyId } from '../../../server/db/seed/vacancies';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
  type E2EUser,
} from '../../support/e2e-session';
import { withOwner } from '../../support/vacancy-request-db';
import { openHydrated } from '../../support/hydration';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  viewportOf,
} from '../screens';

export const copy = messages.applications.pipeline;
export const VACANCY = demoVacancyId('vasyl-facebook-senior');
export const MEET = 'https://meet.google.com/abc-defg-hij';

export const as = (email: E2EUser) =>
  request.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile(email),
  });

export const write = async (
  api: APIRequestContext,
  path: string,
  data: object,
  attempt = 0,
): Promise<APIResponse> => {
  const response = await api.post(`/api/v1${path}`, {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data,
  });
  if (response.status() !== 429 || attempt >= 3) return response;
  const wait = Number(response.headers()['retry-after'] ?? 30);
  await new Promise((resolve) => setTimeout(resolve, (wait + 1) * 1000));
  return write(api, path, data, attempt + 1);
};

async function json<T>(
  response: Awaited<ReturnType<typeof write>>,
  status: number,
) {
  expect(response.status(), await response.text()).toBe(status);
  return (await response.json()) as T;
}

export interface Seeded {
  candidateId: string;
  applicationId: string;
}

export async function seedApplication(
  owner: E2EUser,
  fullName: string,
  vacancyId = VACANCY,
): Promise<Seeded> {
  const api = await as(owner);
  const verticals = await json<{ items: { id: string; name: string }[] }>(
    await api.get('/api/v1/verticals'),
    200,
  );
  const candidate = await json<{ id: string }>(
    await write(api, '/candidates', {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName,
      sourceChannel: 'DJINNI',
    }),
    201,
  );
  const application = await json<{ id: string }>(
    await write(api, '/applications', {
      candidateId: candidate.id,
      vacancyId,
    }),
    201,
  );
  await api.dispose();
  return { candidateId: candidate.id, applicationId: application.id };
}

const versionOf = async (api: APIRequestContext, applicationId: string) =>
  (
    await json<{ version: number }>(
      await api.get(`/api/v1/applications/${applicationId}`),
      200,
    )
  ).version;

export async function advance(
  actor: E2EUser,
  applicationId: string,
  to: 'IN_WORK' | 'SUBMITTED_TO_TL',
) {
  const api = await as(actor);
  await json(
    await write(api, `/applications/${applicationId}/start-screening`, {
      expectedVersion: await versionOf(api, applicationId),
      scheduledAt: '2026-11-16T09:00:00.000Z',
      meetUrl: MEET,
    }),
    200,
  );
  if (to === 'SUBMITTED_TO_TL')
    await json(
      await write(api, `/applications/${applicationId}/submit-to-tl`, {
        expectedVersion: await versionOf(api, applicationId),
        screeningNotes: 'Нотатки зі скринінгу для тімліда',
        tlSummary: 'Підсумок для тімліда',
      }),
      200,
    );
  await api.dispose();
}

export async function declineAsTeamLead(applicationId: string) {
  const api = await as('vasyl.tl@demo');
  await json(
    await write(api, `/applications/${applicationId}/tl-decline`, {
      expectedVersion: await versionOf(api, applicationId),
      reasonCode: 'TL_DECLINED_PROFILE',
    }),
    200,
  );
  await api.dispose();
}

export async function acceptAsTeamLead(applicationId: string) {
  const api = await as('vasyl.tl@demo');
  await json(
    await write(api, `/applications/${applicationId}/tl-accept`, {
      expectedVersion: await versionOf(api, applicationId),
    }),
    200,
  );
  await api.dispose();
}

export async function scheduleInterview(
  actor: E2EUser,
  applicationId: string,
  scheduledAt: string,
) {
  const api = await as(actor);
  await json(
    await write(api, `/applications/${applicationId}/schedule-tl-interview`, {
      expectedVersion: await versionOf(api, applicationId),
      scheduledAt,
      meetUrl: MEET,
    }),
    200,
  );
  await api.dispose();
}

export async function bumpVersion(actor: E2EUser, applicationId: string) {
  const api = await as(actor);
  await json(
    await write(api, `/applications/${applicationId}/withdraw`, {
      expectedVersion: await versionOf(api, applicationId),
    }),
    200,
  );
  await api.dispose();
}

const expectOk = async (response: APIResponse) =>
  expect(response.ok(), await response.text()).toBe(true);

export async function cleanup(seeded: Seeded | null) {
  if (!seeded) return;
  const api = await as('head.recruiter.gambling@demo');
  const detail = await api.get(`/api/v1/applications/${seeded.applicationId}`);
  if (detail.status() !== 404) {
    const { version, actions } = await json<{
      version: number;
      actions: { action: string }[];
    }>(detail, 200);
    if (actions.some((item) => item.action === 'WITHDRAW'))
      await expectOk(
        await write(api, `/applications/${seeded.applicationId}/withdraw`, {
          expectedVersion: version,
        }),
      );
  }
  const card = await api.get(`/api/v1/candidates/${seeded.candidateId}`);
  if (card.status() !== 404) {
    const { version } = await json<{ version: number }>(card, 200);
    await expectOk(
      await write(api, `/candidates/${seeded.candidateId}/delete`, {
        expectedVersion: version,
        reason: 'Прибирання після тесту',
      }),
    );
  }
  await api.dispose();
}

export type Late = 'TL_INTERVIEW' | 'POLYGRAPH' | 'OFFER';

const REACHED: Record<Late, number> = {
  TL_INTERVIEW: 4,
  POLYGRAPH: 5,
  OFFER: 6,
};

const ENTERED_FROM: Record<Late, Late | 'SUBMITTED_TO_TL'> = {
  TL_INTERVIEW: 'SUBMITTED_TO_TL',
  POLYGRAPH: 'TL_INTERVIEW',
  OFFER: 'POLYGRAPH',
};

export async function placeLate(applicationId: string, stage: Late) {
  const passed = stage !== 'TL_INTERVIEW';
  await withOwner(async (sql) => {
    const [row] = await sql<{ vacancy: string }[]>`
      update app.application
      set stage = ${stage}, max_stage_reached = ${REACHED[stage]},
        stage_entered_at = '2026-11-16T09:00:00.000Z'
      where id = ${applicationId}
      returning vacancy_id as vacancy`;
    await sql`
      insert into app.interview (application_id, kind, status, meet_url, scheduled_at,
        interviewer_id, created_by, result, result_recorded_by, completed_at)
      select a.id, 'TL_INTERVIEW', ${passed ? 'COMPLETED' : 'SCHEDULED'}, ${MEET},
        ${passed ? '2026-11-16T09:00:00.000Z' : '2027-03-01T09:00:00.000Z'}::timestamptz,
        v.team_lead_id, v.team_lead_id, ${passed ? 'PASS' : null},
        ${passed ? sql`v.team_lead_id` : null},
        ${passed ? '2026-11-16T10:00:00.000Z' : null}::timestamptz
      from app.application a join app.vacancy v on v.id = a.vacancy_id
      where a.id = ${applicationId}`;
    await sql`
      insert into app.entity_event
        (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id,
          candidate_id, application_id, subject_type, subject_id, payload)
      select '2026-11-16T09:00:00.000Z'::timestamptz, v.team_lead_id, 'USER',
        'application.stage_changed', a.vertical_id, a.vacancy_id, a.candidate_id,
        a.id, 'application', a.id,
        ${sql.json({ v: 1, from: ENTERED_FROM[stage], to: stage })}
      from app.application a join app.vacancy v on v.id = a.vacancy_id
      where a.id = ${applicationId}`;
    await sql`
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      select ${row!.vacancy}, s.stage, count(a.id)::integer
      from (values ('SUBMITTED_TO_TL'), (${stage})) as s(stage)
      left join app.application a on a.vacancy_id = ${row!.vacancy}
        and a.stage = s.stage and a.deleted_at is null
      group by s.stage
      on conflict (vacancy_id, stage) do update set count = excluded.count`;
  });
}

export async function addPolygraphAttempt(applicationId: string) {
  const [row] = await withOwner(
    (sql) => sql<{ id: string }[]>`
      insert into app.polygraph (application_id, attempt_no, status, created_at, updated_at)
      values (${applicationId}, 1, 'UNASSIGNED',
        '2026-11-16T09:00:00.000Z', '2026-11-16T09:00:00.000Z')
      returning id`,
  );
  return row!.id;
}

const GIVEN_NAMES = [
  'Андрій',
  'Ірина',
  'Богдан',
  'Соломія',
  'Остап',
  'Леся',
  'Назар',
  'Мирослава',
  'Захар',
  'Влада',
  'Тарас',
  'Орися',
  'Кирило',
  'Злата',
];
const FAMILY_NAMES = [
  'Гнатюк',
  'Карпенко',
  'Мельничук',
  'Савчук',
  'Бондаренко',
  'Яковенко',
  'Гриценко',
  'Лисенко',
  'Паламарчук',
  'Хоменко',
  'Дорошенко',
  'Остапчук',
  'Сидоренко',
  'Волошин',
];
const issued = new Map<string, string>();

export const candidateName = (info: TestInfo, label: string) => {
  const key = `${info.project.name}:${label}`;
  const known = issued.get(key);
  if (known) return known;
  const hash = [...key].reduce(
    (sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0,
    7,
  );
  const taken = new Set(issued.values());
  let step = 0;
  let name: string;
  do {
    const seed = hash + step * 17;
    name = `${GIVEN_NAMES[seed % GIVEN_NAMES.length]} ${FAMILY_NAMES[(seed >>> 4) % FAMILY_NAMES.length]}`;
    step += 1;
  } while (taken.has(name));
  issued.set(key, name);
  return name;
};

export const status = (page: Page) =>
  page.locator('[data-pipeline-status] [role="status"]');
export const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
export const dialogOf = (page: Page) =>
  page.locator('[role="alertdialog"], [data-slot="dialog-content"]');
export const toast = (page: Page, text: string) =>
  page.locator('[data-slot="toast"]').filter({ hasText: text });

export const pipelineTrigger = (page: Page) =>
  page
    .locator('[data-pipeline-status] [data-card-more] button')
    .filter({ visible: true });

export async function pickMenuItem(page: Page, name: string) {
  await pipelineTrigger(page).click();
  await page
    .getByRole('menuitem', { name, exact: true })
    .or(page.getByRole('dialog').getByRole('button', { name, exact: true }))
    .click();
}

export async function openCard(page: Page, seeded: Seeded, name: string) {
  await openHydrated(page, `/candidates/${seeded.candidateId}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

export async function capture(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  seeded: Seeded | (() => Promise<Seeded>),
  prepare?: () => Promise<Locator | void>,
  options?: Parameters<typeof captureScreen>[4],
  series = '311',
) {
  await forEachTheme(page, async (theme) => {
    const target = typeof seeded === 'function' ? await seeded() : seeded;
    await openHydrated(page, `/candidates/${target.candidateId}`);
    await prepare?.();
    await expectNoWallClock(page);
    await expectCvSettled(page);
    await captureScreen(
      page,
      info,
      `${series}-${role}-candidate-${state}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      options,
    );
    if (prepare) await page.keyboard.press('Escape');
  });
}
