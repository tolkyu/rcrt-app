import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { captureScreen, viewportOf } from './screens';
import {
  E2E_ORIGIN,
  mfaPendingSessionFile,
  sessionFile,
} from '../support/e2e-session';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  bumpVersion,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  declineAsTeamLead,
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
const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const VASYL = 'vasyl.tl@demo';

let seeded: Seeded | null = null;
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

const pendingLine = copy.status.pendingNamed.replace('{name}', 'Василь Мороз');

test.describe('recruiter owner walks NEW to the Team Lead [PIPE-02..05, PIPE-08]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('starts the screening, submits, records the decision for the Team Lead', async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const name = candidateName(info, 'рекрутер');
    seeded = await seedApplication(RECRUITER, name);
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded, name);

    await expect(status(page)).toHaveText(copy.status.new);
    await expect(button(page, copy.actions.submit)).toHaveCount(0);
    await checkAccessibility(page, info);
    await capture(page, info, 'recruiter', 'pipeline-new', seeded);

    await button(page, copy.actions.start).click();
    const start = dialogOf(page);
    await expect(
      start.getByRole('heading', { name: copy.start.title }),
    ).toBeVisible();
    await expect(
      start.getByLabel(new RegExp(copy.start.scheduledAt)),
    ).toHaveValue('2026-11-16T11:00');
    await checkAccessibility(page, info);
    await capture(page, info, 'recruiter', 'start-dialog', seeded, async () => {
      await button(page, copy.actions.start).click();
      await expect(dialogOf(page)).toBeVisible();
    });
    await button(page, copy.actions.start).click();
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(toast(page, copy.start.done)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(status(page)).toContainText(copy.status.inWork);
    await expect(page.getByText(copy.status.noMeet)).toBeVisible();
    await expect(button(page, copy.actions.start)).toHaveCount(0);
    await capture(page, info, 'recruiter', 'pipeline-in-work', seeded);

    await button(page, copy.actions.submit).click();
    const submit = dialogOf(page);
    const confirm = submit.getByRole('button', { name: copy.submit.confirm });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await expect(submit.getByText(copy.submit.meetRequired)).toBeVisible();
    await submit.getByLabel(new RegExp(copy.submit.meetUrl)).fill(MEET);
    await expect(submit.getByText(copy.submit.needNotes)).toBeVisible();
    await submit
      .getByLabel(new RegExp(copy.submit.notes))
      .fill('Сильний профіль, готовий до співбесіди');
    await submit.getByLabel(new RegExp(copy.submit.summary)).fill('Рекомендую');
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'recruiter',
      'submit-dialog',
      seeded,
      async () => {
        await button(page, copy.actions.submit).click();
        const again = dialogOf(page);
        await again.getByLabel(new RegExp(copy.submit.meetUrl)).fill(MEET);
        await again
          .getByLabel(new RegExp(copy.submit.notes))
          .fill('Сильний профіль, готовий до співбесіди');
        await again
          .getByLabel(new RegExp(copy.submit.summary))
          .fill('Рекомендую');
      },
    );
    await button(page, copy.actions.submit).click();
    const reopened = dialogOf(page);
    await reopened.getByLabel(new RegExp(copy.submit.meetUrl)).fill(MEET);
    await reopened
      .getByLabel(new RegExp(copy.submit.notes))
      .fill('Сильний профіль, готовий до співбесіди');
    await reopened
      .getByLabel(new RegExp(copy.submit.summary))
      .fill('Рекомендую');
    await reopened.getByRole('button', { name: copy.submit.confirm }).click();
    await expect(toast(page, copy.submit.done)).toBeVisible();
    await expect(status(page)).toHaveText(pendingLine);
    await expect(button(page, copy.actions.accept)).toHaveCount(0);
    await expect(button(page, copy.actions.decline)).toHaveCount(0);
    await expect(page.locator('[data-card-screening]')).toContainText(
      'Рекомендую',
    );
    await capture(page, info, 'recruiter', 'pipeline-pending', seeded);

    await pickMenuItem(page, copy.menu.onBehalfAccept);
    const behalf = dialogOf(page);
    await expect(behalf.getByTestId('on-behalf-banner')).toHaveText(
      copy.onBehalf.bannerNamed.replace('{name}', 'Василь Мороз'),
    );
    await dialogOf(page)
      .getByRole('button', { name: messages.common.cancel })
      .click();
    await expect(pipelineTrigger(page)).toBeFocused();
    await pickMenuItem(page, copy.menu.onBehalfAccept);
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'recruiter',
      'on-behalf-dialog',
      seeded,
      async () => {
        await pickMenuItem(page, copy.menu.onBehalfAccept);
        await expect(dialogOf(page)).toBeVisible();
      },
    );
    await pickMenuItem(page, copy.menu.onBehalfAccept);
    await dialogOf(page)
      .getByRole('button', { name: copy.onBehalf.accept.confirm })
      .click();
    await expect(toast(page, copy.onBehalf.accept.done)).toBeVisible();
    await expect(status(page)).toContainText(copy.status.acceptedOnBehalf);
    await expect(button(page, copy.actions.schedule)).toBeVisible();
    await expect(pipelineTrigger(page)).toHaveCount(
      viewportOf(info) === 'mobile' ? 1 : 0,
    );
    await capture(page, info, 'recruiter', 'pipeline-decided', seeded);
  });

  test('explains a lost race when the application changed under the dialog', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'гонка');
    seeded = await seedApplication(RECRUITER, name);
    await openCard(page, seeded, name);
    await button(page, copy.actions.start).click();
    const dialog = dialogOf(page);
    await expect(
      dialog.getByRole('button', { name: copy.start.confirm }),
    ).toBeVisible();
    await bumpVersion(RECRUITER, seeded.applicationId);
    await dialog.getByRole('button', { name: copy.start.confirm }).click();
    await expect(dialog.getByRole('alert')).toContainText(copy.error.stale);
    await expect(
      dialog.getByRole('button', { name: copy.start.confirm }),
    ).toHaveCount(0);
    await checkAccessibility(page, info);
    await dialog.getByRole('button', { name: messages.common.close }).click();
    await expect(dialog).toBeHidden();
  });

  test('keeps the card actions blocked until the card is read again', async ({
    page,
  }, info) => {
    await resetRateLimits();
    const name = candidateName(info, 'читання');
    seeded = await seedApplication(RECRUITER, name);
    await openCard(page, seeded, name);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === `/api/v1/candidates/${seeded!.candidateId}`,
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    await button(page, copy.actions.start).click();
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(dialogOf(page)).toBeHidden();
    const blocked = page.locator(
      '[aria-busy="true"]:has([data-pipeline-status])',
    );
    await expect(blocked).toBeVisible();
    const stale = button(page, copy.actions.start).filter({ visible: true });
    await expect(stale).toHaveCSS('opacity', '0.5');
    await stale.click();
    await stale.press('Enter');
    await stale.press('Space');
    await expect(dialogOf(page)).toHaveCount(0);
    release();
    await expect(blocked).toHaveCount(0);
    await button(page, copy.actions.submit).filter({ visible: true }).click();
    await expect(
      dialogOf(page).getByRole('heading', { name: copy.submit.title }),
    ).toBeVisible();
  });

  test('closes at the Team Lead stage with the decision warning', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'відмова');
    seeded = await seedApplication(RECRUITER, name);
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await openCard(page, seeded, name);
    await expect(status(page)).toHaveText(pendingLine);
    await button(page, close.reject).click();
    await expect(dialogOf(page)).toContainText(close.consequenceDecision);
  });
});

test.describe('head recruiter moves a submitted application back [PIPE-06]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('needs a reason and returns the application to work', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'назад');
    seeded = await seedApplication(HEAD, name);
    await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded, name);
    await pickMenuItem(page, copy.menu.moveBack);
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: copy.moveBack.confirm });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'head-recruiter',
      'move-back-dialog',
      seeded,
      async () => {
        await pickMenuItem(page, copy.menu.moveBack);
        await expect(dialogOf(page)).toBeVisible();
      },
    );
    await pickMenuItem(page, copy.menu.moveBack);
    await dialog.getByRole('textbox').fill('Передано помилково');
    await confirm.click();
    await expect(toast(page, copy.moveBack.done)).toBeVisible();
    await expect(status(page)).toContainText(copy.status.inWork);
    await expect(button(page, copy.actions.submit)).toBeVisible();
  });
});

test.describe('Team Lead of the vacancy decides [PIPE-07, PIPE-08]', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('accepts and then sees the status only', async ({ page }, info) => {
    const name = candidateName(info, 'прийняти');
    seeded = await seedApplication(HEAD, name);
    await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded, name);
    await expect(status(page)).toHaveText(copy.status.pendingOwn);
    await expect(button(page, copy.actions.accept)).toBeVisible();
    await expect(button(page, copy.actions.decline)).toBeVisible();
    await expect(pipelineTrigger(page)).toHaveCount(0);
    await expect(page.locator('[data-card-screening] summary')).toBeVisible();
    await checkAccessibility(page, info);
    await capture(page, info, 'team-lead', 'pipeline-pending', seeded);
    await button(page, copy.actions.accept).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByTestId('on-behalf-banner')).toHaveCount(0);
    await checkAccessibility(page, info);
    await dialog.getByRole('button', { name: copy.accept.confirm }).click();
    await expect(toast(page, copy.accept.done)).toBeVisible();
    await expect(status(page)).toContainText(copy.status.accepted);
    await expect(button(page, copy.actions.accept)).toHaveCount(0);
    await expect(button(page, copy.actions.decline)).toHaveCount(0);
    await capture(page, info, 'team-lead', 'pipeline-decided', seeded);
  });

  test('declines with the default reason and requires a comment for «Інше»', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'відхилити');
    seeded = await seedApplication(HEAD, name);
    await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded, name);
    await button(page, copy.actions.decline).click();
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: copy.decline.confirm });
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await capture(
      page,
      info,
      'team-lead',
      'decline-dialog',
      seeded,
      async () => {
        await button(page, copy.actions.decline).click();
        await expect(dialogOf(page)).toBeVisible();
      },
    );
    await button(page, copy.actions.decline).click();
    await confirm.click();
    await expect(toast(page, copy.decline.done)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(button(page, copy.actions.accept)).toHaveCount(0);
  });
});

test.describe('who sees nothing to act on [PIPE-02..08]', () => {
  test.describe('Team Lead of another vacancy', () => {
    test.use({ storageState: sessionFile('taras.tl@demo') });

    test('gets no card for a Vasyl application', async ({ page }, info) => {
      const name = candidateName(info, 'чужий тімлід');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      const response = await page.goto(`/candidates/${seeded.candidateId}`);
      expect(response?.status()).toBe(404);
    });
  });

  test.describe('HR', () => {
    test.use({ storageState: sessionFile('hr@demo') });

    test('has no pipeline panel for a candidate before the polygraph', async ({
      page,
    }, info) => {
      const name = candidateName(info, 'HR');
      seeded = await seedApplication(HEAD, name);
      const response = await page.goto(`/candidates/${seeded.candidateId}`);
      expect(response?.status()).toBe(404);
    });
  });

  test.describe('Admin session below aal2', () => {
    test.use({ storageState: mfaPendingSessionFile });

    test('is sent to verify the sign-in instead of seeing a dead card', async ({
      page,
    }, info) => {
      const name = candidateName(info, 'MFA');
      seeded = await seedApplication(HEAD, name);
      await page.goto(`/candidates/${seeded.candidateId}`);
      await expect(page).toHaveURL(/\/mfa\/verify/);
    });
  });
});

test.describe('undo a rejection [PIPE-05]', () => {
  test.describe('Team Lead, 5 seconds', () => {
    test.use({ storageState: sessionFile(VASYL) });

    for (const theme of ['light', 'dark'] as const)
      test(`offers the undo toast and restores the application (${theme})`, async ({
        page,
      }, info) => {
        test.setTimeout(120_000);
        const name = candidateName(info, `відміна ${theme}`);
        seeded = await seedApplication(HEAD, name);
        await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
        await page
          .context()
          .addCookies([{ name: 'theme', value: theme, url: E2E_ORIGIN }]);
        await openCard(page, seeded, name);
        await button(page, copy.actions.decline).click();
        await dialogOf(page)
          .getByRole('button', { name: copy.decline.confirm })
          .click();
        const offered = toast(page, copy.decline.done);
        await expect(offered).toBeVisible();
        await expect(offered).toContainText(copy.undo.toastDescription);
        await expect(status(page)).toHaveText(copy.status.rejectedWindow);
        await captureScreen(
          page,
          info,
          `311-team-lead-candidate-undo-toast-${viewportOf(info)}-${theme}.png`,
          'phase-3',
          { deviceViewport: true },
        );
        await offered
          .getByRole('button', { name: copy.undo.toastAction })
          .click();
        await expect(toast(page, copy.undo.done)).toBeVisible();
        await expect(status(page)).toHaveText(copy.status.pendingOwn);
        await expect(button(page, copy.actions.accept)).toBeVisible();
        await captureScreen(
          page,
          info,
          `311-team-lead-candidate-undo-done-${viewportOf(info)}-${theme}.png`,
          'phase-3',
          { deviceViewport: true },
        );
      });

    test('restores the application with the button on the card', async ({
      page,
    }, info) => {
      const name = candidateName(info, 'кнопка');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      await openCard(page, seeded, name);
      await button(page, copy.actions.decline).click();
      await expect(dialogOf(page)).toContainText(copy.decline.consequenceUndo);
      await dialogOf(page)
        .getByRole('button', { name: copy.decline.confirm })
        .click();
      await page.locator('[data-card-action="undo"]').click();
      await expect(toast(page, copy.undo.done)).toBeVisible();
      await expect(status(page)).toHaveText(copy.status.pendingOwn);
    });

    test('keeps the undo toast working after a move to another screen', async ({
      page,
    }, info) => {
      const name = candidateName(info, 'перехід');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      await openCard(page, seeded, name);
      await button(page, copy.actions.decline).click();
      await dialogOf(page)
        .getByRole('button', { name: copy.decline.confirm })
        .click();
      const offered = toast(page, copy.decline.done);
      await expect(offered).toBeVisible();
      await page
        .getByRole('link', { name: messages.nav.home, exact: true })
        .filter({ visible: true })
        .click();
      await expect(page).toHaveURL(/\/home$/);
      await offered
        .getByRole('button', { name: copy.undo.toastAction })
        .click();
      await expect(toast(page, copy.undo.done)).toBeVisible();
      await openCard(page, seeded, name);
      await expect(status(page)).toHaveText(copy.status.pendingOwn);
    });

    test('explains an expired window', async ({ page }, info) => {
      const name = candidateName(info, 'вікно минуло');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      await page.route('**/undo-close', (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'UNDO_WINDOW_EXPIRED' }),
        }),
      );
      await openCard(page, seeded, name);
      await button(page, copy.actions.decline).click();
      await dialogOf(page)
        .getByRole('button', { name: copy.decline.confirm })
        .click();
      await toast(page, copy.decline.done)
        .getByRole('button', { name: copy.undo.toastAction })
        .click();
      await expect(
        toast(page, messages.applications.pipeline.undoErrors.expired),
      ).toBeVisible();
      await captureScreen(
        page,
        info,
        `311-team-lead-candidate-undo-expired-${viewportOf(info)}-light.png`,
        'phase-3',
        { deviceViewport: true },
      );
    });
  });

  test.describe('Head recruiter, 7 days', () => {
    test.use({ storageState: sessionFile(HEAD) });

    test('undoes a Team Lead decline after the quick window', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const name = candidateName(info, 'сім днів');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      await declineAsTeamLead(seeded.applicationId);
      await page.waitForTimeout(8_000);
      await freezeGalleryClock(page, { wallClock: true });
      await openCard(page, seeded, name);
      await expect(status(page)).toContainText(
        copy.status.rejectedUntil.split('{date}')[0]!,
      );
      await button(page, copy.undo.action).click();
      const dialog = dialogOf(page);
      await expect(
        dialog.getByRole('heading', { name: copy.undo.title }),
      ).toBeVisible();
      await checkAccessibility(page, info);
      await capture(
        page,
        info,
        'head-recruiter',
        'undo-dialog',
        seeded,
        async () => {
          await button(page, copy.undo.action).click();
          await expect(dialogOf(page)).toBeVisible();
        },
      );
      await button(page, copy.undo.action).click();
      await dialog.getByRole('textbox').fill('Відхилено помилково');
      await dialog.getByRole('button', { name: copy.undo.confirm }).click();
      await expect(toast(page, copy.undo.done)).toBeVisible();
      await expect(status(page)).toHaveText(pendingLine);
    });

    test('shows the vacancy refusals inside the dialog', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const name = candidateName(info, 'без тімліда');
      seeded = await seedApplication(HEAD, name);
      await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
      await declineAsTeamLead(seeded.applicationId);
      await page.waitForTimeout(8_000);
      await freezeGalleryClock(page, { wallClock: true });
      await page.route('**/undo-close', (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'VACANCY_HAS_NO_TEAM_LEAD' }),
        }),
      );
      await openCard(page, seeded, name);
      await button(page, copy.undo.action).click();
      await dialogOf(page)
        .getByRole('button', { name: copy.undo.confirm })
        .click();
      await expect(dialogOf(page).getByRole('alert')).toHaveText(
        messages.applications.pipeline.undoErrors.noTeamLead,
      );
      await checkAccessibility(page, info);
      await capture(
        page,
        info,
        'head-recruiter',
        'undo-no-team-lead',
        seeded,
        async () => {
          await page.route('**/undo-close', (route) =>
            route.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({ code: 'VACANCY_HAS_NO_TEAM_LEAD' }),
            }),
          );
          await button(page, copy.undo.action).click();
          await dialogOf(page)
            .getByRole('button', { name: copy.undo.confirm })
            .click();
          await expect(dialogOf(page).getByRole('alert')).toBeVisible();
        },
      );
    });
  });
});
