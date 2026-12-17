import { expect, test, type Page } from '@playwright/test';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';

const PAGES = ['/vacancies', '/vacancies/positions', '/candidates'] as const;

const BAR = '[data-sticky-action-bar], [data-slot="positions-footer"]';

const overlapAtEnd = (page: Page) =>
  page.evaluate((selector) => {
    const port = document.querySelector('[data-slot="positions-scrollport"]');
    for (const node of [document.documentElement, port])
      node?.scrollTo({ top: node.scrollHeight, behavior: 'instant' });
    const bar = document.querySelector(selector)!;
    const top = bar.getBoundingClientRect().top;
    const content = [
      ...document.querySelectorAll('#main :is(a, button, p, li)'),
    ]
      .filter((node) => !node.closest(selector))
      .map((node) => node.getBoundingClientRect())
      .filter((box) => box.height > 0);
    return Math.max(...content.map((box) => box.bottom)) - top;
  }, BAR);

test.describe('the sticky bar never covers the end of a list [UI-F9, G6]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  for (const path of PAGES)
    test(path, async ({ page }, info) => {
      test.skip(!info.project.name.includes('mobile'), 'phone layout only');
      await openHydrated(page, path);
      await expect(page.locator(BAR)).toBeVisible();
      await expect.poll(() => overlapAtEnd(page)).toBeLessThanOrEqual(0);
    });
});
