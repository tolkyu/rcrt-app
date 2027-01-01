import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import {
  demoCandidateId,
  demoApplicationId,
} from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated, waitForHydration } from '../support/hydration';
import { installFixedClock } from './screens';
const id = demoCandidateId('ihor-bondarenko');
const applicationId = demoApplicationId('ihor-bondarenko', 0);
const t = messages.candidates.bonus;
for (const email of [
  'admin@demo',
  'head.recruiter.gambling@demo',
  'recruiter1.gambling@demo',
] as const) {
  test(`${email} reads fixed application bonus and parts [BONUS-14]`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      storageState: sessionFile(email),
      viewport: testInfo.project.use.viewport,
    });
    const page = await context.newPage();
    try {
      await installFixedClock(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await openHydrated(page, `/candidates/${id}`);
      expect(response?.status()).toBe(200);
      const bonus = page.getByRole('region', { name: t.title, exact: true });
      await expect(bonus).toBeVisible();
      await expect(bonus).toContainText(t.fixed);
      await expect(bonus).toContainText('1 000 USD');
      await expect(bonus).toContainText('300 USD');
      await expect(
        bonus.getByText(t.part.DAY_30, { exact: true }),
      ).toBeVisible();
      await expect(bonus.getByRole('link')).toHaveCount(0);
      await checkAccessibility(page, testInfo);
      if (email === 'recruiter1.gambling@demo') {
        await bonus.scrollIntoViewIfNeeded();
        const viewport = testInfo.project.name.endsWith('mobile')
          ? 'mobile'
          : 'desktop';
        const path = testInfo.outputPath(
          `503-recruiter-candidate-bonus-${viewport}-light.png`,
        );
        await page.screenshot({ path });
        await testInfo.attach('candidate-bonus', {
          path,
          contentType: 'image/png',
        });
        if (viewport === 'desktop') {
          await context.addCookies([
            { name: 'theme', value: 'dark', url: page.url() },
          ]);
          await page.reload();
          await expect(bonus).toBeVisible();
          await bonus.scrollIntoViewIfNeeded();
          const dark = testInfo.outputPath(
            '503-recruiter-candidate-bonus-desktop-dark.png',
          );
          await page.screenshot({ path: dark });
          await testInfo.attach('candidate-bonus-dark', {
            path: dark,
            contentType: 'image/png',
          });
        }
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    } finally {
      await context.close();
    }
  });
}

test('unauthorized roles make no bonus request or render amounts [BONUS-14, D28]', async ({
  browser,
}, testInfo) => {
  for (const email of [
    'finance@demo',
    'hr@demo',
    'head.hr@demo',
    'vasyl.tl@demo',
    'recruiter2.gambling@demo',
    'recruiter.crypto@demo',
  ] as const) {
    const context = await browser.newContext({
      storageState: sessionFile(email),
      viewport: testInfo.project.use.viewport,
    });
    const page = await context.newPage();
    const requests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith(`/${applicationId}/bonus`))
        requests.push(request.url());
    });
    try {
      const cardResponse = await page.goto(`/candidates/${id}`);
      if (cardResponse?.status() === 200) await waitForHydration(page);
      else expect(cardResponse?.status(), email).toBe(404);
      await expect(
        page.getByRole('region', { name: t.title, exact: true }),
      ).toHaveCount(0);
      await expect(page.getByText(t.fixed, { exact: true })).toHaveCount(0);
      expect(requests, email).toEqual([]);
      const response = await context.request.get(
        `/api/v1/applications/${applicationId}/bonus`,
      );
      expect(response.status(), email).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      await context.close();
    }
  }
});
