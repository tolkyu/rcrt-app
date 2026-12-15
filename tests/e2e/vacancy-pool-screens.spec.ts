import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';
import { captureScreen, forEachTheme, viewportOf } from './screens';

const p = messages.vacancies.pool;
const v1 = demoVacancy(1);

test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function openPicker(page: Page) {
  await openHydrated(page, `/vacancies/${v1.id}`);
  await page
    .getByRole('button', { name: messages.vacancies.actions.proposeFromPool })
    .click();
  return page.getByRole('dialog', { name: p.title });
}

test('captures the pool picker [SHOT-01..03, STORY-CAND-03-3]', async ({
  page,
  isMobile,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    if (isMobile && theme === 'dark') return;
    const dialog = await openPicker(page);
    await expect(
      dialog
        .getByRole('list', { name: p.listLabel })
        .getByRole('listitem')
        .first(),
    ).toBeVisible();
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `109-head-recruiter-vacancy-pool-picker-${viewport}-${theme}.png`,
      'phase-2',
    );
    if (theme === 'dark') return;
    await dialog.getByRole('searchbox', { name: p.searchLabel }).fill('яяяяяя');
    await expect(dialog.getByText(p.emptySearch)).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `109-head-recruiter-vacancy-pool-picker-empty-${viewport}-${theme}.png`,
      'phase-2',
    );
  });
});
