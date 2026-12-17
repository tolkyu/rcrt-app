import { expect, test, type Page } from '@playwright/test';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
  expectCvSettled,
} from './screens';

const IHOR = demoCandidateId('ihor-bondarenko');
const card = messages.candidates.card;

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const SEEDED_PROBATION_DAY = 35;

async function freezeClock(page: Page) {
  const response = await page.request.get(`/api/v1/candidates/${IHOR}`);
  expect(response.status()).toBe(200);
  const probation = (
    (await response.json()) as CandidateCard
  ).applications.find((application) => application.probation)?.probation;
  const masks: [string, string][] = [];
  if (probation && probation.day !== SEEDED_PROBATION_DAY) {
    const json = (day: number, left: number) =>
      `"day":${day},"length":${probation.length},"daysLeft":${left}`;
    const real = json(probation.day, probation.daysLeft);
    const fixed = json(
      SEEDED_PROBATION_DAY,
      probation.length - SEEDED_PROBATION_DAY,
    );
    masks.push(
      [real, fixed],
      [real.replaceAll('"', '\\"'), fixed.replaceAll('"', '\\"')],
      [
        `День ${probation.day} з ${probation.length}`,
        `День ${SEEDED_PROBATION_DAY} з ${probation.length}`,
      ],
    );
  }
  await installFixedClock(page, masks);
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/candidates/'),
    async (route) => {
      const reply = await route.fetch();
      const body = masks.reduce(
        (text, [real, fixed]) => text.replaceAll(real, fixed),
        await reply.text(),
      );
      await route.fulfill({ response: reply, body });
    },
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

test.describe('admin@demo', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the candidate card and, on a phone, its history tab [SHOT-01..03, STORY-CAND-04-2]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/candidates/${IHOR}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Ігор Бондаренко' }),
      ).toBeVisible();
      if (!isMobile)
        await expect(
          page.getByRole('heading', {
            level: 2,
            name: messages.candidates.history.title,
          }),
        ).toBeVisible();
      await checkAccessibility(page, testInfo);
      await expectCvSettled(page);
      await captureScreen(
        page,
        testInfo,
        `64-admin-candidate-card-${viewport}-${theme}.png`,
        'phase-2',
      );
      if (!isMobile) return;
      await page
        .getByRole('radio', { name: card.tabs.history, exact: true })
        .click();
      await expect(
        page.getByRole('heading', {
          level: 2,
          name: messages.candidates.history.title,
        }),
      ).toBeVisible();
      await expectCvSettled(page);
      await captureScreen(
        page,
        testInfo,
        `65-admin-candidate-history-${viewport}-${theme}.png`,
        'phase-2',
      );
    });
  });
});
