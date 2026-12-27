import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { blockChunksContaining } from '../support/lazy-chunks';
import { withOwner } from '../support/vacancy-request-db';
import { addTeamFixture, type TeamFixture } from '../support/vacancy-team-db';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  addPolygraphAttempt,
  advance,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  dialogOf,
  openCard,
  pickMenuItem,
  placeLate,
  type Late,
  VACANCY,
  pipelineTrigger,
  seedApplication,
  status,
  toast,
  type Seeded,
} from './support/pipeline';
import { viewportOf } from './screens';

const close = messages.candidates.close;
const stages = messages.candidates.stages;
const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const SOURCER = 'recruiter2.gambling@demo';

const moveBackTo = (stage: string) =>
  copy.menu.moveBackTo.replace('{stage}', stage);

let seeded: Seeded | null = null;
let fixture: TeamFixture | null = null;
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
  const id = fixture?.id;
  fixture = null;
  if (id)
    await withOwner(
      (sql) => sql`
        update app.vacancy
        set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
        where id = ${id}`,
    );
});

async function seedAt(
  info: TestInfo,
  label: string,
  stage: Late,
  vacancyId = VACANCY,
) {
  const name = candidateName(info, label);
  seeded = await seedApplication(RECRUITER, name, vacancyId);
  await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(seeded.applicationId, stage);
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
    if (viewportOf(info) === 'mobile') {
      await pipelineTrigger(page).click();
      for (const name of [close.reject, close.withdraw])
        await expect(
          page.getByRole('dialog').getByRole('button', { name, exact: true }),
        ).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await expect(button(page, close.reject)).toBeVisible();
      await expect(button(page, close.withdraw)).toBeVisible();
    }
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
    await expect(notice(page)).toContainText('Добрий день! Співбесіду');
    await notice(page).getByRole('button', { name: copy.message.copy }).click();
    await expect(notice(page).getByRole('status')).toHaveText(
      copy.message.copied,
    );
    await checkAccessibility(page, info);
    const handle = `@kandydat_${viewportOf(info)}`;
    await withOwner(
      (sql) => sql`
        update app.candidate
        set telegram = ${handle}, telegram_normalized = ${handle.slice(1)}
        where id = ${seeded!.candidateId}`,
    );
    const telegramShown = () =>
      expect(
        notice(page).getByRole('link', { name: copy.message.openTelegram }),
      ).toBeVisible();
    await capture(
      page,
      info,
      'head-recruiter',
      'cancellation-notice',
      seeded!,
      telegramShown,
      undefined,
      '314',
    );

    const clickCopy = (outcome: 'copied' | 'copyFailed') => async () => {
      await telegramShown();
      if (outcome === 'copyFailed')
        await page.evaluate(() =>
          Object.defineProperty(navigator.clipboard, 'writeText', {
            configurable: true,
            value: () => Promise.reject(new Error('denied')),
          }),
        );
      await notice(page)
        .getByRole('button', { name: copy.message.copy })
        .click();
      await expect(notice(page).getByRole('status')).toHaveText(
        copy.message[outcome],
      );
    };
    for (const [state, outcome] of [
      ['cancellation-copied', 'copied'],
      ['cancellation-copy-failed', 'copyFailed'],
    ] as const)
      await capture(
        page,
        info,
        'head-recruiter',
        state,
        seeded!,
        clickCopy(outcome),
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
    await addPolygraphAttempt(seeded!.applicationId);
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
    await expect(dialogOf(page)).toContainText(
      messages.applications.polygraph.cancelConsequence,
    );
  });

  test('explains why a closed vacancy blocks the move back', async ({
    page,
  }, info) => {
    fixture = await addTeamFixture({
      title: 'Медіабаєр — скасована',
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
      recruiters: [RECRUITER],
    });
    const name = await seedAt(
      info,
      'закрита вакансія',
      'TL_INTERVIEW',
      fixture.id,
    );
    await withOwner(
      (sql) => sql`
        update app.vacancy
        set status = 'CANCELLED', closed_at = '2026-11-13T09:00:00Z',
          cancelled_at = '2026-11-13T09:00:00Z'
        where id = ${fixture!.id}`,
    );
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    const back = button(page, moveBackTo(stages.SUBMITTED_TO_TL));
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await expect(
      page.getByText(copy.error.moveBackClosed).first(),
    ).toBeAttached();
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'head-recruiter',
      'move-back-closed-vacancy',
      seeded!,
      async () => {
        await expect(back).toBeVisible();
        if (viewportOf(info) === 'mobile') {
          await back.evaluate((element) =>
            element.scrollIntoView({ block: 'center' }),
          );
          await expect(back).toBeInViewport();
          await expect(
            page.getByText(copy.error.moveBackClosed).first(),
          ).toBeInViewport();
        }
        if (viewportOf(info) === 'desktop') {
          await back.hover();
          await expect(
            page
              .locator('[data-side]')
              .filter({ hasText: copy.error.moveBackClosed }),
          ).toBeVisible();
        }
      },
      { keepFocus: viewportOf(info) === 'desktop', deviceViewport: true },
      '314',
    );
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

test.describe('Head HR at the polygraph [PIPE-06]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('is warned about the lost access and lands on the candidates', async ({
    page,
  }, info) => {
    const name = await seedAt(info, 'назад від Head HR', 'POLYGRAPH');
    await addPolygraphAttempt(seeded!.applicationId);
    await freezeGalleryClock(page, { wallClock: true });
    await capture(
      page,
      info,
      'head-hr',
      'move-back-polygraph-dialog',
      seeded!,
      openMoveBack(page, stages.TL_INTERVIEW),
      { deviceViewport: true },
      '314',
    );
    await openCard(page, seeded!, name);
    await openMoveBack(page, stages.TL_INTERVIEW)();
    await expect(dialogOf(page)).toContainText(
      messages.applications.polygraph.cancelConsequence,
    );
    const dialog = dialogOf(page);
    await expect(dialog).toContainText(copy.moveBack.consequenceAccess);
    await checkAccessibility(page, info);
    await dialog.getByRole('textbox').fill('Потрібна повторна співбесіда');
    await dialog
      .getByRole('button', { name: moveBackTo(stages.TL_INTERVIEW) })
      .click();
    await expect(page).toHaveURL(/\/candidates$/);
  });
});

test.describe('sourcer of an application of another recruiter [PIPE-05]', () => {
  test.use({ storageState: sessionFile(SOURCER) });

  test('reads the card and never asks for the cancellation text', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'картка сорсера');
    seeded = await seedApplication(RECRUITER, name);
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await withOwner(
      (sql) => sql`
        update app.application
        set sourcer_id = (select id from app.app_user where email = ${SOURCER})
        where id = ${seeded!.applicationId}`,
    );
    const asked: string[] = [];
    page.on('request', (sent) => {
      if (sent.url().endsWith('/cancellation-text')) asked.push(sent.url());
    });
    await openCard(page, seeded, name);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(status(page)).toContainText(
      copy.status.pending.split(':')[0]!,
    );
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe('Head Recruiter at the offer [PIPE-06, D241]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('moves the application back to the polygraph', async ({
    page,
  }, info) => {
    const name = await seedAt(info, 'назад з офера', 'OFFER');
    await openCard(page, seeded!, name);
    await openMoveBack(page, stages.POLYGRAPH)();
    const dialog = dialogOf(page);
    await expect(dialog).toContainText(copy.moveBack.consequenceAttempt);
    await expect(dialog).not.toContainText(copy.moveBack.consequenceDecision);
    await expect(dialog).not.toContainText(copy.moveBack.consequenceAccess);
    await checkAccessibility(page, info);
    await dialog
      .getByRole('button', { name: messages.common.cancel, exact: true })
      .click();
    await expect(pipelineTrigger(page)).toBeFocused();
    await openMoveBack(page, stages.POLYGRAPH)();
    await dialog.getByRole('textbox').fill('Потрібна нова перевірка');
    await dialog
      .getByRole('button', { name: moveBackTo(stages.POLYGRAPH) })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(
      toast(
        page,
        messages.candidates.history.events.stageChanged
          .replace('{from}', stages.OFFER)
          .replace('{to}', stages.POLYGRAPH),
      ),
    ).toBeVisible();
    await expect(status(page).first()).toContainText(
      copy.status.interviewPassed,
    );
  });

  test('captures the card at the offer', async ({ page }, info) => {
    test.setTimeout(60_000);
    const name = await seedAt(info, 'картка на офері', 'OFFER');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    await expect(pipelineTrigger(page)).toBeVisible();
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'head-recruiter',
      'pipeline-offer',
      seeded!,
      undefined,
      undefined,
      '402',
    );
  });
});
