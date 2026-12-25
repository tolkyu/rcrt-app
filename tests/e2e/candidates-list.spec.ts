import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  apiCandidates,
  apiFilterOptions,
  candidateListRequests,
  candidateRows,
  chooseFilter,
  expectFilter,
  filterBox,
  filterSheet,
  filtersButton,
  loadFailedAlert,
  optionsFailedAlert,
  problem,
  resultsRegion,
  searchBox,
  setPoolOnly,
  shownNames,
  text,
  TOO_SHORT_HINT,
} from '../support/candidate-list';
import {
  E2E_ORIGIN,
  mfaPendingSessionFile,
  sessionFile,
  type E2EUser,
} from '../support/e2e-session';
import { openHydrated, waitForHydration } from '../support/hydration';
import { optionsOf } from '../support/select';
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

const POOL_READERS = READERS.filter(({ pool }) => pool);

for (const { user } of POOL_READERS) {
  test.describe(`${user} talent pool`, () => {
    test.use({ storageState: sessionFile(user) });

    test('«Лише резерв» shows exactly the pool rows of the API rule, keeps them in the URL and restores the list when cleared [STORY-CAND-03-2]', async ({
      page,
      isMobile,
    }) => {
      await openHydrated(page, '/candidates');
      const everyone = await shownNames(page, isMobile);
      const pool = await apiCandidates(page, 'poolOnly=true');
      expect(pool.length).toBeGreaterThan(0);
      expect(pool.every((item) => item.status === 'POOL')).toBe(true);
      expect(pool.length).toBeLessThan(everyone.length);

      await setPoolOnly(page, isMobile, true);
      await expect(page).toHaveURL(/[?&]pool=1(&|$)/);
      await expect
        .poll(() => candidateRows(page, isMobile).count())
        .toBe(pool.length);
      expect(await shownNames(page, isMobile)).toEqual(
        pool.map((item) => item.fullName),
      );
      await expect(
        candidateRows(page, isMobile).filter({
          has: page.locator('[data-slot="badge"]', {
            hasText: text.badge.pool,
          }),
        }),
      ).toHaveCount(pool.length);

      await setPoolOnly(page, isMobile, false);
      await expect(page).not.toHaveURL(/pool=1/);
      await expect
        .poll(() => candidateRows(page, isMobile).count())
        .toBe(everyone.length);
    });

    test('a shared link with pool=1 opens the pool and a filter with no match says so [STORY-CAND-03-2]', async ({
      page,
      isMobile,
    }) => {
      await openHydrated(page, '/candidates?pool=1');
      const pool = await apiCandidates(page, 'poolOnly=true');
      expect(await shownNames(page, isMobile)).toEqual(
        pool.map((item) => item.fullName),
      );
      await openHydrated(page, '/candidates?pool=1&stage=OFFER');
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
      await expect(candidateRows(page, isMobile)).toHaveCount(0);
    });
  });
}

test.describe('recruiter1.gambling@demo talent pool', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('lists only his own pool candidates and none of another recruiter [STORY-CAND-03-2, negative]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates?pool=1');
    const names = await shownNames(page, isMobile);
    expect(names).toContain('Катерина Бойко');
    expect(names).not.toContain('Владислав Гончар');
    expect(names).not.toContain('Микита Журавель');
  });
});

test.describe('head.recruiter.gambling@demo talent pool', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('lists the pool of his vertical, owned by several recruiters [STORY-CAND-03-2]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates?pool=1');
    const names = await shownNames(page, isMobile);
    expect(names).toEqual(
      expect.arrayContaining(['Катерина Бойко', 'Владислав Гончар']),
    );
    expect(names).not.toContain('Микита Журавель');
  });
});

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
    await expectFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.POLYGRAPH,
    );
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await page.reload();
    await expectFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    await page.goto('/vacancies');
    await page.goBack();
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await expectFilter(
      page,
      isMobile,
      text.filterStage,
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
    await expect(page.getByText(TOO_SHORT_HINT)).toBeVisible();
    await expect(page.getByText(text.searchBlocked.title)).toBeVisible();
    await expect(page.getByText(text.searchBlocked.tooShort)).toBeVisible();
    await page.waitForTimeout(600);
    expect(searches).toBe(0);
    await expect(candidateRows(page, isMobile)).toHaveCount(0);
    await expect(page.getByText(/^Показано/)).toHaveCount(0);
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
    await expect(page.getByText(text.rateLimited.title)).toBeVisible();
    await expect(page.getByText(text.rateLimited.description)).toBeVisible();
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
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.NEW,
    );
    const retry = page.getByRole('button', { name: messages.common.retry });
    await expect(loadFailedAlert(page)).toBeVisible();
    await expect(retry).toBeVisible();
    if (!isMobile)
      await expect(filterBox(page, text.filterVertical)).toHaveCount(1);
    await expect(searchBox(page)).toBeVisible();
    failing = false;
    await retry.click();
    await expect(page).toHaveURL(/stage=NEW/);
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
  });

  test('shows a retry when the filter options cannot be loaded and keeps the toolbar steady [options failure]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await shownNames(page, isMobile);
    let failing = true;
    await page.route('**/api/v1/candidates/filter-options', (route) =>
      failing
        ? route.fulfill(problem(422, 'VALIDATION_ERROR'))
        : route.fallback(),
    );
    await searchBox(page).fill('Мельник');
    const retry = page.getByRole('button', { name: messages.common.retry });
    await expect(optionsFailedAlert(page)).toBeVisible();
    await expect(retry).toBeVisible();
    if (!isMobile) {
      for (const label of [
        text.filterStage,
        text.filterVacancy,
        text.filterOwner,
        text.filterVertical,
        text.filterSource,
      ])
        await expect(filterBox(page, label)).toHaveCount(1);
    }
    failing = false;
    await retry.click();
    await expect(optionsFailedAlert(page)).toHaveCount(0);
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
  });

  test('closes the view for a client read answered with 404 and asks the server once, without painting rows [denial]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    let denied = false;
    await page.route('**/api/v1/candidates?*', (route) => {
      if (denied) return route.fallback();
      denied = true;
      return route.fulfill(problem(404, 'NOT_FOUND'));
    });
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.NEW,
    );
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: messages.states.toStart, exact: true }),
    ).toHaveAttribute('href', '/');
    await expect(searchBox(page)).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('a session that ended while the page was open reloads [401]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill(problem(401, 'SESSION_EXPIRED')),
    );
    const reloaded = page.waitForEvent('load');
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.NEW,
    );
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
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.NEW,
    );
    await expect(candidateRows(page, isMobile)).toHaveCount(1);
    await page.getByRole('button', { name: text.loadMore }).click();
    await expect(candidateRows(page, isMobile)).toHaveCount(all.length);
    await expect(page.getByRole('button', { name: text.loadMore })).toHaveCount(
      0,
    );
    expect(cursors).toEqual([null, 'sealed-test-cursor']);
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/stage=OFFER/);
    await expect(candidateRows(page, isMobile)).toHaveCount(1);
    expect(cursors.at(-1)).toBeNull();
  });

  test('windows a list longer than 100 rows after its on-demand chunk loads [PERF-02, PERF-04]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    const [sample] = await apiCandidates(page, 'stage=NEW');
    const items = Array.from({ length: 150 }, (_, index) => ({
      ...sample!,
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    }));
    await page.route('**/api/v1/candidates?*', async (route) => {
      const from = Number(
        new URL(route.request().url()).searchParams.get('cursor') ?? 0,
      );
      await route.fulfill({
        json: {
          items: items.slice(from, from + 50),
          nextCursor: from + 50 < items.length ? String(from + 50) : null,
        },
      });
    });
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.NEW,
    );
    const rows = candidateRows(page, isMobile);
    await expect(rows).toHaveCount(50);
    await page.getByRole('button', { name: text.loadMore }).click();
    await expect(rows).toHaveCount(100);
    await page.getByRole('button', { name: text.loadMore }).click();
    await expect(page.getByRole('button', { name: text.loadMore })).toHaveCount(
      0,
    );
    await expect.poll(() => rows.count()).toBeLessThan(items.length);
    expect(await rows.count()).toBeGreaterThan(0);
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
    await chooseFilter(page, isMobile, text.filterVertical, crypto?.name ?? '');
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
    await expect(filterBox(page, text.filterStage)).toBeFocused();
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

  test('lays the search and every filter out in one toolbar on a desktop, with the same controls in a sheet on a phone [toolbar, sheet]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await shownNames(page, isMobile);
    const labels = [
      text.filterStage,
      text.filterVacancy,
      text.filterOwner,
      text.filterVertical,
      text.filterSource,
    ];
    if (!isMobile) {
      await expect(filtersButton(page)).toBeHidden();
      const tops = await Promise.all(
        [searchBox(page), ...labels.map((label) => filterBox(page, label))].map(
          async (field) => (await field.boundingBox())?.y ?? -1,
        ),
      );
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
      const resultsTop = (await resultsRegion(page).boundingBox())?.y ?? -1;
      const toolbar = page.getByRole('region', {
        name: text.filtersLabel,
        exact: true,
      });
      const toolbarHeight = (await toolbar.boundingBox())?.height ?? -1;
      await chooseFilter(
        page,
        isMobile,
        text.filterStage,
        messages.candidates.stages.OFFER,
      );
      await chooseFilter(
        page,
        isMobile,
        text.filterSource,
        messages.candidates.sources.LINKEDIN,
      );
      await page.getByLabel(text.filterPool).check();
      const reset = page.getByRole('button', { name: text.resetFilters });
      await expect(reset).toBeVisible();
      const resetBox = (await reset.boundingBox())!;
      const stageBox = (await filterBox(page, text.filterStage).boundingBox())!;
      expect((await searchBox(page).boundingBox())?.y).toBeCloseTo(tops[0]!, 0);
      expect(resetBox.y).toBeGreaterThanOrEqual(tops[0]! - 1);
      expect(resetBox.y + resetBox.height).toBeLessThanOrEqual(
        stageBox.y + stageBox.height + 1,
      );
      expect(resetBox.x).toBeGreaterThan(stageBox.x);
      expect((await toolbar.boundingBox())?.height).toBeCloseTo(
        toolbarHeight,
        0,
      );
      expect((await resultsRegion(page).boundingBox())?.y).toBeCloseTo(
        resultsTop,
        0,
      );
      return;
    }
    for (const label of labels)
      await expect(filterBox(page, label)).toBeHidden();
    const button = filtersButton(page);
    await button.click();
    const sheet = filterSheet(page);
    await expect(sheet).toBeVisible();
    for (const label of labels)
      await expect(filterBox(sheet, label)).toBeVisible();
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Tab');
      expect(
        await sheet.evaluate((element) =>
          element.contains(document.activeElement),
        ),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(button).toBeFocused();
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/stage=OFFER/);
    await expect(
      page.getByRole('button', { name: `${text.filtersButton} (1)` }),
    ).toBeVisible();
  });

  test('opens the card from a row or a card through the name link and Back keeps the filters [CAND-04-1, CAND-04-2, D141]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await chooseFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    await expect(page).toHaveURL(/stage=OFFER/);
    const rows = candidateRows(page, isMobile);
    await expect(rows.first()).toBeVisible();
    const link = rows.first().getByRole('link');
    await expect(link).toHaveCount(1);
    const name = ((await link.textContent()) ?? '').trim();
    const href = (await link.getAttribute('href')) ?? '';
    expect(href).toMatch(/^\/candidates\/[0-9a-f-]{36}\?stage=OFFER$/);
    expect(await link.getAttribute('target')).toBeNull();
    const opened = (url: URL) => `${url.pathname}${url.search}` === href;

    await link.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(opened);
    await expect(
      page.getByRole('heading', { level: 1, name, exact: true }),
    ).toBeVisible();
    const back = page.getByRole('link', {
      name: messages.candidates.card.back,
      exact: true,
    });
    await expect(back).toHaveAttribute('href', '/candidates?stage=OFFER');
    await back.click();
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await waitForHydration(page);
    await expectFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );

    await rows.first().click({ position: { x: 8, y: 8 } });
    await page.waitForURL(opened);
    await page.goBack();
    await expect(page).toHaveURL(/\/candidates\?stage=OFFER$/);
    await waitForHydration(page);
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
    await expectFilter(
      page,
      isMobile,
      text.filterStage,
      messages.candidates.stages.OFFER,
    );
    expect(await page.getByRole('link', { name }).count()).toBe(1);
  });

  test('opens the card in a new tab with a modified click on a desktop row [CAND-04-2]', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a modified click needs a pointer');
    await openHydrated(page, '/candidates');
    const link = candidateRows(page, false).first().getByRole('link');
    const href = (await link.getAttribute('href')) ?? '';
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      link.click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await popup.waitForURL((url) => url.pathname === href);
    await expect(
      popup.getByRole('link', {
        name: messages.candidates.card.back,
        exact: true,
      }),
    ).toHaveAttribute('href', '/candidates');
    await popup.close();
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
    await chooseFilter(page, isMobile, text.filterVertical, chosen?.name ?? '');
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
