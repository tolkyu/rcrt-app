import { expect, test, type Page } from '@playwright/test';
import type { OpenPolygraphs } from '../../lib/schemas/open-applications';
import type { UserDetail, UserPage } from '../../lib/schemas/user';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

test.use({ storageState: sessionFile('admin@demo') });

const drawerT = messages.settings.users.drawer;
const t = drawerT.openPolygraphs;
const HR = 'Оксана Олійник';

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{${key}}`, String(value)),
    template,
  );

async function userByName(page: Page, name: string) {
  const listing = await page.request.get(
    `/api/v1/users?q=${encodeURIComponent(name)}`,
  );
  const person = ((await listing.json()) as UserPage).items.find(
    (item) => item.fullName === name,
  );
  expect(person).toBeDefined();
  return (await (
    await page.request.get(`/api/v1/users/${person!.id}`)
  ).json()) as UserDetail;
}

async function openCard(page: Page, user: UserDetail) {
  await openHydrated(
    page,
    `/settings/users?q=${encodeURIComponent(user.fullName)}&user=${user.id}`,
  );
  const card = page.getByRole('dialog').filter({
    has: page.getByRole('button', { name: drawerT.close, exact: true }),
  });
  await expect(card).toBeVisible();
  return card;
}

const listing = (verticalId: string): OpenPolygraphs => {
  const item = (n: number, candidateName: string, vacancyTitle: string) => ({
    applicationId: `00000000-0000-4000-8000-00000000000${n}`,
    version: 1,
    candidateId: `00000000-0000-4000-8000-0000000000a${n}`,
    candidateName,
    vacancyId: `00000000-0000-4000-8000-0000000000b${n}`,
    vacancyNumber: `V-00000${n}`,
    vacancyTitle,
    verticalId,
    verticalName: 'Гемблінг',
  });
  return {
    total: 2,
    items: [
      item(1, 'Катерина Бойко', 'Медіабаєр — Facebook'),
      item(
        2,
        'Олександра-Марія Коваленко-Добровольська',
        'Старший спеціаліст із закупівлі трафіку та масштабування кампаній Facebook Ads',
      ),
    ],
    assignees: [
      {
        verticalId,
        userId: '00000000-0000-4000-8000-0000000000c1',
        fullName: 'Наталія Кравченко',
      },
    ],
  };
};

async function prepare(page: Page) {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const user = await userByName(page, HR);
  const role = user.roles.find(
    (item) => item.role === 'HR' && item.vertical?.name === 'Гемблінг',
  )!;
  await page.route('**/api/v1/users/*/open-polygraphs*', (route) =>
    route.fulfill({ json: listing(role.vertical!.id) }),
  );
  return user;
}

test('captures the deactivation dialog with open polygraphs [ROLE-06, SHOT-01..03]', async ({
  page,
}, testInfo) => {
  const user = await prepare(page);
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    const card = await openCard(page, user);
    await card
      .getByRole('button', { name: drawerT.activation.deactivate })
      .click();
    const dialog = page.getByRole('alertdialog', {
      name: fill(drawerT.activation.deactivateTitle, { name: user.fullName }),
    });
    await expect(
      dialog.getByRole('heading', { name: fill(t.title, { count: 2 }) }),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', {
        name: drawerT.activation.deactivate,
        exact: true,
      }),
    ).toBeDisabled();
    await dialog
      .getByRole('combobox', {
        name: fill(t.replacementLabel, { name: 'Катерина Бойко' }),
      })
      .selectOption('00000000-0000-4000-8000-0000000000c1');
    await expect(
      dialog.getByRole('button', {
        name: drawerT.openApplications.submit,
        exact: true,
      }),
    ).toBeEnabled();
    await checkAccessibility(page, testInfo);
    await expectNoWallClock(page);
    await captureScreen(
      page,
      testInfo,
      `394-admin-user-deactivate-polygraphs-${viewport}-${theme}.png`,
      'phase-3',
    );
  });
});

test('captures the role removal dialog with open polygraphs [ROLE-06, D43, SHOT-01..03]', async ({
  page,
}, testInfo) => {
  const user = await prepare(page);
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    const card = await openCard(page, user);
    await card.getByRole('button', { name: drawerT.editRoles }).click();
    const dialog = page.getByRole('dialog', {
      name: fill(drawerT.rolesDialog.title, { name: user.fullName }),
    });
    await dialog
      .getByRole('checkbox', {
        name: `${messages.common.roles.HR} · Гемблінг`,
        exact: true,
      })
      .uncheck();
    const heading = dialog.getByRole('heading', {
      name: fill(t.title, { count: 2 }),
    });
    await expect(heading).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: drawerT.rolesDialog.submit }),
    ).toBeDisabled();
    await heading.scrollIntoViewIfNeeded();
    await checkAccessibility(page, testInfo);
    await expectNoWallClock(page);
    await captureScreen(
      page,
      testInfo,
      `395-admin-user-roles-polygraphs-${viewport}-${theme}.png`,
      'phase-3',
    );
  });
});
