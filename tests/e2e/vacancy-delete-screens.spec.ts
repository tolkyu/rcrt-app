import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption } from '../support/select';
import {
  removeDeleteWorld,
  seedDeleteWorld,
  type DeleteWorld,
  type DeleteWorldSeed,
} from '../support/vacancy-delete-db';
import { captureScreen, forEachTheme, viewportOf } from './screens';
import { freezeGalleryClock } from './support/vacancy-gallery';

const t = messages.vacancies.deleteDialog;
const menu = messages.vacancies.statusMenu;
const HEAD = 'head.recruiter.gambling@demo';
const TWO = [
  { name: 'Ганна Коваленко', owner: 'recruiter1.gambling@demo' },
  { name: 'Ірина Шевченко', owner: 'recruiter2.gambling@demo' },
] as const;

let world: DeleteWorld | undefined;

test.afterEach(async () => {
  if (world) await removeDeleteWorld(world);
  world = undefined;
});

async function open(
  page: Page,
  candidates: DeleteWorldSeed['candidates'],
  createdBy: DeleteWorldSeed['createdBy'],
  isMobile: boolean,
  ready: 'delete-count' | 'refused' = 'delete-count',
) {
  world = await seedDeleteWorld({
    title: 'Медіабаєр — Facebook, нова команда',
    createdBy,
    candidates,
  });
  await openHydrated(page, `/vacancies/${world.vacancyId}`);
  await page
    .getByRole('button', {
      name: isMobile
        ? menu.moreActions
        : menu.menuLabel.replace('{title}', world.title),
      exact: true,
    })
    .click();
  await page
    .getByRole(isMobile ? 'button' : 'menuitem', { name: menu.delete })
    .click();
  const dialog = page.getByRole('alertdialog');
  await expect(
    ready === 'refused'
      ? dialog.getByText(t.error.forbidden)
      : dialog.getByTestId('delete-count'),
  ).toBeVisible();
}

const shot = (page: Page, info: TestInfo, state: string, theme: string) =>
  captureScreen(
    page,
    info,
    `97-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );

test.describe('delete dialog: head recruiter [SHOT-01..03, STORY-ARCH-03-1]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('one choice for all, rejection with a comment, per application', async ({
    page,
    isMobile,
  }, info) => {
    test.setTimeout(180_000);
    await freezeGalleryClock(page, { wallClock: true });
    await forEachTheme(page, async (theme) => {
      await open(page, TWO, HEAD, isMobile);
      await checkAccessibility(page, info);
      await shot(page, info, 'head-recruiter-vacancy-delete-pool', theme);
      const dialog = page.getByRole('alertdialog');
      await dialog.getByRole('radio', { name: t.reject }).click();
      await expect(dialog.getByText(t.blocker.reason)).toBeVisible();
      await checkAccessibility(page, info);
      await shot(page, info, 'head-recruiter-vacancy-delete-blocker', theme);
      if (theme === 'light') {
        await chooseOption(
          page,
          dialog.getByRole('combobox', {
            name: new RegExp(`^${t.reasonLabel}`),
          }),
          'Інше',
        );
        await dialog
          .getByRole('textbox', { name: new RegExp(`^${t.commentLabel}`) })
          .fill('Бюджет позиції закрито');
        await shot(page, info, 'head-recruiter-vacancy-delete-reject', theme);
        await dialog.getByRole('button', { name: t.customize }).click();
        await expect(dialog.getByTestId('delete-overrides')).toBeVisible();
        await shot(
          page,
          info,
          'head-recruiter-vacancy-delete-per-application',
          theme,
        );
      }
      await removeDeleteWorld(world!);
      world = undefined;
    });
  });

  test('move to another vacancy: chosen target, per application, no target', async ({
    page,
    isMobile,
  }, info) => {
    test.setTimeout(180_000);
    await freezeGalleryClock(page, { wallClock: true });
    const target = await seedDeleteWorld({
      title: 'Медіабаєр — Google Ads, вечірня зміна',
      createdBy: HEAD,
      candidates: [],
    });
    const moveShot = (state: string, theme: string) =>
      captureScreen(
        page,
        info,
        `303-head-recruiter-vacancy-delete-${state}-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
    try {
      await forEachTheme(page, async (theme) => {
        await open(page, TWO, HEAD, isMobile);
        const dialog = page.getByRole('alertdialog');
        await dialog.getByRole('radio', { name: t.toMove }).click();
        await expect(dialog.getByText(t.blocker.target)).toBeVisible();
        await moveShot('move-missing', theme);
        await dialog
          .getByRole('combobox', { name: new RegExp(`^${t.targetLabel}`) })
          .click();
        await page
          .getByRole('option', { name: new RegExp(target.title) })
          .click();
        await checkAccessibility(page, info);
        await moveShot('move-chosen', theme);
        await dialog.getByRole('button', { name: t.customize }).click();
        await chooseOption(
          page,
          dialog.getByRole('combobox', {
            name: t.perApplication.replace('{name}', TWO[1].name),
          }),
          t.toPool,
        );
        await dialog.getByTestId('delete-overrides').scrollIntoViewIfNeeded();
        await moveShot('move-per-application', theme);
        await removeDeleteWorld(world!);
        world = undefined;
      });
      await page.route(
        '**/api/v1/vacancies/*/delete-preview',
        async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: { ...(await response.json()), moveTargets: [] },
          });
        },
      );
      await forEachTheme(page, async (theme) => {
        await open(page, TWO, HEAD, isMobile);
        await expect(page.getByText(t.noTargets)).toBeVisible();
        await checkAccessibility(page, info);
        await moveShot('move-no-target', theme);
        await removeDeleteWorld(world!);
        world = undefined;
      });
    } finally {
      await removeDeleteWorld(target);
    }
  });

  test('a refused preview shows the reason without names or a retry', async ({
    page,
    isMobile,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page, { wallClock: true });
    await page.route('**/api/v1/vacancies/*/delete-preview', (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/problem+json',
        body: JSON.stringify({ code: 'FORBIDDEN' }),
      }),
    );
    await forEachTheme(page, async (theme) => {
      await open(page, TWO, HEAD, isMobile, 'refused');
      const dialog = page.getByRole('alertdialog');
      await expect(dialog.getByText(TWO[0].name)).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: t.retry })).toHaveCount(
        0,
      );
      await checkAccessibility(page, info);
      await shot(page, info, 'head-recruiter-vacancy-delete-refused', theme);
      await removeDeleteWorld(world!);
      world = undefined;
    });
  });
});

test.describe('delete dialog: recruiter [SHOT-01..03, STORY-ARCH-03-1, D13]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('own applications are decided, the others are read-only', async ({
    page,
    isMobile,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await open(
      page,
      [TWO[0], { ...TWO[1], sourcer: 'recruiter1.gambling@demo' }],
      'recruiter1.gambling@demo',
      isMobile,
    );
    await expect(
      page.getByRole('heading', { name: t.othersHeading }),
    ).toBeVisible();
    await shot(page, info, 'recruiter-vacancy-delete-read-only', 'light');
  });
});
