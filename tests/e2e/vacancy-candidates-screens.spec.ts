import { expect, test, type Page } from '@playwright/test';
import type { VacancyApplicationPage } from '../../lib/schemas/vacancy-application';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const c = messages.vacancies.candidates;
const filled = demoVacancy(1);
const empty = demoVacancy(2);
const SEEDED_PROBATION_DAY = 35;

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function freezeClock(page: Page) {
  const response = await page.request.get(
    `/api/v1/vacancies/${filled.id}/applications`,
  );
  expect(response.status()).toBe(200);
  const probation = ((await response.json()) as VacancyApplicationPage).items
    .map((item) => item.probation)
    .find((value) => value !== undefined);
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
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function ready(page: Page, vacancyId: string, search = '') {
  await openHydrated(page, `/vacancies/${vacancyId}${search}`);
  await expect(
    page.getByRole('heading', { level: 2, name: c.title }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: c.funnelLabel })).toBeVisible();
  const history = page.getByRole('region', {
    name: messages.vacancies.history.title,
  });
  await expect(
    history
      .locator('[data-event-id]')
      .or(history.getByText(messages.vacancies.history.empty))
      .first(),
  ).toBeVisible();
}

test.describe('head.recruiter.gambling@demo', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('captures candidates on the vacancy card [SHOT-01..03, STORY-VAC-04-3, STORY-VAC-04-5]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    const list = page.getByRole('list', { name: c.listLabel });
    await forEachTheme(page, async (theme) => {
      if (isMobile && theme === 'dark') return;
      await ready(page, filled.id);
      await expect(list.getByRole('listitem').first()).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `97-head-recruiter-vacancy-card-candidates-${viewport}-${theme}.png`,
        'phase-2',
      );
      if (theme === 'dark') return;
      await ready(page, filled.id, '?applications=closed');
      await expect(list.getByRole('listitem').first()).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `97-head-recruiter-vacancy-card-candidates-closed-${viewport}-${theme}.png`,
        'phase-2',
      );
      await ready(page, empty.id);
      await expect(page.getByText(c.emptyActive)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `97-head-recruiter-vacancy-card-candidates-empty-${viewport}-${theme}.png`,
        'phase-2',
      );
    });
  });
});

test.describe('vasyl.tl@demo', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('captures the Team Lead view of the candidates on a phone [SHOT-01..03, STORY-VAC-04-3, STORY-VAC-04-5, VIS-02]', async ({
    page,
    isMobile,
  }, testInfo) => {
    test.skip(!isMobile, 'the Team Lead flow is captured on a phone');
    await freezeClock(page);
    const list = page.getByRole('list', { name: c.listLabel });
    await forEachTheme(page, async (theme) => {
      await ready(page, filled.id);
      await expect(list.getByRole('listitem').first()).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `97-team-lead-vacancy-card-candidates-mobile-${theme}.png`,
        'phase-2',
      );
    });
  });
});
