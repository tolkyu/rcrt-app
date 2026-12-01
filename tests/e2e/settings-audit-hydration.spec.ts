import { expect, test, type Route } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';

const t = messages.settings.audit;

test.use({ storageState: sessionFile('admin@demo') });

test('a direct custom-period URL keeps the date form disabled until it hydrates, then accepts dates [self-check: lazy code]', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const handler = async (route: Route) => {
    await gate;
    await route.continue().catch(() => undefined);
  };
  const matcher = '**/_next/static/chunks/**';
  await page.route(matcher, handler);
  try {
    await page.goto(
      '/settings/audit?period=custom&from=2026-11-01&to=2026-11-10',
      { waitUntil: 'commit' },
    );
    const from = page.getByLabel(t.filters.from, { exact: true });
    const to = page.getByLabel(t.filters.to, { exact: true });
    await expect(from).toBeVisible();
    await expect(from).toBeDisabled();
    await expect(to).toBeDisabled();
    await expect(
      page.getByRole('button', { name: t.filters.apply, exact: true }),
    ).toBeDisabled();
    release();
    await expect(from).toBeEnabled();
    await from.fill('2026-10-30');
    await to.fill('2026-10-30');
    const applied = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/v1/audit' &&
        url.searchParams.get('from') === '2026-10-30' &&
        url.searchParams.get('to') === '2026-10-30'
      );
    });
    await page
      .getByRole('button', { name: t.filters.apply, exact: true })
      .click();
    expect((await applied).status()).toBe(200);
    await expect(from).toHaveValue('2026-10-30');
  } finally {
    release();
    await page.unroute(matcher, handler);
  }
});
