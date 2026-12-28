import { expect, type Page } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../../lib/fixed-clock';
import { kyivDate } from '../../../lib/kyiv-date';
import { offerViewSchema } from '../../../lib/schemas/offer-read';
import {
  probationViewSchema,
  type ProbationView,
} from '../../../lib/schemas/probation';
import type { PermissionCode } from '../../../server/authz/permissions';
import { probationProgress } from '../../../server/domain/probation/period';
import {
  probationActions,
  type ProbationCase,
} from '../../../server/domain/probation/plan';
import { withOwner } from '../../support/vacancy-request-db';
import { sendOffer, stepOffer } from './offer';
import {
  addPolygraphAttempt,
  as,
  cleanup,
  placeLate,
  VACANCY,
  write,
  type Seeded,
} from './pipeline';

export const probationPanel = (page: Page) =>
  page.locator('[data-probation-panel]');

export async function placeOnProbation(
  applicationId: string,
  start: { daysAgo: number } | { date: string },
  days = 90,
) {
  const date = 'date' in start ? start.date : null;
  const daysAgo = 'daysAgo' in start ? start.daysAgo : 0;
  await placeLate(applicationId, 'OFFER');
  await withOwner(async (sql) => {
    const [row] = await sql<{ vacancy: string }[]>`
      update app.application
      set stage = 'PROBATION', max_stage_reached = 7
      where id = ${applicationId}
      returning vacancy_id as vacancy`;
    await sql`
      insert into app.probation (application_id, start_date, probation_days,
        planned_end_date, created_by)
      select a.id, d.start, ${days}::integer, d.start + ${days}::integer - 1,
        a.owner_id
      from app.application a, (select coalesce(${date}::date,
        (now() at time zone 'Europe/Kyiv')::date - ${daysAgo}::integer) as start) d
      where a.id = ${applicationId}`;
    await sql`
      update app.application a
      set created_at = p.start_date - 30
      from app.probation p
      where a.id = ${applicationId} and p.application_id = a.id`;
    await sql`
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      select ${row!.vacancy}, s.stage, count(a.id)::integer
      from (values ('OFFER'), ('PROBATION')) as s(stage)
      left join app.application a on a.vacancy_id = ${row!.vacancy}
        and a.stage = s.stage and a.deleted_at is null
      group by s.stage
      on conflict (vacancy_id, stage) do update set count = excluded.count`;
  });
}

export async function readProbation(applicationId: string) {
  const api = await as('admin@demo');
  const response = await api.get(
    `/api/v1/applications/${applicationId}/probation`,
  );
  expect(response.status(), await response.text()).toBe(200);
  const view = probationViewSchema.parse(await response.json());
  await api.dispose();
  return view;
}

export async function closeAsAdmin(
  applicationId: string,
  action: 'pass' | 'fail',
) {
  const view = await readProbation(applicationId);
  const api = await as('admin@demo');
  const response = await write(
    api,
    `/applications/${applicationId}/probation/${action}`,
    {
      expectedVersion: view.applicationVersion,
      ...(action === 'fail'
        ? {
            reasonCode: 'PROBATION_DISCIPLINE',
            comment: 'Кілька запізнень без попередження.',
          }
        : { comment: 'Усі завдання випробування виконані.' }),
    },
  );
  expect(response.status(), await response.text()).toBe(200);
  await api.dispose();
}

export async function cleanupProbation(seeded: Seeded | null) {
  if (!seeded) return;
  const api = await as('admin@demo');
  const response = await api.get(
    `/api/v1/applications/${seeded.applicationId}/probation`,
  );
  const active =
    response.status() === 200 &&
    probationViewSchema.parse(await response.json()).probation?.status ===
      'ACTIVE';
  await api.dispose();
  if (active) await closeAsAdmin(seeded.applicationId, 'fail');
  await cleanup(seeded);
}

export async function reopenFilledVacancy(vacancyId = VACANCY) {
  await withOwner(
    (sql) => sql`
      update app.vacancy
      set status = 'OPEN', closed_at = null, version = version + 1
      where id = ${vacancyId} and status = 'FILLED'`,
  );
}

export async function retireTemplate(templateId: string | null) {
  if (!templateId) return;
  await withOwner(
    (sql) =>
      sql`update app.offer_template set is_active = false where id = ${templateId}`,
  );
}

export async function acceptOffer(applicationId: string) {
  await addPolygraphAttempt(applicationId);
  await stepOffer(applicationId, 'letter');
  await sendOffer(applicationId);
  const api = await as('head.hr@demo');
  const response = await api.get(`/api/v1/applications/${applicationId}/offer`);
  expect(response.status(), await response.text()).toBe(200);
  const offer = offerViewSchema.parse(await response.json());
  const accepted = await write(
    api,
    `/applications/${applicationId}/offer/accept`,
    {
      expectedVersion: offer.applicationVersion,
      offerId: offer.versions[0]!.id,
      confirmedStartDate: kyivDate(new Date()),
    },
  );
  expect(accepted.status(), await accepted.text()).toBe(200);
  await api.dispose();
}

export type Viewer = 'head-hr' | 'team-lead' | 'admin' | 'recruiter';

const GRANTS: Record<Viewer, readonly PermissionCode[]> = {
  'head-hr': [
    'application.move.probation',
    'application.reject.hr',
    'probation.pass',
    'probation.pass.override',
    'probation.fail',
  ],
  'team-lead': ['probation.pass', 'probation.fail'],
  admin: [
    'application.move.probation',
    'application.reject.hr',
    'probation.pass',
    'probation.pass.override',
    'probation.fail',
    'probation.fail.after_end',
    'probation.correct',
    'probation.undo',
  ],
  recruiter: [],
};

export type Shown =
  | {
      status: 'ACTIVE';
      startDate: string;
      days: number;
      plannedEndDate: string;
    }
  | {
      status: 'PASSED' | 'FAILED';
      startDate: string;
      days: number;
      plannedEndDate: string;
      actualEndDate: string;
    }
  | { status: 'AWAITING_FIRST_DAY' };

const FAIL_REASON = {
  code: 'PROBATION_DISCIPLINE',
  label: 'Порушення дисципліни',
};

export function probationViewFor(viewer: Viewer, shown: Shown): ProbationView {
  const clock = { now: () => new Date(FIXED_CLOCK_ISO) };
  const awaiting = shown.status === 'AWAITING_FIRST_DAY';
  const facts: ProbationCase = {
    stage: awaiting
      ? 'OFFER'
      : shown.status === 'ACTIVE'
        ? 'PROBATION'
        : shown.status === 'PASSED'
          ? 'PROBATION_PASSED'
          : 'PROBATION_FAILED',
    vacancyStatus: 'OPEN',
    vacancyDeleted: false,
    acceptedOffer: awaiting
      ? {
          id: '00000000-0000-4000-8000-000000000001',
          versionNo: 1,
          days: 90,
          answeredOn: '2026-11-10',
          confirmedStartDate: '2026-11-16',
        }
      : null,
    activeInGroup: false,
    vacancyTeamLeadId: '00000000-0000-4000-8000-000000000002',
    applicationCreatedAt: new Date('2026-09-20T09:00:00.000Z'),
  };
  const current = awaiting
    ? null
    : {
        status: shown.status,
        startDate: shown.startDate,
        days: shown.days,
        plannedEndDate: shown.plannedEndDate,
        actualEndDate: shown.status === 'ACTIVE' ? null : shown.actualEndDate,
        closedAt:
          shown.status === 'ACTIVE'
            ? null
            : new Date('2026-11-16T07:00:00.000Z'),
      };
  return probationViewSchema.parse({
    applicationVersion: 1,
    plannedFirstDay: awaiting ? '2026-11-16' : null,
    acceptedOn: awaiting ? '2026-11-10' : null,
    createdOn: '2026-09-20',
    plannedDays: awaiting ? 90 : null,
    probation: current && {
      status: current.status,
      startDate: current.startDate,
      days: current.days,
      plannedEndDate: current.plannedEndDate,
      actualEndDate: current.actualEndDate,
      progress:
        current.status === 'ACTIVE' ? probationProgress(current, clock) : null,
    },
    reason: current?.status === 'FAILED' ? FAIL_REASON : null,
    comment:
      current?.status === 'FAILED'
        ? 'Кілька запізнень без попередження.'
        : null,
    actions: probationActions(current, facts, new Set(GRANTS[viewer]), clock),
    placesTaken: false,
  });
}

export async function mockProbation(
  page: Page,
  applicationId: string,
  view: ProbationView,
) {
  await page.route(
    `**/api/v1/applications/${applicationId}/probation`,
    (route) => route.fulfill({ json: view }),
  );
}
