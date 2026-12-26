import { expect, test, type Page } from '@playwright/test';
import type {
  PolygraphLocation,
  PolygraphLocationList,
} from '../../lib/schemas/polygraph-location';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { removeE2EPlaces } from '../support/position-cleanup';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

test.use({ storageState: sessionFile('admin@demo') });
test.describe.configure({ mode: 'default' });

const t = messages.settings.polygraphPlaces;
const PAGE = '/settings/polygraph-places';
const API = '/api/v1/settings/polygraph-locations';
const PREFIX = `Тест E2E ${Math.random().toString(36).slice(2, 8)}`;
const named = (label: string) => `${PREFIX} ${label}`;

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => {
  await removeE2EPlaces(PREFIX);
});

const dialog = (page: Page) => page.getByRole('dialog');
const field = (page: Page, label: string) =>
  dialog(page).getByRole('textbox', { name: new RegExp(`^${label}`) });
const rowButton = (page: Page, action: string, name: string) =>
  page.getByRole('button', { name: `${action}: ${name}`, exact: true });
const createButton = (page: Page) =>
  page.getByRole('button', { name: t.create, exact: true });
const placeRow = (page: Page, name: string) =>
  page
    .getByRole('row')
    .or(page.getByRole('listitem'))
    .filter({ hasText: name })
    .filter({ visible: true });

async function createViaApi(page: Page, name: string) {
  const response = await page.request.post(API, {
    headers: {
      ...MUTATION_HEADERS,
      'Idempotency-Key': crypto.randomUUID(),
    },
    data: { name, city: 'Демо-місто', address: 'вул. Демонстраційна, 1' },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as PolygraphLocation;
}

async function stored(page: Page, name: string) {
  const response = await page.request.get(API);
  const { items } = (await response.json()) as PolygraphLocationList;
  return items.find((item) => item.name === name);
}

async function fillRequired(page: Page, name: string) {
  await field(page, t.columns.name).fill(name);
  await field(page, t.columns.city).fill('Демо-місто');
  await field(page, t.columns.address).fill('вул. Демонстраційна, 2');
}

test('Admin adds, edits and switches a place off and on by keyboard [POLY-02, D250]', async ({
  page,
}) => {
  const name = named('офіс');
  await openHydrated(page, PAGE);
  await expect(
    page
      .getByRole('navigation', { name: messages.settings.nav.label })
      .getByRole('link', { name: t.title }),
  ).toHaveAttribute('aria-current', 'page');

  await createButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(field(page, t.columns.name)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(createButton(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await dialog(page)
    .getByRole('button', { name: t.dialog.createSubmit })
    .click();
  await expect(dialog(page)).toContainText(t.dialog.errors.nameRequired);
  await expect(field(page, t.columns.name)).toBeFocused();
  await fillRequired(page, name);
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(rowButton(page, t.edit, name)).toBeFocused();

  await createButton(page).click();
  await fillRequired(page, name.toUpperCase());
  await dialog(page)
    .getByRole('button', { name: t.dialog.createSubmit })
    .click();
  await expect(dialog(page)).toContainText(t.dialog.errors.duplicate);
  await expect(field(page, t.columns.city)).toHaveValue('Демо-місто');
  await page.keyboard.press('Escape');

  await rowButton(page, t.edit, name).click();
  await field(page, t.columns.directions).fill('Вхід з двору');
  await dialog(page).getByRole('button', { name: t.dialog.editSubmit }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(rowButton(page, t.edit, name)).toBeFocused();

  await rowButton(page, t.disable, name).click();
  await expect(rowButton(page, t.enable, name)).toBeVisible();
  await expect
    .poll(async () => (await stored(page, name))?.isActive)
    .toBe(false);
  await page.reload();
  await expect(placeRow(page, name)).toContainText('Вхід з двору');
  await expect(placeRow(page, name)).toHaveAttribute('data-inactive', '');
  await rowButton(page, t.enable, name).click();
  await expect(rowButton(page, t.disable, name)).toBeVisible();
  await expect
    .poll(async () => (await stored(page, name))?.isActive)
    .toBe(true);
});

test('a change by another Admin keeps the typed text and saves on the second try [POLY-02]', async ({
  page,
}) => {
  const place = await createViaApi(page, named('конфлікт'));
  await openHydrated(page, PAGE);
  await rowButton(page, t.edit, place.name).click();
  await field(page, t.columns.city).fill('Львів');
  const other = await page.request.patch(`${API}/${place.id}`, {
    headers: {
      ...MUTATION_HEADERS,
      'Idempotency-Key': crypto.randomUUID(),
    },
    data: { expectedVersion: 1, address: 'вул. Інша, 3' },
  });
  expect(other.status()).toBe(200);
  const save = dialog(page).getByRole('button', { name: t.dialog.editSubmit });
  await save.click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    messages.settings.common.conflict,
  );
  await expect(field(page, t.columns.city)).toHaveValue('Львів');
  await expect(field(page, t.columns.address)).toHaveValue('вул. Інша, 3');
  await save.click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await stored(page, place.name)).toMatchObject({
    city: 'Львів',
    address: 'вул. Інша, 3',
    version: 3,
  });
});

test('other roles do not get the screen [POLY-02, ADR-028 §6]', async ({
  browser,
}) => {
  for (const user of ['hr@demo', 'head.hr@demo'] as const) {
    const context = await browser.newContext({
      storageState: sessionFile(user),
    });
    const page = await context.newPage();
    await page.goto(PAGE);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    await context.close();
  }
});

const sample = (
  n: number,
  name: string,
  city: string,
  address: string,
  directions: string | null,
  isActive = true,
): PolygraphLocation => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  name,
  city,
  address,
  directions,
  isActive,
  version: 1,
});

const SAMPLES = [
  sample(1, 'Демо-місце 1', 'Демо-місто', 'вул. Демонстраційна, 1', null),
  sample(
    2,
    'Демо-місце 2',
    'Демо-місто',
    'вул. Демонстраційна, 2, бізнес-центр «Приклад», кабінет 214',
    'Вхід з двору, другий поверх.\nНа рецепції назвіть своє імʼя.',
  ),
  sample(
    3,
    'Старий офіс',
    'Демо-місто',
    'вул. Демонстраційна, 3',
    'Домофон 3',
    false,
  ),
];

async function showPlaces(page: Page, items: PolygraphLocation[]) {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(`**${API}`, (route) => route.fulfill({ json: { items } }));
}

test('captures the places list and the dialog [SHOT-01..03]', async ({
  page,
}, testInfo) => {
  const viewport = viewportOf(testInfo);
  await showPlaces(page, SAMPLES);
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, PAGE);
    await expect(rowButton(page, t.enable, 'Старий офіс')).toBeVisible();
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `391-admin-polygraph-places-${viewport}-${theme}.png`,
      'phase-3',
    );
    await createButton(page).click();
    await field(page, t.columns.name).fill('Демо-місце 3');
    await dialog(page)
      .getByRole('button', { name: t.dialog.createSubmit })
      .click();
    await expect(dialog(page)).toContainText(t.dialog.errors.cityRequired);
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `392-admin-polygraph-place-dialog-${viewport}-${theme}.png`,
      'phase-3',
    );
    await page.keyboard.press('Escape');
  });
});

test('captures the empty list [SHOT-01..03]', async ({ page }, testInfo) => {
  const viewport = viewportOf(testInfo);
  await showPlaces(page, []);
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, PAGE);
    await expect(page.getByText(t.empty)).toBeVisible();
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `393-admin-polygraph-places-empty-${viewport}-${theme}.png`,
      'phase-3',
    );
  });
});
