import { expect, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };

export const text = messages.shell.search;

export const searchTrigger = (page: Page) =>
  page.getByRole('button', { name: text.open, exact: true });
export const palette = (page: Page) =>
  page.locator('[data-slot="search-palette"]');
export const paletteInput = (page: Page) =>
  page.getByRole('combobox', { name: text.inputLabel, exact: true });

export async function openPalette(page: Page, isMobile: boolean) {
  if (isMobile) await searchTrigger(page).click();
  else await page.keyboard.press('Control+KeyK');
  await expect(paletteInput(page)).toBeFocused();
}

export async function searchFor(page: Page, query: string) {
  await paletteInput(page).fill(query);
}
