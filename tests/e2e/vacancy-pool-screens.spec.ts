import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';
import {
  captureScreen,
  forEachTheme,
  viewportOf,
  installFixedClock,
} from './screens';
import {
  openPoolPicker,
  POOL_CANDIDATE,
  requireOwnerChoice,
  showSeededPoolOnly,
} from './support/vacancy-pool';

const p = messages.vacancies.pool;
const v1 = demoVacancy(1);

test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function openPicker(page: Page) {
  await openHydrated(page, `/vacancies/${v1.id}`);
  return openPoolPicker(page);
}

test('captures the pool picker [SHOT-01..03, STORY-CAND-03-3]', async ({
  page,
  isMobile,
}, testInfo) => {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await showSeededPoolOnly(page);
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

test('captures the owner choice of the pool picker [SHOT-01..03, STORY-CAND-03-1]', async ({
  page,
  isMobile,
}, testInfo) => {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await showSeededPoolOnly(page);
  await requireOwnerChoice(page);
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    if (isMobile && theme === 'dark') return;
    const dialog = await openPicker(page);
    await dialog
      .getByRole('button', {
        name: p.addLabel.replace('{name}', POOL_CANDIDATE.name),
      })
      .click();
    await expect(
      dialog.getByRole('radio', { name: 'Олена Мельник' }),
    ).toBeChecked();
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `115-head-recruiter-vacancy-pool-owner-${viewport}-${theme}.png`,
      'phase-2',
    );
  });
});
