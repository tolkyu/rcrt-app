import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { DEMO_COMMENTS } from '../../server/db/seed/comments';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectCvSettled,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const ANNA = demoCandidateId('anna-kravets');
const SEEDED = DEMO_COMMENTS.filter(
  (item) => item.candidate === 'anna-kravets',
);
const history = messages.candidates.history;

test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

test('filters the history to comment rows without their text [SHOT-01..03, CAND-04, D232]', async ({
  page,
  isMobile,
}, testInfo) => {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await forEachTheme(page, async (theme) => {
    await page.emulateMedia({ colorScheme: theme });
    await openHydrated(page, `/candidates/${ANNA}`);
    if (isMobile)
      await page
        .getByRole('radio', {
          name: messages.candidates.card.tabs.history,
          exact: true,
        })
        .click();
    const filters = page.getByRole('radiogroup', {
      name: history.filtersLabel,
    });
    const option = filters.getByRole('radio', {
      name: history.filters.comments,
      exact: true,
    });
    await option.click();
    await expect(option).toBeChecked();
    const rows = page.locator('[data-event-type]');
    await expect(rows).toHaveCount(SEEDED.length);
    for (const row of await rows.all()) {
      await expect(row).toHaveAttribute('data-event-type', 'comment.added');
      await expect(row).toContainText(history.events.commentAdded);
      for (const item of SEEDED)
        await expect(row).not.toContainText(item.body.slice(-30));
    }
    await checkAccessibility(page, testInfo);
    await expectCvSettled(page);
    await captureScreen(
      page,
      testInfo,
      `389-head-recruiter-history-comments-${viewportOf(testInfo)}-${theme}.png`,
      'phase-3',
    );
  });
  if (!isMobile) return;
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const group = page.getByRole('radiogroup', { name: history.filtersLabel });
    const bounds = (await group.boundingBox())!;
    for (const radio of await group.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(bounds.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(
        await radio.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    }
  }
});
