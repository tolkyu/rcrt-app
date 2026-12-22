import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  POSITION_NAME_MAX,
  positionListSchema,
  positionNameSchema,
} from '../../lib/schemas/position';
import {
  VERTICAL_NAME_MAX,
  verticalNameSchema,
} from '../../lib/schemas/vertical';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { REALTIME_SESSION_PATH } from './support/realtime';

const t = messages.positions;
const actionsSelector =
  'button[data-focus-key^="rename:"], button[data-focus-key^="toggle:"]';
const catalog = (page: Page) => page.getByRole('region', { name: t.listLabel });
const longestPosition = positionNameSchema.parse(
  'Фахівецьбагатоканальнихрекламнихкампаній'
    .repeat(3)
    .slice(0, POSITION_NAME_MAX),
);
const longestVertical = verticalNameSchema.parse(
  'Надзвичайнодовгаукраїнськавертикаль'.repeat(3).slice(0, VERTICAL_NAME_MAX),
);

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
  await page.evaluate(() => document.fonts.ready);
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

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 390, height: 400 },
  { width: 767, height: 320 },
  { width: 767, height: 280 },
  { width: 768, height: 1024 },
  { width: 1024, height: 900 },
]) {
  const { width, height } = viewport;
  const bounded = width < 768 && height >= 320;
  test.describe(`Positions coarse-pointer ${width}×${height} [M8, F10, VAC-01]`, () => {
    test.use({
      storageState: sessionFile('admin@demo'),
      hasTouch: true,
      isMobile: false,
      viewport,
    });

    test('initial targets pass axe with one scroll mode and a separate footer', async ({
      page,
    }) => {
      await openCatalog(page, width);
      const geometry = await page.evaluate(() => {
        const scroll = document.querySelector(
          '[data-slot="positions-scrollport"]',
        );
        const footer = document.querySelector('[data-slot="positions-footer"]');
        const main = document.querySelector('main');
        if (!scroll || !footer || !main)
          throw new Error('Positions layout is missing');
        const rect = scroll.getBoundingClientRect();
        const foot = footer.getBoundingClientRect();
        return {
          documentRange:
            document.documentElement.scrollHeight -
            document.documentElement.clientHeight,
          documentWidth: document.documentElement.scrollWidth,
          outerScrollTop: window.scrollY,
          localScrollTop: scroll.scrollTop,
          localWidth: scroll.clientWidth,
          localScrollWidth: scroll.scrollWidth,
          localDisplay: getComputedStyle(scroll).display,
          scrollBottom: rect.bottom,
          footerTop: foot.top,
          footerHeight: foot.height,
          innerHeight: footer.firstElementChild?.getBoundingClientRect().height,
          footerDisplay: getComputedStyle(footer).display,
          localScrollers: Array.from(main.querySelectorAll('*')).filter(
            (element) => {
              const overflow = getComputedStyle(element).overflowY;
              return (
                ['auto', 'scroll'].includes(overflow) &&
                element.clientHeight > 0 &&
                element.scrollHeight > element.clientHeight
              );
            },
          ).length,
        };
      });
      expect(geometry.documentWidth).toBeLessThanOrEqual(width);
      expect(geometry.outerScrollTop).toBe(0);
      expect(geometry.localScrollTop).toBe(0);
      expect(geometry.localScrollers).toBe(bounded ? 1 : 0);
      if (bounded) {
        expect(geometry.localScrollWidth).toBeLessThanOrEqual(
          geometry.localWidth,
        );
        expect(geometry.documentRange).toBeLessThanOrEqual(1);
        expect(geometry.localDisplay).toBe('block');
        expect(geometry.scrollBottom).toBeLessThanOrEqual(geometry.footerTop);
        expect(geometry.footerHeight).toBe(64);
        expect(geometry.innerHeight).toBe(48);
      } else {
        expect(geometry.localDisplay).toBe('contents');
        if (width < 768) expect(geometry.documentRange).toBeGreaterThan(0);
        else expect(geometry.footerDisplay).toBe('none');
      }
      const audit = await new AxeBuilder({ page })
        .include(actionsSelector)
        .withRules(['target-size'])
        .analyze();
      expect(audit.violations).toEqual([]);
    });

    if (
      [320, 390, 767, 1024].includes(width) &&
      height !== 844 &&
      height !== 280
    ) {
      test('schema-valid maximum unbroken names fit the pane and keep actions reachable', async ({
        page,
      }) => {
        const mutations: string[] = [];
        await page.route('**/*', async (route) => {
          const request = route.request();
          const pathname = new URL(request.url()).pathname;
          if (!['GET', 'HEAD'].includes(request.method())) {
            if (
              pathname.startsWith('/api/') &&
              pathname !== REALTIME_SESSION_PATH
            ) {
              mutations.push(request.method());
              await route.abort();
              return;
            }
            await route.fallback();
            return;
          }
          if (
            request.method() !== 'GET' ||
            (!pathname.startsWith('/vacancies') &&
              !pathname.startsWith('/api/v1/positions'))
          ) {
            await route.fallback();
            return;
          }
          const response = await route.fetch();
          const body = (await response.text())
            .replaceAll('Гемблінг', longestVertical)
            .replaceAll('Медіабаєр — Facebook', longestPosition);
          await route.fulfill({ response, body });
        });
        const { actions } = await openCatalog(page, width);
        await expect(catalog(page).getByRole('heading').first()).toContainText(
          longestVertical,
        );
        await expect(
          catalog(page).getByText(longestPosition, { exact: true }),
        ).toBeVisible();
        const widths = await page.evaluate(() => {
          const scroll = document.querySelector(
            '[data-slot="positions-scrollport"]',
          );
          if (!scroll) throw new Error('Positions scrollport is missing');
          return {
            document: document.documentElement.scrollWidth,
            local: scroll.scrollWidth,
            available: scroll.clientWidth,
          };
        });
        expect(widths.document).toBeLessThanOrEqual(width);
        if (bounded) expect(widths.local).toBeLessThanOrEqual(widths.available);
        for (const action of await actions.all()) {
          await action.scrollIntoViewIfNeeded();
          await expectUnobscured(action);
        }
        expect(mutations).toEqual([]);
      });
    }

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

    if (bounded) {
      test('rename dialog locks the scrollport and restores reachable focus', async ({
        page,
      }) => {
        const { actions } = await openCatalog(page, width);
        const rename = actions.filter({ hasText: t.rename }).first();
        await rename.click();
        const dialog = page.getByRole('dialog');
        await expect(
          dialog.getByRole('heading', { name: t.dialog.renameTitle }),
        ).toBeVisible();
        const scrollport = page.locator('[data-slot="positions-scrollport"]');
        const before = await scrollport.evaluate(
          (element) => element.scrollTop,
        );
        const box = await scrollport.boundingBox();
        if (!box) throw new Error('Bounded scrollport has no layout box');
        await page.mouse.move(box.x + 2, box.y + 2);
        await page.mouse.wheel(0, 300);
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(scrollport).toHaveJSProperty('scrollTop', before);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(rename).toBeFocused();
        await expectUnobscured(rename);
        await page.mouse.wheel(0, 300);
        await expect
          .poll(() => scrollport.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(before);
      });
    }

    test('Tab and mobile reverse Tab reach every action unobscured', async ({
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
      if (width < 768) {
        await page
          .locator('[data-slot="positions-footer"] [data-focus-key="create"]')
          .focus();
        const reversed = new Set<string>();
        for (
          let step = 0;
          step < expected + 5 && reversed.size < expected;
          step += 1
        ) {
          await page.keyboard.press('Shift+Tab');
          const focused = actions.and(page.locator(':focus'));
          if ((await focused.count()) === 0) continue;
          await expect(focused).toBeFocused();
          await expectUnobscured(focused);
          const key = await focused.getAttribute('data-focus-key');
          if (key) reversed.add(key);
        }
        expect(reversed.size).toBe(expected);
      }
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
