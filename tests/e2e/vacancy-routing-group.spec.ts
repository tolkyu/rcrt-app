import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  addRoutingGroup,
  removeRoutingGroup,
  switchRoutingOff,
} from '../support/routing-group-db';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = messages.vacancies.routingGroup;
const priority = messages.vacancies.priorityOverride;
const off = messages.settings.priorities.autoRoutingOff;

test.beforeEach(removeRoutingGroup);
test.afterEach(removeRoutingGroup);

const panel = (page: Page) =>
  page.getByRole('region', { name: t.title, exact: true });
const rows = (page: Page) => panel(page).getByRole('listitem');

async function open(page: Page, id: string) {
  await openHydrated(page, `/vacancies/${id}`);
  await expect(rows(page)).toHaveCount(4);
  await panel(page).scrollIntoViewIfNeeded();
}

test.describe('Head Recruiter', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('sees the order of the group with hints and skip reasons [ROUTE-01, ROUTE-11]', async ({
    page,
  }, testInfo) => {
    const group = await addRoutingGroup();
    await installFixedClock(page);
    const served = await page.request.get(`/vacancies/${group.present.id}`);
    expect(await served.text()).toContain('aria-current="true"');
    await open(page, group.present.id);

    const [first, second, third, fourth] = [0, 1, 2, 3].map((index) =>
      rows(page).nth(index),
    );
    await expect(first!).toHaveAttribute('aria-current', 'true');
    await expect(first!).toContainText(group.present.number);
    await expect(first!.getByText(t.current)).toBeVisible();
    await expect(first!.getByText(priority.overridden)).toBeVisible();
    await expect(second!.getByText(priority.inherited)).toBeVisible();
    await expect(second!.getByText(t.full)).toBeVisible();
    await expect(third!.getByText(t.recruiterVacancy)).toBeVisible();
    await expect(fourth!.getByText(t.inactiveLead)).toBeVisible();
    await expect(fourth!.getByText(priority.none)).toBeVisible();
    await expect(panel(page).getByRole('link')).toHaveCount(3);
    await expect(first!.getByRole('link')).toHaveCount(0);
    await expect(panel(page).getByText(off)).toHaveCount(0);

    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      await open(page, group.present.id);
      await captureScreen(
        page,
        testInfo,
        `371-head-vacancy-routing-group-${viewport}-${theme}.png`,
        'phase-3',
      );
    });

    await second!.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(group.full.id));
  });
});

test.describe('Head Recruiter with a long vacancy title', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('keeps the whole title above the Team Lead name [ROUTE-01, SHOT-01]', async ({
    page,
  }) => {
    await openHydrated(
      page,
      `/vacancies/${demoVacancyId('vasyl-facebook-senior')}`,
    );
    const link = panel(page).getByRole('link', { name: /Старший медіабаєр/ });
    await expect(link).toBeVisible();
    const gaps = await link.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      const row = element.closest('li')!.getBoundingClientRect();
      const lead =
        element.parentElement!.nextElementSibling!.getBoundingClientRect();
      return {
        lines: Math.round(text.height / 20),
        above: text.top - row.top,
        below: lead.top - text.bottom,
      };
    });
    expect(gaps.lines).toBeGreaterThan(1);
    expect(gaps.above).toBeGreaterThanOrEqual(8);
    expect(gaps.below).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Recruiter', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('sees the switched-off note and no link to a vacancy of another recruiter [ROUTE-09, D188]', async ({
    page,
  }, testInfo) => {
    const group = await addRoutingGroup();
    await switchRoutingOff();
    await installFixedClock(page);
    await open(page, group.present.id);

    await expect(panel(page).getByText(off)).toBeVisible();
    await expect(rows(page).nth(1)).toContainText(group.full.number);
    await expect(rows(page).nth(1).getByRole('link')).toHaveCount(0);
    await expect(panel(page).getByRole('link')).toHaveCount(2);

    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      await open(page, group.present.id);
      await captureScreen(
        page,
        testInfo,
        `372-recruiter-vacancy-routing-group-off-${viewport}-${theme}.png`,
        'phase-3',
      );
    });
  });
});
