import { expect, test, type Request } from '@playwright/test';
import { checkAccessibility } from '../support/accessibility';
import { searchBox } from '../support/candidate-list';
import { sessionFile } from '../support/e2e-session';
import {
  holdPaletteChunk,
  loadFailed,
  openPalette,
  palette,
  paletteInput,
  searchFor,
  searchTrigger,
  text,
} from '../support/global-search';
import { openHydrated, waitForHydration } from '../support/hydration';

const CANDIDATE = 'Ігор Бондаренко';

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test.describe('head.recruiter.gambling@demo', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('finds a candidate, moves with the arrows and opens the card with Enter [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'бондаренко');
    const option = palette(page).getByRole('option', { name: CANDIDATE });
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(paletteInput(page)).toHaveAttribute(
      'aria-activedescendant',
      (await option.getAttribute('id'))!,
    );
    await checkAccessibility(page, testInfo);
    await paletteInput(page).press('ArrowDown');
    await paletteInput(page).press('ArrowUp');
    await paletteInput(page).press('Enter');
    await expect(page).toHaveURL(/\/candidates\/[0-9a-f-]{36}$/);
    await expect(palette(page)).toBeHidden();
  });

  test('a click on a result opens the candidate without the query in the address [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, '+38 000 000 0001');
    await palette(page).getByRole('option', { name: CANDIDATE }).click();
    await expect(page).toHaveURL(/\/candidates\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toContain('app=');
    expect(page.url()).not.toContain('0001');
  });

  test('the text travels only in a POST body and nothing is sent below 3 characters [D143, ADR-021 decision 14]', async ({
    page,
    isMobile,
  }) => {
    const requests: Request[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/search')) requests.push(request);
    });
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await expect(palette(page).getByText(text.hint)).toBeVisible();
    await searchFor(page, 'бо');
    await expect(palette(page).getByText(text.hint)).toBeVisible();
    await page.waitForTimeout(600);
    expect(requests).toHaveLength(0);
    await searchFor(page, '0001');
    await expect(palette(page).getByText(text.hint)).toBeVisible();
    await page.waitForTimeout(600);
    expect(requests).toHaveLength(0);
    await searchFor(page, 'бондаренко');
    await expect(
      palette(page).getByRole('option', { name: CANDIDATE }),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]!.method()).toBe('POST');
    expect(new URL(requests[0]!.url()).search).toBe('');
    expect(requests[0]!.postDataJSON()).toEqual({ q: 'бондаренко' });
  });

  test('finds vacancies by title and by number, grouped under their own heading [STORY-UI-03-1, D81]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'Медіабаєр');
    const group = palette(page).getByRole('group', {
      name: text.vacancies,
      exact: true,
    });
    await expect(group.getByRole('option').first()).toBeVisible();
    await expect(
      palette(page).getByRole('group', { name: text.candidates }),
    ).toHaveCount(0);
    const number = (await group.getByRole('option').first().innerText()).match(
      /V-\d{4,}/,
    )![0];
    await searchFor(page, number);
    await expect(group.getByRole('option')).toHaveCount(1);
    await group.getByRole('option').click();
    await expect(page).toHaveURL(/\/vacancies\/[0-9a-f-]{36}/);
  });

  test('a miss says «Нічого не знайдено» [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'цццццццц');
    await expect(
      palette(page).getByRole('status').getByText(text.empty),
    ).toBeVisible();
    await expect(palette(page).getByRole('option')).toHaveCount(0);
  });

  test('the hint and the loading text are announced in the status region [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await expect(
      palette(page).getByRole('status').getByText(text.hint),
    ).toBeVisible();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/search', async (route) => {
      await held;
      await route.fallback().catch(() => undefined);
    });
    await searchFor(page, 'бондаренко');
    await expect(
      palette(page).getByRole('status').getByText(text.loading),
    ).toBeVisible();
    release();
    await expect(
      palette(page).getByRole('option', { name: CANDIDATE }),
    ).toBeVisible();
  });

  test('a newer query aborts the older request and its late answer never shows [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    const failures: string[] = [];
    page.on('requestfailed', (request) => {
      if (request.url().includes('/api/v1/search'))
        failures.push(request.failure()?.errorText ?? '');
    });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/search', async (route) => {
      if (route.request().postDataJSON()?.q === 'бондаренко') {
        await held;
        await route.fallback().catch(() => undefined);
        return;
      }
      await route.fallback();
    });
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    const first = page.waitForRequest(
      (request) =>
        request.url().includes('/api/v1/search') &&
        request.postDataJSON()?.q === 'бондаренко',
    );
    await searchFor(page, 'бондаренко');
    await first;
    await searchFor(page, 'Медіабаєр');
    await expect(
      palette(page).getByRole('group', { name: text.vacancies }),
    ).toBeVisible();
    await expect.poll(() => failures).toContain('net::ERR_ABORTED');
    release();
    await page.waitForTimeout(500);
    await expect(
      palette(page).getByRole('group', { name: text.candidates }),
    ).toHaveCount(0);
    await expect(
      palette(page).getByRole('group', { name: text.vacancies }),
    ).toBeVisible();
  });

  test('429 and a network failure give an inline retry and the palette stays usable [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await page.route('**/api/v1/search', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/problem+json',
        headers: { 'Retry-After': '30' },
        body: JSON.stringify({
          type: 'about:blank',
          title: 'Too Many Requests',
          status: 429,
          code: 'RATE_LIMITED',
        }),
      }),
    );
    await searchFor(page, 'бондаренко');
    await expect(palette(page).getByText(text.rateLimited)).toBeVisible();
    await page.unroute('**/api/v1/search');
    await page.route('**/api/v1/search', (route) => route.abort('failed'));
    await palette(page)
      .getByRole('button', { name: text.retry, exact: true })
      .click();
    await expect(palette(page).getByText(text.error)).toBeVisible();
    await page.unroute('**/api/v1/search');
    await palette(page)
      .getByRole('button', { name: text.retry, exact: true })
      .click();
    await expect(
      palette(page).getByRole('option', { name: CANDIDATE }),
    ).toBeVisible();
    await expect(paletteInput(page)).toBeEnabled();
  });

  test('a blocked palette chunk shows pending on the trigger, then a non-modal failure with reload [STORY-UI-03-1, PERF-04]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await openHydrated(page, '/candidates');
    const chunk = await holdPaletteChunk(page);
    const trigger = searchTrigger(page);
    const header = page.getByRole('banner');
    const headerBox = (await header.boundingBox())!;
    const triggerBox = await trigger.boundingBox();
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByText(text.loading, { exact: true })).toBeAttached();
    expect(await trigger.boundingBox()).toEqual(triggerBox);
    expect(await header.boundingBox()).toEqual(headerBox);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    chunk.fail();
    const failure = loadFailed(page);
    await expect(failure.getByRole('alert')).toHaveText(text.error);
    await expect(trigger).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await failure.boundingBox())!.y).toBeGreaterThanOrEqual(
      headerBox.y + headerBox.height,
    );
    await checkAccessibility(page, testInfo);
    await chunk.restore();
    await Promise.all([
      page.waitForEvent('load'),
      failure.getByRole('button', { name: text.reload, exact: true }).click(),
    ]);
    await waitForHydration(page);
    await expect(failure).toHaveCount(0);
    await openPalette(page, isMobile);
  });

  test('Escape closes the palette and focus returns to the opener [STORY-UI-03-1]', async ({
    page,
  }) => {
    await openHydrated(page, '/candidates');
    await searchTrigger(page).click();
    await expect(paletteInput(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(searchTrigger(page)).toBeFocused();
  });

  test('Ctrl+K opens it from any page and Cmd+K does the same [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a hardware keyboard shortcut');
    await openHydrated(page, '/vacancies');
    await page.keyboard.press('Meta+KeyK');
    await expect(paletteInput(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await page.keyboard.press('Control+KeyK');
    await expect(paletteInput(page)).toBeFocused();
    await expect(palette(page)).toHaveCount(1);
  });

  test('the shortcut is ignored only while a modal dialog is open [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a hardware keyboard shortcut');
    await openHydrated(page, '/candidates');
    const addForeign = (attributes: Record<string, string>) =>
      page.evaluate((attrs) => {
        const element = document.createElement('div');
        element.id = 'foreign-layer';
        for (const [name, value] of Object.entries(attrs))
          element.setAttribute(name, value);
        document.body.append(element);
      }, attributes);
    const removeForeign = () =>
      page.evaluate(() => document.getElementById('foreign-layer')?.remove());
    const modals: Record<string, string>[] = [
      { role: 'alertdialog' },
      { role: 'dialog', 'aria-modal': 'true' },
      { 'data-slot': 'sheet-content' },
    ];
    for (const modal of modals) {
      await addForeign(modal);
      await page.keyboard.press('Control+KeyK');
      await expect(palette(page)).toHaveCount(0);
      await removeForeign();
    }
    await addForeign({ role: 'dialog' });
    await page.keyboard.press('Control+KeyK');
    await expect(paletteInput(page)).toBeFocused();
  });

  test('Cmd+K moves focus into the palette, Tab stays inside it and Escape returns focus to the opener [STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a hardware keyboard shortcut');
    await openHydrated(page, '/candidates');
    const opener = searchBox(page);
    await opener.focus();
    await page.keyboard.press('Meta+KeyK');
    await expect(paletteInput(page)).toBeFocused();
    await searchFor(page, 'бондаренко');
    await expect(
      palette(page).getByRole('option', { name: CANDIDATE }),
    ).toBeVisible();
    const inside = () =>
      palette(page).evaluate((element) =>
        element.contains(document.activeElement),
      );
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press(step % 2 ? 'Shift+Tab' : 'Tab');
      expect(await inside()).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(opener).toBeFocused();
  });
});

test.describe('vasyl.tl@demo', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('a Team Lead finds a candidate by name but gets nothing by phone [D20, STORY-UI-03-1]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'бондаренко');
    await expect(
      palette(page).getByRole('option', { name: CANDIDATE }),
    ).toBeVisible();
    await searchFor(page, '380000000001');
    await expect(palette(page).getByText(text.empty)).toBeVisible();
    await expect(palette(page).getByRole('option')).toHaveCount(0);
  });
});

test.describe('finance@demo', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('Finance has no search field and Ctrl+K does nothing [D41]', async ({
    page,
    isMobile,
  }) => {
    await openHydrated(page, '/profile');
    await expect(searchTrigger(page)).toHaveCount(0);
    if (!isMobile) {
      await page.keyboard.press('Control+KeyK');
      await expect(palette(page)).toHaveCount(0);
    }
  });
});
