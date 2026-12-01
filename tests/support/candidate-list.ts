import { expect, type Locator, type Page } from '@playwright/test';
import type {
  CandidateFilterOptions,
  CandidateListItem,
  CandidatePage,
} from '../../lib/schemas/candidate';
import messages from '../../messages/uk.json' with { type: 'json' };

export const text = messages.candidates.list;

/** Every page of the API list for the signed-in user: the ground truth the screen is compared with. */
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

/** Table rows from md, cards below; the nested chip lists are not rows, so only direct children count. */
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

/** Names shown by the screen, in order; the name is the first line of the identity block. */
export async function shownNames(page: Page, isMobile: boolean) {
  const rows = candidateRows(page, isMobile);
  await expect(rows.first()).toBeVisible();
  const names = await rows.evaluateAll((elements) =>
    elements.map(
      (element) =>
        element
          .querySelector('[data-slot="candidate-name"]')
          ?.textContent?.trim() ?? '',
    ),
  );
  return names;
}
