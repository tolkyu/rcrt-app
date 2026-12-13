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
  await expect(
    page.getByRole('alertdialog').getByTestId('delete-count'),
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
    await freezeGalleryClock(page);
    await forEachTheme(page, async (theme) => {
      await open(page, TWO, HEAD, isMobile);
      await checkAccessibility(page, info);
      await shot(page, info, 'head-recruiter-vacancy-delete-pool', theme);
      if (theme === 'light') {
        const dialog = page.getByRole('alertdialog');
        await dialog.getByRole('radio', { name: t.reject }).click();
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
});

test.describe('delete dialog: recruiter [SHOT-01..03, STORY-ARCH-03-1, D13]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('own applications are decided, the others are read-only', async ({
    page,
    isMobile,
  }, info) => {
    await freezeGalleryClock(page);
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
