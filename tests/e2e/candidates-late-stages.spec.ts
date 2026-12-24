import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { blockChunksContaining } from '../support/lazy-chunks';
import { withOwner } from '../support/vacancy-request-db';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  dialogOf,
  MEET,
  openCard,
  pickMenuItem,
  pipelineTrigger,
  seedApplication,
  status,
  toast,
  type Seeded,
} from './support/pipeline';

const close = messages.candidates.close;
const stages = messages.candidates.stages;
const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';

const moveBackTo = (stage: string) =>
  copy.menu.moveBackTo.replace('{stage}', stage);

let seeded: Seeded | null = null;
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function place(applicationId: string, stage: Late) {
  const passed = stage === 'POLYGRAPH';
  await withOwner(async (sql) => {
    const [row] = await sql<{ vacancy: string }[]>`
      update app.application
      set stage = ${stage}, max_stage_reached = ${passed ? 5 : 4},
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
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      select ${row!.vacancy}, s.stage, count(a.id)::integer
      from (values ('SUBMITTED_TO_TL'), (${stage})) as s(stage)
      left join app.application a on a.vacancy_id = ${row!.vacancy}
        and a.stage = s.stage and a.deleted_at is null
      group by s.stage
      on conflict (vacancy_id, stage) do update set count = excluded.count`;
  });
}

type Late = 'TL_INTERVIEW' | 'POLYGRAPH';

async function seedAt(info: TestInfo, label: string, stage: Late) {
  const name = candidateName(info, label);
  seeded = await seedApplication(RECRUITER, name);
  await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await place(seeded.applicationId, stage);
  return name;
}

const notice = (page: Page) =>
  page.getByRole('region', { name: copy.cancellation.title });

const openMoveBack = (page: Page, stage: string) => async () => {
  await pickMenuItem(page, moveBackTo(stage));
  await expect(dialogOf(page)).toBeVisible();
};

test.describe('Head Recruiter at the Team Lead interview [PIPE-05, PIPE-06]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('moves the application back and copies the cancellation text', async ({
    page,
    context,
  }, info) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const name = await seedAt(info, 'назад зі співбесіди', 'TL_INTERVIEW');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    await expect(button(page, close.reject)).toBeVisible();
    await expect(button(page, close.withdraw)).toBeVisible();
    await expect(pipelineTrigger(page)).toBeVisible();
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'head-recruiter',
      'pipeline-interview',
      seeded!,
      undefined,
      undefined,
      '314',
    );
    await capture(
      page,
      info,
      'head-recruiter',
      'move-back-interview-dialog',
      seeded!,
      openMoveBack(page, stages.SUBMITTED_TO_TL),
      { deviceViewport: true },
      '314',
    );

    await openCard(page, seeded!, name);
    await openMoveBack(page, stages.SUBMITTED_TO_TL)();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText(copy.moveBack.consequenceInterview);
    await checkAccessibility(page, info);
    await dialog.getByRole('textbox').fill('Тімлід просить перенести рішення');
    await dialog
      .getByRole('button', { name: moveBackTo(stages.SUBMITTED_TO_TL) })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(
      toast(
        page,
        messages.candidates.history.events.stageChanged
          .replace('{from}', stages.TL_INTERVIEW)
          .replace('{to}', stages.SUBMITTED_TO_TL),
      ),
    ).toBeVisible();
    await expect(status(page).first()).toContainText(copy.status.pending);
    await expect(notice(page)).toContainText(name.split(' ')[0]!);
    await notice(page)
      .getByRole('button', { name: copy.cancellation.copy })
      .click();
    await expect(notice(page).getByRole('status')).toHaveText(
      copy.cancellation.copied,
    );
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'head-recruiter',
      'cancellation-notice',
      seeded!,
      undefined,
      undefined,
      '314',
    );

    const blocked = await blockChunksContaining(
      page,
      'applications.pipeline.cancellation',
    );
    await openCard(page, seeded!, name);
    await expect(
      page.getByRole('alert').filter({ hasText: copy.error.loadFailed }),
    ).toBeVisible({ timeout: 20_000 });
    expect(blocked.length).toBeGreaterThan(0);
  });

  test('warns that the result is cleared at the polygraph', async ({
    page,
  }, info) => {
    const name = await seedAt(info, 'назад з поліграфа', 'POLYGRAPH');
    await freezeGalleryClock(page, { wallClock: true });
    await capture(
      page,
      info,
      'head-recruiter',
      'move-back-polygraph-dialog',
      seeded!,
      openMoveBack(page, stages.TL_INTERVIEW),
      { deviceViewport: true },
      '314',
    );
    await openCard(page, seeded!, name);
    await openMoveBack(page, stages.TL_INTERVIEW)();
    await expect(dialogOf(page)).toContainText(copy.moveBack.consequenceResult);
  });
});

test.describe('HR at the polygraph [PIPE-05]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('sees the passed interview and rejects the candidate', async ({
    page,
  }, info) => {
    const name = await seedAt(info, 'відмова HR', 'POLYGRAPH');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    await expect(status(page)).toContainText(copy.status.interviewPassed);
    await expect(button(page, close.withdraw)).toHaveCount(0);
    await expect(pipelineTrigger(page)).toHaveCount(0);
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'hr',
      'pipeline-polygraph',
      seeded!,
      undefined,
      undefined,
      '314',
    );
    const openReject = async () => {
      await button(page, close.reject).click();
      await dialogOf(page).getByRole('combobox').click();
      await page.getByRole('option').first().click();
    };
    await capture(
      page,
      info,
      'hr',
      'reject-polygraph-dialog',
      seeded!,
      openReject,
      { deviceViewport: true },
      '314',
    );

    await openCard(page, seeded!, name);
    await openReject();
    await checkAccessibility(page, info);
    await dialogOf(page)
      .getByRole('button', { name: close.rejectConfirm })
      .click();
    await expect(toast(page, close.rejected)).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
  });
});
