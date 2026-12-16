import type { Locator, Page } from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };

const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

export const moreActions = (page: Page) =>
  page.getByRole('button', {
    name: messages.candidates.actions.more,
    exact: true,
  });

export const collapsedActionTarget = (page: Page, name: string): Locator =>
  onPhone(page)
    ? moreActions(page)
    : page.getByRole('button', { name, exact: true });

export async function openCollapsedAction(page: Page, name: string) {
  if (!onPhone(page))
    return page.getByRole('button', { name, exact: true }).click();
  await moreActions(page).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}
