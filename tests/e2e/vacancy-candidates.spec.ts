import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';

const c = messages.vacancies.candidates;
const stages = messages.candidates.stages;
const v1 = demoVacancy(1);
const onHold = demoVacancy(2);
const CARD_LINK = /^\/candidates\/[0-9a-f-]{36}\?app=[0-9a-f-]{36}$/;

const rows = (page: Page) =>
  page.getByRole('list', { name: c.listLabel }).getByRole('listitem');
const tab = (page: Page, name: string) =>
  page.getByRole('radio', { name: new RegExp(`^${name}`) });
const funnel = (page: Page) => page.getByRole('list', { name: c.funnelLabel });
const tabCount = async (page: Page, name: string) => {
  const label = await tab(page, name).evaluate(
    (element) =>
      element.closest('label')?.textContent ?? element.textContent ?? '',
  );
  return Number(/(\d+)$/.exec(label.trim())?.[1]);
};

const expectCardLocation = (page: Page) =>
  expect
    .poll(() => {
      const { pathname, search } = new URL(page.url());
      return pathname + search;
    })
    .toMatch(CARD_LINK);

async function open(page: Page, vacancy = v1, search = '') {
  await openHydrated(page, `/vacancies/${vacancy.id}${search}`);
  await expect(
    page.getByRole('heading', { level: 2, name: c.title }),
  ).toBeVisible();
}

async function expectRowsMatchCounts(page: Page) {
  await expect(rows(page).first()).toBeVisible();
  const active = await tabCount(page, c.tabActive);
  await expect(rows(page)).toHaveCount(active);
  await tab(page, c.tabClosed).click();
  await expect(page).toHaveURL(/applications=closed/);
  const closed = await tabCount(page, c.tabClosed);
  await expect(rows(page)).toHaveCount(closed);
  return { active, closed };
}

const READERS: readonly {
  user: E2EUser;
  label: string;
  active: number;
  closed: number;
  hidden?: string;
}[] = [
  {
    user: 'head.recruiter.gambling@demo',
    label: 'Head Recruiter',
    active: 8,
    closed: 5,
  },
  {
    user: 'recruiter1.gambling@demo',
    label: 'Recruiter who owns most',
    active: 5,
    closed: 4,
    hidden: 'Христина Дячук',
  },
  {
    user: 'recruiter2.gambling@demo',
    label: 'Recruiter with the other applications',
    active: 3,
    closed: 1,
    hidden: 'Олена Шевчук',
  },
  {
    user: 'vasyl.tl@demo',
    label: 'Team Lead',
    active: 5,
    closed: 4,
    hidden: 'Олена Шевчук',
  },
  {
    user: 'hr@demo',
    label: 'HR',
    active: 3,
    closed: 3,
    hidden: 'Олена Шевчук',
  },
];

for (const reader of READERS)
  test.describe(`candidates on the vacancy card: ${reader.label} [STORY-VAC-04-3, VIS-02]`, () => {
    test.use({ storageState: sessionFile(reader.user) });

    test('counts and rows are the same visible set and nothing else', async ({
      page,
    }) => {
      await open(page);
      const counts = await expectRowsMatchCounts(page);
      expect(counts).toEqual({ active: reader.active, closed: reader.closed });
      if (reader.hidden)
        await expect(page.getByText(reader.hidden)).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('@');
    });
  });

test.describe('candidates on the vacancy card: one reader in detail [STORY-VAC-04-3]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('shows the funnel, the row facts and keeps the tab in the URL', async ({
    page,
  }, testInfo) => {
    await open(page);
    await expect(funnel(page)).toContainText(stages.NEW);
    await expect(funnel(page).getByRole('listitem')).toHaveCount(7);
    await expect(funnel(page).getByRole('listitem').first()).toContainText('2');
    const probation = rows(page).filter({ hasText: 'Ігор Бондаренко' });
    await expect(probation).toContainText(stages.PROBATION);
    await expect(probation).toContainText(/День \d+ з \d+/);
    await expect(rows(page).filter({ hasText: 'Олена Шевчук' })).toContainText(
      '13.11.2026',
    );
    await expect(rows(page).first()).toContainText('Христина Дячук');
    await checkAccessibility(page, testInfo);
    await tab(page, c.tabClosed).click();
    await expect(page).toHaveURL(/\?applications=closed$/);
    await expect(rows(page).filter({ hasText: 'Кандидат #' })).toContainText(
      /\(видалено\)/,
    );
    await page.reload();
    await expect(tab(page, c.tabClosed)).toBeChecked();
    await tab(page, c.tabActive).click();
    await expect(page).not.toHaveURL(/applications=/);
    await expect(rows(page)).toHaveCount(8);
  });

  test('opens the candidate card on that application', async ({ page }) => {
    await open(page);
    const link = page.getByRole('link', {
      name: 'Олена Шевчук',
      exact: true,
    });
    await expect(link).toHaveAttribute('href', CARD_LINK);
    await link.click();
    await expectCardLocation(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Олена Шевчук' }),
    ).toBeVisible();
  });

  test('a deleted candidate and a card the viewer cannot open have no link', async ({
    page,
  }) => {
    await open(page, v1, '?applications=closed');
    const deleted = rows(page).filter({ hasText: /\(видалено\)/ });
    await expect(deleted).toHaveCount(1);
    await expect(deleted.getByRole('link')).toHaveCount(0);
    await expect(deleted).not.toContainText('Степан');
    const moved = rows(page).filter({ hasText: 'Мар’яна Яценко' });
    await expect(moved).toHaveCount(1);
    await expect(moved.getByRole('link')).toHaveCount(0);
  });

  test('a vacancy nobody applied to shows the empty state and a funnel of zeros', async ({
    page,
  }) => {
    await open(page, onHold);
    await expect(page.getByText(c.emptyActive)).toBeVisible();
    await expect(funnel(page).getByText('0', { exact: true })).toHaveCount(7);
    await tab(page, c.tabClosed).click();
    await expect(page.getByText(c.emptyClosed)).toBeVisible();
  });

  test('survives a failing list request with a retry that reads again', async ({
    page,
  }) => {
    let broken = true;
    await page.route(/\/api\/v1\/vacancies\/[^/]+\/applications\?/, (route) => {
      if (broken)
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL' }),
        });
      return route.fallback();
    });
    await openHydrated(page, `/vacancies/${v1.id}?applications=closed`);
    await tab(page, c.tabActive).click();
    await expect(
      page.getByRole('button', { name: messages.common.retry }),
    ).toBeVisible({ timeout: 20_000 });
    broken = false;
    await page.getByRole('button', { name: messages.common.retry }).click();
    await expect(rows(page).first()).toBeVisible();
  });

  test('fits the viewport without horizontal scroll', async ({
    page,
    isMobile,
  }) => {
    await open(page);
    await expect(rows(page).first()).toBeVisible();
    for (const width of [page.viewportSize()!.width, 320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const heights = await funnel(page)
        .locator('[data-slot="stage-chip"]')
        .evaluateAll((chips) =>
          chips.map((chip) => chip.getBoundingClientRect().height),
        );
      expect(Math.max(...heights), `${width}px`).toBeLessThan(26);
    }
    await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 900 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    if (isMobile) {
      const box = (await rows(page).first().boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  });
});

test.describe('candidates on the vacancy card: no access [STORY-VAC-04-3, VIS-02]', () => {
  test.use({ storageState: sessionFile('recruiter.crypto@demo') });

  test('a reader of another vertical gets a 404 on the page and on both endpoints, with no counts or names', async ({
    page,
  }) => {
    const response = await page.goto(`/vacancies/${v1.id}`);
    expect(response?.status()).toBe(404);
    await expect(page.locator('body')).not.toContainText('Олена Шевчук');
    await expect(
      page.getByRole('heading', { level: 2, name: c.title }),
    ).toHaveCount(0);
    for (const path of ['applications', 'stage-counts']) {
      const api = await page.request.get(`/api/v1/vacancies/${v1.id}/${path}`);
      expect(api.status(), path).toBe(404);
      expect(await api.text(), path).not.toMatch(/Олена|count/);
    }
  });
});
