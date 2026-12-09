import { expect, type Locator, type Page } from '@playwright/test';
import type {
  CandidateFilterOptions,
  CandidateListItem,
  CandidatePage,
} from '../../lib/schemas/candidate';
import messages from '../../messages/uk.json' with { type: 'json' };
import { chooseOption } from './select';

export const text = messages.candidates.list;

export async function apiCandidates(
  page: Page,
  query = '',
): Promise<CandidateListItem[]> {
  const items: CandidateListItem[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams(query);
    if (cursor) params.set('cursor', cursor);
    const response = await page.request.get(`/api/v1/candidates?${params}`);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as CandidatePage;
    items.push(...body.items);
    cursor = body.nextCursor;
  } while (cursor);
  return items;
}

export async function apiFilterOptions(
  page: Page,
): Promise<CandidateFilterOptions> {
  const response = await page.request.get('/api/v1/candidates/filter-options');
  expect(response.status()).toBe(200);
  return (await response.json()) as CandidateFilterOptions;
}

export const candidateRows = (page: Page, isMobile: boolean): Locator =>
  isMobile
    ? page
        .getByRole('list', { name: text.caption, exact: true })
        .locator(':scope > li')
    : page
        .getByRole('table', { name: text.caption, exact: true })
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader') });

export const searchBox = (page: Page) =>
  page.getByRole('searchbox', { name: text.searchLabel, exact: true });
export const resultsRegion = (page: Page) =>
  page.getByRole('region', { name: text.resultsLabel, exact: true });
export const filterBox = (scope: Page | Locator, label: string) =>
  scope.getByLabel(label, { exact: true });
export const filtersButton = (page: Page) =>
  page.getByRole('button', {
    name: new RegExp(String.raw`^${text.filtersButton}( \(\d+\))?$`),
  });
export const loadFailedAlert = (page: Page) =>
  page.getByRole('alert').filter({ hasText: text.loadFailed });
export const optionsFailedAlert = (page: Page) =>
  page.getByRole('alert').filter({ hasText: text.optionsFailed.title });
export const filterSheet = (page: Page) =>
  page.getByRole('dialog', { name: text.filtersSheet.title, exact: true });

export async function chooseFilter(
  page: Page,
  isMobile: boolean,
  label: string,
  option: string,
) {
  if (!isMobile) {
    await chooseOption(page, filterBox(page, label), option);
    return;
  }
  await filtersButton(page).click();
  const sheet = filterSheet(page);
  await chooseOption(page, filterBox(sheet, label), option);
  await sheet
    .getByRole('button', { name: text.filtersSheet.apply, exact: true })
    .click();
  await expect(sheet).toBeHidden();
}

export async function setPoolOnly(page: Page, isMobile: boolean, on: boolean) {
  if (!isMobile) {
    const box = page.getByLabel(text.filterPool);
    await (on ? box.check() : box.uncheck());
    return;
  }
  await filtersButton(page).click();
  const sheet = filterSheet(page);
  const box = sheet.getByLabel(text.filterPool);
  await (on ? box.check() : box.uncheck());
  await sheet
    .getByRole('button', { name: text.filtersSheet.apply, exact: true })
    .click();
  await expect(sheet).toBeHidden();
}

export async function expectFilter(
  page: Page,
  isMobile: boolean,
  label: string,
  option: string,
) {
  if (!isMobile) {
    await expect(filterBox(page, label)).toHaveText(option);
    return;
  }
  await filtersButton(page).click();
  const sheet = filterSheet(page);
  await expect(filterBox(sheet, label)).toHaveText(option);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

export const TOO_SHORT_HINT =
  'Введіть щонайменше 3 символи, для телефону — 5 цифр.';

export async function shownNames(page: Page, isMobile: boolean) {
  const rows = candidateRows(page, isMobile);
  await expect(rows.first()).toBeVisible();
  return rows.evaluateAll((elements) =>
    elements.map(
      (element) =>
        element
          .querySelector('[data-slot="candidate-name"]')
          ?.textContent?.trim() ?? '',
    ),
  );
}

export const problem = (status: number, code: string) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ code }),
});

export function candidateListRequests(page: Page) {
  const seen: { method: string; path: string }[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/v1/candidates'))
      seen.push({ method: request.method(), path: url.pathname });
  });
  return seen;
}
