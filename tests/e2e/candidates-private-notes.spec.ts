import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  candidateName,
  cleanup,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const copy = messages.candidates.notes;
const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';

let seeded: Seeded | null = null;
test.beforeEach(async () => {
  test.setTimeout(120_000);
  await resetRateLimits();
});
test.afterEach(async () => {
  await resetRateLimits();
  await cleanup(seeded);
  seeded = null;
});

async function openNotes(page: Page, candidateId: string) {
  const response = await openHydrated(page, `/candidates/${candidateId}`);
  expect(response?.status()).toBe(200);
  return page.getByRole('region', { name: copy.title, exact: true });
}

test.describe('private notes on the card [CAND-07, D192]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('only the author sees, edits and deletes a note', async ({
    page,
    browser,
  }, testInfo) => {
    seeded = await seedApplication(RECRUITER, candidateName(testInfo, 'own'));
    const block = await openNotes(page, seeded.candidateId);
    await expect(block.getByText(copy.onlyYou)).toBeVisible();
    await expect(block.getByText(copy.empty)).toBeVisible();

    const add = block.getByRole('button', { name: copy.add });
    await add.click();
    const field = block.getByRole('textbox', { name: copy.field });
    await expect(field).toBeFocused();
    await field.fill('Уточнити очікування по грейду.');
    await block.getByRole('button', { name: copy.save }).click();
    await expect(block.getByRole('listitem')).toContainText('по грейду');
    await expect(add).toBeFocused();
    await checkAccessibility(page, testInfo);

    const head = await browser.newContext({
      storageState: sessionFile(HEAD),
      viewport: page.viewportSize(),
    });
    const other = await head.newPage();
    const foreign = await openNotes(other, seeded.candidateId);
    await expect(foreign.getByText(copy.empty)).toBeVisible();
    await expect(foreign.getByText('по грейду')).toHaveCount(0);
    await head.close();

    await page.reload();
    const menu = block.getByRole('button', { name: copy.menu, exact: true });
    await menu.click();
    await page.getByRole('menuitem', { name: copy.edit }).click();
    await expect(field).toBeFocused();
    await field.fill('Грейд уточнено.');
    await block.getByRole('button', { name: copy.save }).click();
    await expect(block.getByRole('listitem')).toContainText('Грейд уточнено.');
    await expect(menu).toBeFocused();

    await menu.click();
    await page.getByRole('menuitem', { name: copy.delete }).click();
    const dialog = page.getByRole('alertdialog', { name: copy.deleteTitle });
    await expect(dialog.getByText(copy.deleteBody)).toBeVisible();
    await checkAccessibility(page, testInfo);
    await dialog.getByRole('button', { name: copy.delete }).click();
    await expect(dialog).toBeHidden();
    await expect(block.getByText(copy.empty)).toBeVisible();
  });
});
