import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { positionListSchema } from '../../lib/schemas/position';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';

const t = messages.positions;
const actionsSelector =
  'button[data-focus-key^="rename:"], button[data-focus-key^="toggle:"]';
const catalog = (page: Page) => page.getByRole('region', { name: t.listLabel });

async function openCatalog(page: Page, width: number) {
  const response = await page.request.get('/api/v1/positions?status=all');
  expect(response.ok()).toBe(true);
  const { items } = positionListSchema.parse(await response.json());
  expect(items.some((position) => position.isActive)).toBe(true);
  expect(items.some((position) => !position.isActive)).toBe(true);
  await openHydrated(page, '/vacancies/positions?vertical=all&inactive=1');
  expect(
    await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
  ).toBe(true);
  await expect(catalog(page).getByRole('table')).toHaveCount(
    width >= 768 ? 1 : 0,
  );
  await expect(catalog(page).locator('li')).toHaveCount(
    width >= 768 ? 0 : items.length,
  );
  const actions = catalog(page).locator(actionsSelector);
  await expect(actions).toHaveCount(items.length * 2);
  return { actions, items };
}

async function expectUnobscured(action: Locator) {
  expect(
    await action.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const points = [
        [rect.left + rect.width / 2, rect.top + 2],
        [rect.right - 2, rect.top + rect.height / 2],
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
        [rect.left + 2, rect.top + rect.height / 2],
        [rect.left + rect.width / 2, rect.bottom - 2],
      ] satisfies [number, number][];
      return points.every(([x, y]) =>
        element.contains(document.elementFromPoint(x, y)),
      );
    }),
  ).toBe(true);
}

for (const width of [390, 767, 768, 1024]) {
  test.describe(`Positions coarse-pointer ${width}px [M8, F10, VAC-01]`, () => {
    test.use({
      storageState: sessionFile('admin@demo'),
      hasTouch: true,
      isMobile: false,
      viewport: {
        width,
        height: width < 768 ? 844 : width === 768 ? 1024 : 900,
      },
    });

    test('all rename and status actions have separate 44px targets', async ({
      page,
    }) => {
      const { items } = await openCatalog(page, width);
      for (const position of items) {
        const rename = catalog(page).locator(
          `[data-focus-key="rename:${position.id}"]`,
        );
        const toggle = catalog(page).locator(
          `[data-focus-key="toggle:${position.id}"]`,
        );
        await rename.scrollIntoViewIfNeeded();
        const renameBox = await rename.boundingBox();
        const toggleBox = await toggle.boundingBox();
        expect(renameBox).not.toBeNull();
        expect(toggleBox).not.toBeNull();
        if (!renameBox || !toggleBox)
          throw new Error('Position action has no layout box');
        for (const box of [renameBox, toggleBox]) {
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
        expect(
          renameBox.x + renameBox.width <= toggleBox.x ||
            toggleBox.x + toggleBox.width <= renameBox.x ||
            renameBox.y + renameBox.height <= toggleBox.y ||
            toggleBox.y + toggleBox.height <= renameBox.y,
        ).toBe(true);
      }
    });

    test('Tab reaches every action with its focused target unobscured', async ({
      page,
    }) => {
      const { actions } = await openCatalog(page, width);
      const expected = await actions.count();
      const reached = new Set<string>();
      for (
        let step = 0;
        step < expected + 50 && reached.size < expected;
        step += 1
      ) {
        await page.keyboard.press('Tab');
        const focused = actions.and(page.locator(':focus'));
        if ((await focused.count()) === 0) continue;
        await expect(focused).toBeFocused();
        await expectUnobscured(focused);
        const key = await focused.getAttribute('data-focus-key');
        if (key) reached.add(key);
      }
      expect(reached.size).toBe(expected);
    });

    test('ordinary scrolling leaves each action kind reachable and axe target-size passes', async ({
      page,
    }) => {
      const { actions, items } = await openCatalog(page, width);
      for (const action of await actions.all()) {
        await action.scrollIntoViewIfNeeded();
        await expectUnobscured(action);
      }
      const active = items.find((position) => position.isActive);
      const inactive = items.find((position) => !position.isActive);
      if (!active || !inactive)
        throw new Error('Seed must contain active and inactive positions');
      for (const key of [
        `rename:${active.id}`,
        `toggle:${active.id}`,
        `toggle:${inactive.id}`,
      ]) {
        const selector = `[data-focus-key="${key}"]`;
        const action = catalog(page).locator(selector);
        await action.scrollIntoViewIfNeeded();
        await expectUnobscured(action);
        const audit = await new AxeBuilder({ page })
          .include(selector)
          .withRules(['target-size'])
          .analyze();
        expect(audit.violations).toEqual([]);
      }
    });
  });
}
