import { expect, test, type Page } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { demoId } from '../../server/db/seed';
import { sessionFile } from '../support/e2e-session';
import { waitForHydration, openHydrated } from '../support/hydration';
import { checkAccessibility } from '../support/accessibility';
import { seedDraft } from '../support/vacancy-draft-db';
import { withOwner } from '../support/vacancy-request-db';
import { captureScreen, installFixedClock, viewportOf } from './screens';
import {
  editor,
  editorRuntimePath,
  fieldSection,
  replaceText,
  tc,
  textDoc,
  tr,
} from './support/vacancy-content';
import { choosePosition, field, startDraft, t } from './support/vacancy-create';
import { editPath, saveEdit, publishEdit } from './support/vacancy-edit';

const AUTHOR = 'recruiter2.gambling@demo';
test.use({ storageState: sessionFile(AUTHOR) });

async function ready(page: Page) {
  for (const name of ['description', 'requirements'] as const)
    await expect(editor(page, name)).toHaveAttribute('contenteditable', 'true');
}

async function removeFixture(id: string, title: string) {
  await withOwner(
    (sql) => sql`
    update app.vacancy set deleted_at = now(), deleted_by = created_by, delete_reason = 'D117 screen cleanup'
    where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`,
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`create and real rich-text fields, ${theme} [D117,SHOT-01]`, async ({
    page,
    isMobile,
  }, info) => {
    test.skip(
      isMobile && theme === 'dark',
      'D125: dark is one desktop capture per screen',
    );
    await page
      .context()
      .addCookies([
        { name: 'theme', value: theme, url: info.project.use.baseURL },
      ]);
    await installFixedClock(page);
    await startDraft(page, '');
    await choosePosition(page);
    await field(page, t.titleField.label).fill(
      'Медіабаєр — міжнародні кампанії',
    );
    await ready(page);
    await replaceText(
      editor(page, 'description'),
      'Запускайте рекламні кампанії та розвивайте команду разом з нами.',
    );
    await replaceText(
      editor(page, 'requirements'),
      'Досвід роботи з Facebook Ads від двох років. Уважність до деталей.',
    );
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `90-recruiter-d117-create-content-ready-${viewportOf(info)}-${theme}.png`,
      'phase-2',
    );
  });

  test(`reopened own draft with canonical documents, ${theme} [D117,SHOT-01]`, async ({
    page,
    isMobile,
  }, info) => {
    test.skip(
      isMobile && theme === 'dark',
      'D125: dark is one desktop capture per screen',
    );
    const title = 'E2E-D117-SCREEN-0001';
    const id = await seedDraft({ author: AUTHOR, title, location: 'Київ' });
    try {
      await withOwner(
        (sql) => sql`
        update app.vacancy set description_doc = ${sql.json(textDoc('Розвивайте рекламний напрям і плануйте міжнародні кампанії.'))},
          requirements_doc = ${sql.json(textDoc('Досвід роботи з Facebook Ads. Самостійність і командна взаємодія.'))},
          created_at = ${FIXED_CLOCK_ISO}, updated_at = ${FIXED_CLOCK_ISO}
        where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)}`,
      );
      await page
        .context()
        .addCookies([
          { name: 'theme', value: theme, url: info.project.use.baseURL },
        ]);
      await installFixedClock(page);
      await openHydrated(page, editPath(id));
      await ready(page);
      await expect(editor(page, 'requirements')).toContainText('Самостійність');
      await expect(saveEdit(page)).toBeEnabled();
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        `91-recruiter-d117-draft-content-ready-${viewportOf(info)}-${theme}.png`,
        'phase-2',
      );
      if (isMobile) {
        const description = fieldSection(page, 'description');
        await description
          .getByRole('button', { name: tc.clear, exact: true })
          .click();
        await expect(editor(page, 'description')).toBeHidden();
        await expect(
          description.getByText(tc.cleared, { exact: true }),
        ).toBeVisible();
        await expect(editor(page, 'requirements')).toContainText(
          'Самостійність',
        );
        await checkAccessibility(page, info);
        await captureScreen(
          page,
          info,
          '95-recruiter-d117-draft-content-clear-mobile-light.png',
          'phase-2',
        );
        await description
          .getByRole('button', { name: tc.undoClear, exact: true })
          .click();
        await expect(editor(page, 'description')).toHaveText(
          'Розвивайте рекламний напрям і плануйте міжнародні кампанії.',
        );
      }
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await removeFixture(id, title);
    }
  });
}

test('native footer explains real editor loading, failure and partial recovery [D117,SHOT-01]', async ({
  page,
  isMobile,
}, info) => {
  const title = 'E2E-D117-SCREEN-0002';
  const id = await seedDraft({ author: AUTHOR, title });
  await withOwner(
    (sql) => sql`
    update app.vacancy set created_at = ${FIXED_CLOCK_ISO}, updated_at = ${FIXED_CLOCK_ISO}
    where id = ${id} and title = ${title}`,
  );
  const runtime = await editorRuntimePath();
  let release = () => {};
  const initialLoad = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempts = 0;
  try {
    await page
      .context()
      .addCookies([
        { name: 'theme', value: 'light', url: info.project.use.baseURL },
      ]);
    await installFixedClock(page);
    await page.route(
      (url) => url.pathname === runtime,
      async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await initialLoad;
          return route.abort('failed');
        }
        return route.continue();
      },
    );
    await page.goto(editPath(id), { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await field(page, t.location.label).fill('Львів');
    const reason = page.locator('#vacancy-conditions-status');
    await expect(reason).toHaveText(t.contentAvailability.loading);
    await expect(saveEdit(page)).toBeDisabled();
    await expect(publishEdit(page)).toBeDisabled();
    if (!isMobile) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        '92-recruiter-d117-draft-content-loading-desktop-light.png',
        'phase-2',
        { deviceViewport: true },
      );
    }
    release();
    const contentField = (name: 'description' | 'requirements') =>
      page
        .locator('[data-slot="form-field"]')
        .filter({ has: page.locator(`#vacancy-content-${name}-label`) });
    await expect(contentField('requirements').getByRole('alert')).toContainText(
      tr.loadFailed,
    );
    await expect(reason).toHaveText(t.contentAvailability.failed);
    await expect(saveEdit(page)).toBeDisabled();
    if (isMobile) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        '93-recruiter-d117-draft-content-failed-mobile-light.png',
        'phase-2',
        { deviceViewport: true },
      );
    }
    await contentField('description')
      .getByRole('button', { name: tr.retry, exact: true })
      .click();
    await expect(editor(page, 'description')).toHaveAttribute(
      'contenteditable',
      'true',
    );
    await replaceText(
      editor(page, 'description'),
      'Цей незбережений опис лишається під час повторного завантаження вимог.',
    );
    await expect(reason).toHaveText(t.contentAvailability.failed);
    await expect(saveEdit(page)).toBeDisabled();
    await expect(publishEdit(page)).toBeDisabled();
    if (isMobile) {
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        '94-recruiter-d117-draft-content-partial-retry-mobile-light.png',
        'phase-2',
      );
    }
  } finally {
    release();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await removeFixture(id, title);
  }
});
