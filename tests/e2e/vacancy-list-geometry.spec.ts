import { expect, test, type Page } from '@playwright/test';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RowSkeleton } from '../../components/vacancies/row-skeleton';
import messages from '../../messages/uk.json' with { type: 'json' };
import { VACANCY_SELECTED_PARAM } from '../../lib/vacancy-filters';
import { E2E_ORIGIN, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy, VISIBLE_VACANCIES } from '../support/vacancy-demo';

const t = messages.vacancies;
const roles = ['admin@demo', 'vasyl.tl@demo'] as const;
const columns = async (page: Page) =>
  page
    .getByRole('table', { name: t.caption })
    .getByRole('columnheader')
    .evaluateAll((headers) =>
      headers
        .filter((header) => getComputedStyle(header).display !== 'none')
        .map((header) => ({
          text: header.textContent?.trim(),
          height: header.getBoundingClientRect().height,
        })),
    );

for (const user of roles) {
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test('retains role columns and matching loading headers across desktop widths [M7, VAC-04]', async ({
      page,
      isMobile,
    }) => {
      test.skip(
        isMobile,
        'Desktop table geometry; mobile cards are covered by vacancies.spec.ts.',
      );
      for (const width of [768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await openHydrated(page, '/vacancies');
        const table = page.getByRole('table', { name: t.caption });
        await expect(table.getByRole('rowheader').first()).toBeVisible();
        const expected = [
          t.columns.title,
          ...(width < 1280 || width >= 1600 ? [t.columns.vertical] : []),
          ...(user === 'admin@demo' ? [t.columns.teamLead] : []),
          t.columns.recruiters,
          t.columns.status,
          ...(width < 1280 || width >= 1720 ? [t.columns.openedAt] : []),
          t.columns.preview,
        ];
        const loaded = await columns(page);
        expect(loaded.map((header) => header.text)).toEqual(expected);
        const skeleton = renderToStaticMarkup(
          createElement(NextIntlClientProvider, {
            locale: 'uk',
            timeZone: 'Europe/Kyiv',
            messages,
            children: createElement(RowSkeleton, {
              count: 1,
              menuColumn: true,
              showTeamLead: user === 'admin@demo',
            }),
          }),
        );
        await table.evaluate((element, html) => {
          const host = document.createElement('div');
          host.dataset.geometrySkeleton = '';
          host.innerHTML = html;
          element.parentElement!.parentElement!.append(host);
        }, skeleton);
        const loading = await page
          .locator('[data-geometry-skeleton] thead th')
          .evaluateAll((headers) =>
            headers
              .filter((header) => getComputedStyle(header).display !== 'none')
              .map((header) => ({
                text: header.textContent?.trim(),
                height: header.getBoundingClientRect().height,
              })),
          );
        expect(loading).toEqual(loaded);
        if (user === 'admin@demo' && width === 1920) {
          const controlTitle = table.getByRole('link', {
            name: demoVacancy(3).title,
            exact: true,
          });
          const titleBox = await controlTitle.boundingBox();
          expect(titleBox?.height).toBe(24);
          const loadedRow = await controlTitle
            .locator('xpath=ancestor::tr')
            .boundingBox();
          const loadingRow = await page
            .locator('[data-geometry-skeleton] tbody tr')
            .boundingBox();
          if (!loadedRow || !loadingRow)
            throw new Error('Expected both controlled rows to be visible');
          expect(
            Math.abs(loadedRow.height - loadingRow.height),
          ).toBeLessThanOrEqual(1);
        }
        await page
          .locator('[data-geometry-skeleton]')
          .evaluate((element) => element.remove());
      }
    });

    test('limits the longest seed title to three visible lines with its full accessible title at 1440 [M7, F11]', async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'Inspector is desktop-only.');
      await page.setViewportSize({ width: 1440, height: 900 });
      const longest = VISIBLE_VACANCIES[user]
        .map(demoVacancy)
        .reduce((previous, vacancy) =>
          vacancy.title.length > previous.title.length ? vacancy : previous,
        );
      await openHydrated(
        page,
        `/vacancies?${VACANCY_SELECTED_PARAM}=${longest.id}`,
      );
      const inspector = page.getByRole('complementary', {
        name: t.previewLabel,
      });
      await expect(
        inspector.getByRole('heading', { level: 2 }).first(),
      ).toBeVisible();
      const title = page
        .getByRole('table', { name: t.caption })
        .getByRole('link', { name: longest.title, exact: true });
      await expect(title).toHaveAttribute('title', longest.title);
      const geometry = await title.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          height: element.getBoundingClientRect().height,
          lineHeight: Number.parseFloat(style.lineHeight),
          text: element.textContent,
        };
      });
      expect(geometry.text).toBe(longest.title);
      expect(geometry.height).toBeGreaterThan(0);
      expect(geometry.height).toBeLessThanOrEqual(geometry.lineHeight * 3 + 1);
      await title.focus();
      await expect(title).toBeFocused();
    });
  });
}

test.describe('selected urgency', () => {
  test.use({ storageState: sessionFile('admin@demo') });
  test('retains a distinct red surface and marker in both themes [M7, D97, D99]', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Selection is desktop-only.');
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page
        .context()
        .addCookies([{ name: 'theme', value: theme, url: E2E_ORIGIN }]);
      const urgent = demoVacancy(1);
      await openHydrated(
        page,
        `/vacancies?${VACANCY_SELECTED_PARAM}=${urgent.id}`,
      );
      const table = page.getByRole('table', { name: t.caption });
      const row = table.getByRole('row').filter({
        has: page.locator(`a[data-vacancy-link="${urgent.id}"]`),
      });
      await expect(row.getByText(t.urgent, { exact: true })).toBeVisible();
      await expect(
        row.getByRole('button', {
          name: t.previewSelect.replace('{title}', urgent.title),
        }),
      ).toHaveAttribute('aria-pressed', 'true');
      const style = await row.evaluate((element) => {
        const computed = getComputedStyle(element);
        const reference = document.createElement('span');
        reference.style.backgroundColor = 'var(--urgent-bg)';
        reference.style.color = 'var(--urgent-marker)';
        element.append(reference);
        const expectedBackground = getComputedStyle(reference).backgroundColor;
        const expectedMarker = getComputedStyle(reference).color;
        reference.remove();
        return {
          expectedBackground,
          expectedMarker,
          background: computed.backgroundColor,
          shadow: computed.boxShadow,
        };
      });
      expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
      expect(style.shadow).not.toBe('none');
      expect(style.background).toBe(style.expectedBackground);
      expect(style.shadow).toContain(style.expectedMarker);
      const normal = table.getByRole('row').filter({
        has: page.locator(`a[data-vacancy-link="${demoVacancy(3).id}"]`),
      });
      const normalBackground = await normal.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );
      expect(style.background).not.toBe(normalBackground);
    }
  });
});
