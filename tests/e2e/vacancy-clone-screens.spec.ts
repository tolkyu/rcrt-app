import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';
import { captureScreen, forEachTheme, viewportOf } from './screens';
import { freezeGalleryClock } from './support/vacancy-gallery';

const c = messages.vacancies.clone;
const source = demoVacancy(5);
const CLONE_URL = /\/api\/v1\/vacancies\/[^/]+\/clone$/;

test.describe('clone action on the vacancy card: recruiter [SHOT-01..03, STORY-VAC-05-1, D154]', () => {
  test.use({ storageState: sessionFile('recruiter2.gambling@demo') });

  test('offers «Клонувати» and shows the pending state while the request runs', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page);
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/vacancies/${source.id}`);
      const button = page.getByRole('button', {
        name: c.action,
        exact: true,
      });
      await expect(button).toBeVisible();
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        `96-recruiter-vacancy-card-clone-action-${viewportOf(info)}-${theme}.png`,
        'phase-2',
      );
      if (theme !== 'light') return;
      let held: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        held = resolve;
      });
      await page.route(CLONE_URL, async (route) => {
        await gate;
        await route.abort('failed');
      });
      try {
        await button.click();
        const pending = page.getByRole('button', { name: c.pending });
        await expect(pending).toBeVisible();
        await expect(pending).toHaveAttribute('aria-busy', 'true');
        await captureScreen(
          page,
          info,
          `96-recruiter-vacancy-card-clone-pending-${viewportOf(info)}-${theme}.png`,
          'phase-2',
        );
      } finally {
        held();
        await page.unroute(CLONE_URL);
      }
    });
  });
});
