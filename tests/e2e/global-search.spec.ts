import { expect, test, type Request } from '@playwright/test';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import {
  openPalette,
  palette,
  paletteInput,
  searchFor,
  searchTrigger,
  text,
} from '../support/global-search';
import { openHydrated } from '../support/hydration';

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
    await expect(palette(page).getByText(text.empty)).toBeVisible();
    await expect(palette(page).getByRole('option')).toHaveCount(0);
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

  test('the shortcut is ignored while another dialog is open', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a hardware keyboard shortcut');
    await openHydrated(page, '/candidates');
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.id = 'foreign-dialog';
      document.body.append(dialog);
    });
    await page.keyboard.press('Control+KeyK');
    await expect(palette(page)).toHaveCount(0);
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
