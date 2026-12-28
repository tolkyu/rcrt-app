import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import type { OfferTemplate } from '../../lib/schemas/offer-template';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { settleRendering } from './screens';

test.use({ storageState: sessionFile('admin@demo') });
test.describe.configure({ mode: 'serial' });

const t = messages.settings.offerTemplate;
const PAGE = '/settings/offer-template';
const API = '/api/v1/settings/offer-template';

async function removeTemplate() {
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url || !/^(127\.0\.0\.1|localhost)$/.test(new URL(url).hostname))
    throw new Error('The template reset needs a local DATABASE_MIGRATION_URL');
  const sql = postgres(url, { max: 1 });
  try {
    await sql`delete from app.offer_template`;
  } finally {
    await sql.end();
  }
}

test.beforeEach(removeTemplate);
test.afterAll(removeTemplate);
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const text = (page: Page) => page.locator('#offer-template-body');
const company = (page: Page) =>
  page.getByRole('textbox', { name: new RegExp(`^${t.companyName}`) });
const signer = (page: Page) =>
  page.getByRole('textbox', { name: new RegExp(`^${t.signerTitle}`) });
const save = (page: Page) => page.getByRole('button', { name: t.save });
const insert = (page: Page) =>
  page.getByRole('button', { name: t.insertField });

async function capture(page: Page, project: string, name: string) {
  const viewport = project.endsWith('mobile') ? '390x844' : '1440x900';
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await settleRendering(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `.cache/a2-screens/${name}-${viewport}-${theme}.png`,
    });
  }
}

async function stored(page: Page) {
  const response = await page.request.get(API);
  return (await response.json()) as OfferTemplate | null;
}

test('Admin saves the approved letter, inserts a field and opens the preview [OFFER-02]', async ({
  page,
}, testInfo) => {
  await openHydrated(page, PAGE);
  await expect(page.getByText(t.empty)).toBeVisible();
  await expect(text(page)).toContainText('Пропозиція про роботу');
  await expect(signer(page)).toHaveValue('Керівник HR');
  await expect(company(page)).toHaveValue('');
  await expect(insert(page)).toBeEnabled();
  expect(await stored(page)).toBeNull();
  await checkAccessibility(page, testInfo);
  await capture(page, testInfo.project.name, 'empty');

  await save(page).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText(messages.vacancies.contentEdit.saved),
  ).toBeVisible();
  await expect(page.getByText(t.empty)).toHaveCount(0);
  expect(await stored(page)).toMatchObject({
    version: 1,
    companyName: '',
    signerTitle: 'Керівник HR',
  });

  await openHydrated(page, PAGE);
  await expect(insert(page)).toBeEnabled();
  await expect(save(page)).toBeDisabled();
  await insert(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem')).toHaveCount(14);
  await capture(page, testInfo.project.name, 'fields');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(text(page)).toBeFocused();
  await expect(save(page)).toBeEnabled();
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await stored(page))?.version).toBe(2);
  await expect(save(page)).toBeDisabled();

  const popup = page.waitForEvent('popup');
  const pdf = page.waitForResponse(`**${API}/preview`);
  await page.getByRole('button', { name: t.preview }).click();
  const response = await pdf;
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/pdf');
  await popup;
  await expect(page.getByText(t.previewFailed)).toHaveCount(0);
  await capture(page, testInfo.project.name, 'saved');
});

test('a second Admin save keeps the typed text and leaving asks first [OFFER-02]', async ({
  page,
}, testInfo) => {
  await openHydrated(page, PAGE);
  await expect(insert(page)).toBeEnabled();
  await save(page).click();
  await expect.poll(async () => (await stored(page))?.version).toBe(1);
  const current = (await stored(page))!;

  await company(page).fill('Моя назва');
  const other = await page.request.put(API, {
    headers: { ...MUTATION_HEADERS, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      expectedVersion: current.version,
      body: current.body,
      companyName: 'Чужа назва',
      signerTitle: current.signerTitle,
    },
  });
  expect(other.status(), await other.text()).toBe(200);

  await save(page).click();
  const conflict = page.getByRole('alert').filter({ hasText: t.conflict });
  await expect(conflict).toBeVisible();
  await expect(company(page)).toHaveValue('Моя назва');
  await checkAccessibility(page, testInfo);
  await capture(page, testInfo.project.name, 'conflict');

  await page
    .getByRole('navigation', { name: messages.settings.nav.label })
    .getByRole('link', { name: messages.settings.nav.verticals })
    .click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(messages.common.leaveTitle);
  await dialog.getByRole('button', { name: messages.common.leaveStay }).click();
  await expect(company(page)).toHaveValue('Моя назва');
});

test('field errors sit on their fields and the first one gets the focus [OFFER-02]', async ({
  page,
}, testInfo) => {
  await openHydrated(page, PAGE);
  await expect(insert(page)).toBeEnabled();
  await text(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('{{оклад}} {{назва компанії}}');
  await signer(page).fill('');
  await save(page).click();
  await expect(page.getByText(t.errors.unknownField)).toBeVisible();
  await expect(
    page.getByText(messages.candidates.form.errors.required),
  ).toHaveCount(2);
  await expect(text(page)).toBeFocused();
  expect(await stored(page)).toBeNull();
  await capture(page, testInfo.project.name, 'errors');
});
