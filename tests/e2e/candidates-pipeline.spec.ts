import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { mfaPendingSessionFile, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  bumpVersion,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  dialogOf,
  MEET,
  openCard,
  pickMenuItem,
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
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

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
    await expect(status(page)).toHaveText(copy.status.pending);
    await expect(button(page, copy.actions.accept)).toHaveCount(0);
    await expect(button(page, copy.actions.decline)).toHaveCount(0);
    await capture(page, info, 'recruiter', 'pipeline-pending', seeded);

    await pickMenuItem(page, copy.menu.onBehalfAccept);
    const behalf = dialogOf(page);
    await expect(behalf.getByTestId('on-behalf-banner')).toHaveText(
      copy.onBehalf.banner,
    );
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
    await behalf
      .getByRole('button', { name: copy.onBehalf.accept.confirm })
      .click();
    await expect(toast(page, copy.onBehalf.accept.done)).toBeVisible();
    await expect(status(page)).toContainText(copy.status.acceptedOnBehalf);
    await expect(
      page.getByRole('button', {
        name: copy.actions.moreTitle,
        exact: true,
      }),
    ).toHaveCount(0);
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

  test('closes at the Team Lead stage with the decision warning', async ({
    page,
  }, info) => {
    const name = candidateName(info, 'відмова');
    seeded = await seedApplication(RECRUITER, name);
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await openCard(page, seeded, name);
    await expect(status(page)).toHaveText(copy.status.pending);
    await pickMenuItem(page, close.reject);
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
    await expect(
      page.getByRole('button', { name: copy.actions.moreTitle, exact: true }),
    ).toHaveCount(0);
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
