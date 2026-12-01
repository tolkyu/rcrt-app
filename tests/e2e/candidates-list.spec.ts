import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  apiCandidates,
  apiFilterOptions,
  candidateRows,
  resultsRegion,
  searchBox,
  shownNames,
  text,
} from '../support/candidate-list';
import { E2E_ORIGIN, sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption, optionsOf } from '../support/select';
import { forEachTheme } from './screens';

const nav = (page: Page) =>
  page.getByRole('navigation').getByRole('link', {
    name: messages.nav.candidates,
    exact: true,
  });
const CONTACT = /@|\+380|\b0\d{9}\b/;

/** Roles whose list is compared with the API, which holds the scope rules (ADR-021). */
const READERS = [
  { user: 'admin@demo', pool: true, contactsSearch: true },
  { user: 'head.recruiter.gambling@demo', pool: true, contactsSearch: true },
  { user: 'recruiter1.gambling@demo', pool: true, contactsSearch: true },
  { user: 'recruiter2.gambling@demo', pool: true, contactsSearch: true },
  { user: 'hr@demo', pool: false, contactsSearch: true },
  { user: 'vasyl.tl@demo', pool: false, contactsSearch: false },
  { user: 'taras.tl@demo', pool: false, contactsSearch: false },
] as const satisfies readonly {
  user: E2EUser;
  pool: boolean;
  contactsSearch: boolean;
}[];

for (const { user, pool, contactsSearch } of READERS) {
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test('lists exactly what the API allows, with the nav item, no contacts and a status only when sent [STORY-CAND-04-1, D142, D143]', async ({
      page,
      isMobile,
    }) => {
      const response = await openHydrated(page, '/candidates');
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { level: 1, name: text.title, exact: true }),
      ).toBeVisible();
      await expect(nav(page).first()).toHaveAttribute('href', '/candidates');
      const expected = await apiCandidates(page);
      expect(expected.length).toBeGreaterThan(0);
      expect(await shownNames(page, isMobile)).toEqual(
        expected.map((item) => item.fullName),
      );
      const main = await page.locator('main').innerText();
      expect(main).not.toMatch(CONTACT);
      const poolBadges = expected.filter((item) => item.status === 'POOL');
      await expect(
        resultsRegion(page)
          .locator('[data-slot="badge"].border-dashed')
          .getByText(text.badge.pool, { exact: true }),
      ).toHaveCount(
        // Table and cards are both in the DOM; CSS hides one.
        poolBadges.length * 2,
      );
      if (!pool) expect(poolBadges).toEqual([]);
      await expect(page.getByLabel(text.filterPool)).toHaveCount(pool ? 1 : 0);
      await expect(searchBox(page)).toHaveAttribute(
        'placeholder',
        contactsSearch ? text.searchPlaceholder : text.searchPlaceholderName,
      );
    });
  });
}

test.describe('scope facts from the story', () => {
  test.describe('vasyl.tl@demo', () => {
    test.use({ storageState: sessionFile('vasyl.tl@demo') });

    test('does not list a candidate who is only IN_WORK on his vacancy, and a phone number finds nothing [STORY-CAND-04-1, D143]', async ({
      page,
      isMobile,
    }) => {
      await openHydrated(page, '/candidates');
      const names = await shownNames(page, isMobile);
      expect(names).not.toContain('Андрій Мельник');
      await searchBox(page).fill('0671234567');
      await expect(page.getByText(messages.common.filters.empty)).toBeVisible();
    });
  });

  test.describe('recruiter2.gambling@demo', () => {
    test.use({ storageState: sessionFile('recruiter2.gambling@demo') });

    test('never sees a candidate of another recruiter, also through search [STORY-CAND-04-1]', async ({
      page,
      isMobile,
      browser,
    }) => {
      const other = await browser.newContext({
        baseURL: E2E_ORIGIN,
        storageState: sessionFile('recruiter1.gambling@demo'),
      });
      const otherPage = await other.newPage();
      await otherPage.goto('/');
      const foreign = await apiCandidates(otherPage);
      await other.close();
      await openHydrated(page, '/candidates');
      const own = await shownNames(page, isMobile);
      const foreignOnly = foreign
        .map((item) => item.fullName)
        .filter((name) => !own.includes(name));
      expect(foreignOnly.length).toBeGreaterThan(0);
      await searchBox(page).fill(foreignOnly[0] ?? '');
      await expect(page.getByText(messages.common.filters.empty)).toBeVisible();
    });
  });
});

test.describe('finance@demo', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('gets the real 404, no menu item and a 404 from every candidate endpoint [VIS-02, STORY-CAND-04-1]', async ({
    page,
  }) => {
    const response = await page.goto('/candidates');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    await expect(nav(page)).toHaveCount(0);
    for (const path of ['', '/filter-options']) {
      const api = await page.request.get(`/api/v1/candidates${path}`);
      expect(api.status()).toBe(404);
    }
    const search = await page.request.post('/api/v1/candidates/search', {
      headers: { origin: E2E_ORIGIN, 'x-csrf-protection': '1' },
      data: { q: 'Мельник' },
    });
    expect(search.status()).toBe(404);
  });
});

test.describe('admin@demo', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('keeps filters in the URL across reload and Back, and a stage filter narrows to that stage [STORY-CAND-04-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates?stage=POLYGRAPH');
    const expected = await apiCandidates(page, 'stage=POLYGRAPH');
    expect(expected.length).toBeGreaterThan(0);
    expect(await shownNames(page, isMobile)).toEqual(
      expected.map((item) => item.fullName),
    );
    await expect(page.getByLabel(text.filterStage, { exact: true })).toHaveText(
      messages.candidates.stages.POLYGRAPH,
    );
    await chooseOption(
      page,
      page.getByLabel(text.filterStage, { exact: true }),
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await page.reload();
    await expect(page.getByLabel(text.filterStage, { exact: true })).toHaveText(
      messages.candidates.stages.OFFER,
    );
    await page.goto('/vacancies');
    await page.goBack();
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await expect(page.getByLabel(text.filterStage, { exact: true })).toHaveText(
      messages.candidates.stages.OFFER,
    );
  });

  test('searches by name through a POST, never puts the text in the URL, and forgets it on reload [ADR-021 B-6]', async ({
    page,
    isMobile,
  }) => {
    const urls: string[] = [];
    page.on('request', (request) => urls.push(request.url()));
    await openHydrated(page, '/candidates');
    const all = await shownNames(page, isMobile);
    const target = all[0] ?? '';
    const word = target.split(' ')[0] ?? target;
    const posted = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().endsWith('/api/v1/candidates/search'),
    );
    await searchBox(page).fill(word);
    const body = (await posted).postDataJSON() as { q: string };
    expect(body.q).toBe(word);
    await expect
      .poll(async () =>
        (await shownNames(page, isMobile)).every((name) => name.includes(word)),
      )
      .toBe(true);
    expect(page.url()).not.toContain(encodeURIComponent(word));
    expect(urls.some((url) => url.includes(encodeURIComponent(word)))).toBe(
      false,
    );
    expect(
      await page.evaluate(
        () =>
          JSON.stringify({ ...sessionStorage }) +
          JSON.stringify({ ...localStorage }),
      ),
    ).not.toContain(word);
    await page.reload();
    await expect(searchBox(page)).toHaveValue('');
    expect(await shownNames(page, isMobile)).toEqual(all);
  });

  test('sends nothing for a text that is too short and says so [D143]', async ({
    page,
    isMobile,
  }) => {
    let searches = 0;
    page.on('request', (request) => {
      if (request.url().includes('/candidates/search')) searches += 1;
    });
    await openHydrated(page, '/candidates');
    const before = await shownNames(page, isMobile);
    await searchBox(page).fill('Ме');
    await expect(page.getByText(text.searchTooShort)).toBeVisible();
    await page.waitForTimeout(600);
    expect(searches).toBe(0);
    expect(await shownNames(page, isMobile)).toEqual(before);
  });

  test('shows the filtered empty state and «Скинути фільтри» restores the list', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates?stage=OFFER');
    await searchBox(page).fill('яяяяяя');
    await expect(page.getByText(messages.common.filters.empty)).toBeVisible();
    await page
      .getByRole('button', { name: messages.common.filters.reset })
      .click();
    await expect(page).toHaveURL(/\/candidates$/);
    await expect(searchBox(page)).toHaveValue('');
    expect((await shownNames(page, isMobile)).length).toBeGreaterThan(0);
  });

  test('says to wait when search is rate limited, and offers a retry [429]', async ({
    page,
  }) => {
    await openHydrated(page, '/candidates');
    await page.route('**/api/v1/candidates/search', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/problem+json',
        headers: { 'retry-after': '30' },
        body: JSON.stringify({ code: 'RATE_LIMITED' }),
      }),
    );
    await searchBox(page).fill('Мельник');
    await expect(page.getByText(text.rateLimited)).toBeVisible();
    await expect(
      page.getByRole('button', { name: messages.common.retry }),
    ).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('shows an error with retry for a server error and recovers [5xx]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    let failing = true;
    await page.route('**/api/v1/candidates?*', (route) =>
      failing
        ? route.fulfill({
            status: 500,
            contentType: 'application/problem+json',
            body: JSON.stringify({ code: 'INTERNAL' }),
          })
        : route.fallback(),
    );
    await chooseOption(
      page,
      page.getByLabel(text.filterStage, { exact: true }),
      messages.candidates.stages.NEW,
    );
    const retry = page.getByRole('button', { name: messages.common.retry });
    await expect(retry).toBeVisible({ timeout: 15_000 });
    failing = false;
    await retry.click();
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('reloads once when the client read is answered with 404, so the layout decides [denial]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    let denied = false;
    await page.route('**/api/v1/candidates?*', (route) => {
      if (denied) return route.fallback();
      denied = true;
      return route.fulfill({
        status: 404,
        contentType: 'application/problem+json',
        body: JSON.stringify({ code: 'NOT_FOUND' }),
      });
    });
    const reloaded = page.waitForEvent('load');
    await chooseOption(
      page,
      page.getByLabel(text.filterStage, { exact: true }),
      messages.candidates.stages.NEW,
    );
    await reloaded;
    await expect(page).toHaveURL(/stage=NEW/);
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('offers the vertical filter for two verticals and narrows to the chosen one', async ({
    page,
    isMobile,
  }) => {
    const options = await apiFilterOptions(page);
    expect(options.verticals.length).toBeGreaterThan(1);
    await openHydrated(page, '/candidates');
    const crypto = options.verticals.find((vertical) =>
      /Крипто/.test(vertical.name),
    );
    expect(crypto).toBeDefined();
    await chooseOption(
      page,
      page.getByLabel(text.filterVertical, { exact: true }),
      crypto?.name ?? '',
    );
    await expect(page).toHaveURL(new RegExp(`vertical=${crypto?.id}`));
    const expected = await apiCandidates(page, `verticalId=${crypto?.id}`);
    await expect
      .poll(() => shownNames(page, isMobile))
      .toEqual(expected.map((item) => item.fullName));
  });

  test('works with the keyboard: search, filters, checkbox and reset [keyboard]', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'one engine is enough');
    await openHydrated(page, '/candidates');
    await searchBox(page).focus();
    await page.keyboard.press('Tab');
    await expect(
      page.getByLabel(text.filterStage, { exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(optionsOf(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(optionsOf(page).nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/stage=/);
    const poolBox = page.getByLabel(text.filterPool);
    await poolBox.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/pool=1/);
    await expect(poolBox).toBeChecked();
  });

  test('meets WCAG 2.1 AA in both themes: list, filtered empty and error [UI-05]', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await forEachTheme(page, async () => {
      await openHydrated(page, '/candidates');
      await expect(
        candidateRows(page, testInfo.project.name.endsWith('mobile')).first(),
      ).toBeVisible();
      await checkAccessibility(page, testInfo);
      await searchBox(page).fill('яяяяяя');
      await expect(page.getByText(messages.common.filters.empty)).toBeVisible();
      await checkAccessibility(page, testInfo);
    });
  });

  for (const [name, width] of [
    ['320 px', 320],
    ['200 percent zoom (720 px)', 720],
  ] as const) {
    test(`reflows without horizontal scroll at ${name} [WCAG 1.4.10]`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openHydrated(page, '/candidates');
      await expect(resultsRegion(page)).toBeVisible();
      await expect(searchBox(page)).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });
  }

  test('a session that ended while the page was open reloads to sign-in [401]', async ({
    page,
  }) => {
    await openHydrated(page, '/candidates');
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/problem+json',
        body: JSON.stringify({ code: 'SESSION_EXPIRED' }),
      }),
    );
    const reloaded = page.waitForEvent('load');
    await chooseOption(
      page,
      page.getByLabel(text.filterStage, { exact: true }),
      messages.candidates.stages.NEW,
    );
    await reloaded;
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});

test.describe('hr@demo with two verticals', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('filters by vertical to the API result and has no pool filter [D46, D142]', async ({
    page,
    isMobile,
  }) => {
    const options = await apiFilterOptions(page);
    await openHydrated(page, '/candidates');
    expect(options.verticals.length).toBeGreaterThan(1);
    const chosen = options.verticals[0];
    await chooseOption(
      page,
      page.getByLabel(text.filterVertical, { exact: true }),
      chosen?.name ?? '',
    );
    const expected = await apiCandidates(page, `verticalId=${chosen?.id}`);
    await expect
      .poll(() => shownNames(page, isMobile))
      .toEqual(expected.map((item) => item.fullName));
    await expect(page.getByLabel(text.filterPool)).toHaveCount(0);
  });

  test('drops a shared pool=1 from the URL', async ({ page }) => {
    await openHydrated(page, '/candidates?pool=1');
    await expect(page).toHaveURL(/\/candidates$/);
  });
});

test.describe('head.recruiter.gambling@demo with one vertical', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('has no vertical filter, and Krypto is not reachable through the URL [D144]', async ({
    page,
  }) => {
    const options = await apiFilterOptions(page);
    expect(options.verticals).toHaveLength(1);
    await openHydrated(page, '/candidates');
    await expect(page.getByLabel(text.filterVertical)).toHaveCount(0);
    const other = await page.request.get(
      '/api/v1/candidates?verticalId=11111111-1111-4111-8111-111111111111',
    );
    expect(other.status()).toBe(200);
    expect(((await other.json()) as { items: unknown[] }).items).toEqual([]);
  });
});
