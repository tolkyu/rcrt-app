import type { Page } from '@playwright/test';

export async function blockChunksContaining(page: Page, marker: string) {
  const blocked: string[] = [];
  await page.route('**/_next/static/chunks/**', async (route) => {
    try {
      const response = await route.fetch();
      if ((await response.text()).includes(marker)) {
        blocked.push(route.request().url());
        await route.abort('failed');
        return;
      }
      await route.fulfill({ response });
    } catch (error) {
      // Context teardown disposes fetched bodies before its pages finish closing.
      if (!page.isClosed() && !page.context().isClosed()) throw error;
    }
  });
  return blocked;
}

/**
 * Fails every script chunk that carries zod, the way a dropped connection would. Matching on content keeps the
 * helper independent of the hashed chunk names, and installing it before navigation beats the idle warm-up.
 * Returns the URLs that were refused.
 */
export const blockValidationChunks = (page: Page) =>
  blockChunksContaining(page, 'ZodError');
