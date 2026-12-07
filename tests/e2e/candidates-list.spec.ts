import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  apiCandidates,
  apiFilterOptions,
  candidateListRequests,
  candidateRows,
  problem,
  resultsRegion,
  searchBox,
  shownNames,
  stageFilter,
  text,
} from '../support/candidate-list';
import {
  E2E_ORIGIN,
  mfaPendingSessionFile,
  sessionFile,
  type E2EUser,
} from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption, optionsOf } from '../support/select';
import { forEachTheme } from './screens';

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const CONTACT = /@|\+380|\b0\d{9}\b/;
const COLUMNS = [
  text.columns.candidate,
  text.columns.applications,
  text.columns.owner,
  text.columns.source,
  text.columns.tags,
  text.columns.lastActivity,
];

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

    test('lists exactly what the API allows from the server render, without contacts and with a status only when sent [STORY-CAND-04-1, D142, D143]', async ({
      page,
      isMobile,
    }) => {
      const requests = candidateListRequests(page);
      const response = await openHydrated(page, '/candidates');
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { level: 1, name: text.title, exact: true }),
      ).toBeVisible();
      const names = await shownNames(page, isMobile);
      expect(
        requests.filter(({ path }) => path.startsWith('/api/v1/candidates')),
      ).toEqual([]);
      const expected = await apiCandidates(page);
      expect(expected.length).toBeGreaterThan(0);
      expect(names).toEqual(expected.map((item) => item.fullName));
      await expect(
        page.getByRole('status').filter({ hasText: /\d/ }),
      ).toContainText(String(expected.length));
      const main = await page.locator('main').innerText();
      expect(main).not.toMatch(CONTACT);
      const poolNames = expected
        .filter((item) => item.status === 'POOL')
        .map((item) => item.fullName);
      await expect(
        candidateRows(page, isMobile).filter({
          has: page.locator('[data-slot="badge"]', {
            hasText: text.badge.pool,
          }),
        }),
      ).toHaveCount(poolNames.length);
      if (!pool) expect(poolNames).toEqual([]);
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
      expect(await shownNames(page, isMobile)).not.toContain('Андрій Мельник');
      await searchBox(page).fill('0671234567');
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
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
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
    });
  });
});

test.describe('finance@demo', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('gets the real 404 and a 404 from every candidate endpoint [VIS-02, STORY-CAND-04-1]', async ({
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
    await expect(searchBox(page)).toHaveCount(0);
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

test.describe('admin@demo before the TOTP step', () => {
  test.use({ storageState: mfaPendingSessionFile });

  test('is sent to the code page with the filters as the way back and no search text [D63, ADR-021 B-6]', async ({
    page,
  }) => {
    await page.goto('/candidates?stage=OFFER&q=private.search&cursor=sealed');
    await expect(page).toHaveURL(
      /\/mfa\/verify\?next=%2Fcandidates%3Fstage%3DOFFER$/,
    );
    await expect(page.locator('main')).not.toContainText('private.search');
  });

  test('a bare list address returns to the bare list', async ({ page }) => {
    await page.goto('/candidates');
    await expect(page).toHaveURL(/\/mfa\/verify\?next=%2Fcandidates$/);
  });
});

test.describe('admin@demo', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('shows the D151 columns on the desktop table and cards on the phone [D151, STORY-CAND-04-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await shownNames(page, isMobile);
    if (isMobile) {
      await expect(page.getByRole('table')).toHaveCount(0);
      await expect(
        page.getByRole('list', { name: text.caption, exact: true }),
      ).toBeVisible();
    } else {
      await expect(page.getByRole('columnheader')).toHaveText(COLUMNS);
      expect(
        await page
          .locator('[data-list-presentation="table"]')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      ).toBe(true);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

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
    await expect(stageFilter(page)).toHaveText(
      messages.candidates.stages.POLYGRAPH,
    );
    await chooseOption(
      page,
      stageFilter(page),
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await page.reload();
    await expect(stageFilter(page)).toHaveText(
      messages.candidates.stages.OFFER,
    );
    await page.goto('/vacancies');
    await page.goBack();
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await expect(stageFilter(page)).toHaveText(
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

  test('sends nothing for a text that is too short, shows no list and says so [D143]', async ({
    page,
    isMobile,
  }) => {
    let searches = 0;
    page.on('request', (request) => {
      if (request.url().includes('/candidates/search')) searches += 1;
    });
    await openHydrated(page, '/candidates');
    await shownNames(page, isMobile);
    await searchBox(page).fill('Ме');
    await expect(page.getByText(text.searchTooShort)).toBeVisible();
    await page.waitForTimeout(600);
    expect(searches).toBe(0);
    await expect(candidateRows(page, isMobile)).toHaveCount(0);
  });

  test('shows the filtered empty state and «Скинути фільтри» restores the list from the first page', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates?stage=OFFER');
    await searchBox(page).fill('яяяяяя');
    await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
    await page.getByRole('button', { name: text.resetFilters }).click();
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
        ...problem(429, 'RATE_LIMITED'),
        headers: { 'retry-after': '30' },
      }),
    );
    await searchBox(page).fill('Мельник');
    await expect(page.getByText(text.rateLimited)).toBeVisible();
    await expect(
      page.getByRole('button', { name: messages.common.retry }),
    ).toBeVisible();
  });

  test('shows an error with retry for a client error and recovers on the same filters [4xx]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    let failing = true;
    await page.route('**/api/v1/candidates?*', (route) =>
      failing
        ? route.fulfill(problem(422, 'VALIDATION_ERROR'))
        : route.fallback(),
    );
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    const retry = page.getByRole('button', { name: messages.common.retry });
    await expect(retry).toBeVisible();
    failing = false;
    await retry.click();
    await expect(page).toHaveURL(/stage=NEW/);
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
  });

  test('closes the view for a client read answered with 404 and asks the server once, without painting rows [denial]', async ({
    page,
  }) => {
    await openHydrated(page, '/candidates');
    let denied = false;
    await page.route('**/api/v1/candidates?*', (route) => {
      if (denied) return route.fallback();
      denied = true;
      return route.fulfill(problem(404, 'NOT_FOUND'));
    });
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    await expect(page.getByText(messages.errors.notFoundTitle)).toBeVisible();
    await expect(searchBox(page)).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('a session that ended while the page was open reloads [401]', async ({
    page,
  }) => {
    await openHydrated(page, '/candidates');
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill(problem(401, 'SESSION_EXPIRED')),
    );
    const reloaded = page.waitForEvent('load');
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    await reloaded;
  });

  test('pages with «Показати ще», appends the next page and a filter change starts again from the first [pager]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    const all = await apiCandidates(page, 'stage=NEW');
    expect(all.length).toBeGreaterThan(1);
    const first = all.slice(0, 1);
    const rest = all.slice(1);
    const cursors: (string | null)[] = [];
    await page.route('**/api/v1/candidates?*', async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      cursors.push(cursor);
      await route.fulfill({
        json: cursor
          ? { items: rest, nextCursor: null }
          : { items: first, nextCursor: 'sealed-test-cursor' },
      });
    });
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    await expect(candidateRows(page, isMobile)).toHaveCount(1);
    await page.getByRole('button', { name: text.loadMore }).click();
    await expect(candidateRows(page, isMobile)).toHaveCount(all.length);
    await expect(page.getByRole('button', { name: text.loadMore })).toHaveCount(
      0,
    );
    expect(cursors).toEqual([null, 'sealed-test-cursor']);
    await chooseOption(
      page,
      stageFilter(page),
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/stage=OFFER/);
    await expect(candidateRows(page, isMobile)).toHaveCount(1);
    expect(cursors.at(-1)).toBeNull();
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
      .poll(async () =>
        expected.length === 0
          ? (await candidateRows(page, isMobile).count()) === 0
          : (await shownNames(page, isMobile)).join('|') ===
            expected.map((item) => item.fullName).join('|'),
      )
      .toBe(true);
  });

  test('works with the keyboard: search, filters and the pool checkbox [keyboard]', async ({
    page,
    browserName,
    isMobile,
  }) => {
    test.skip(browserName !== 'chromium' || isMobile, 'desktop keyboard flow');
    await openHydrated(page, '/candidates');
    await searchBox(page).focus();
    await page.keyboard.press('Tab');
    await expect(stageFilter(page)).toBeFocused();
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

  test('meets WCAG 2.1 AA in both themes: list and filtered empty [UI-05]', async ({
    page,
    isMobile,
  }, testInfo) => {
    test.setTimeout(120_000);
    await forEachTheme(page, async () => {
      await openHydrated(page, '/candidates');
      await expect(candidateRows(page, isMobile).first()).toBeVisible();
      await checkAccessibility(page, testInfo);
      await searchBox(page).fill('яяяяяя');
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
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
      .poll(async () =>
        expected.length === 0
          ? (await candidateRows(page, isMobile).count()) === 0
          : (await shownNames(page, isMobile)).join('|') ===
            expected.map((item) => item.fullName).join('|'),
      )
      .toBe(true);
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
