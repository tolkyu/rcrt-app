import { expect, test, type Page } from '@playwright/test';
import type {
  OpenApplications,
  ReassignedApplications,
} from '../../lib/schemas/open-applications';
import type { UserDetail, UserPage } from '../../lib/schemas/user';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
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
const t = drawerT.openApplications;
const OWNER = 'Марія Шевченко';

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

async function openApplications(page: Page, userId: string) {
  const response = await page.request.get(
    `/api/v1/users/${userId}/open-applications`,
  );
  expect(response.status()).toBe(200);
  return (await response.json()) as OpenApplications;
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

async function openDeactivation(page: Page, user: UserDetail) {
  const card = await openCard(page, user);
  await card
    .getByRole('button', { name: drawerT.activation.deactivate })
    .click();
  const dialog = page.getByRole('alertdialog', {
    name: fill(drawerT.activation.deactivateTitle, { name: user.fullName }),
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('the deactivation dialog lists the open applications, stays blocked and reassigns one [STORY-ROLE-06-2, ROLE-06]', async ({
  page,
}, testInfo) => {
  test.skip(viewportOf(testInfo) === 'mobile', 'one writer at a time');
  const owner = await userByName(page, OWNER);
  const before = await openApplications(page, owner.id);
  expect(before.total).toBeGreaterThan(0);
  const moved = before.items[0]!;
  const replacement = before.replacements.find(
    (person) => person.verticalId === moved.verticalId,
  )!;
  let changed: ReassignedApplications['items'] = [];
  try {
    const dialog = await openDeactivation(page, owner);
    await expect(
      dialog.getByRole('heading', {
        name: fill(t.title, { count: before.total }),
      }),
    ).toBeVisible();
    const submit = dialog.getByRole('button', {
      name: drawerT.activation.deactivate,
      exact: true,
    });
    await expect(submit).toBeDisabled();
    await dialog
      .getByRole('combobox', {
        name: fill(t.replacementLabel, {
          name: moved.candidateName ?? t.candidateUnavailable,
        }),
      })
      .first()
      .selectOption(replacement.userId);
    await dialog
      .getByRole('textbox', { name: t.reasonLabel })
      .fill('Передача кандидатур перед відпусткою');
    const response = page.waitForResponse('**/applications/reassign-owner');
    await dialog.getByRole('button', { name: t.submit, exact: true }).click();
    changed = ((await (await response).json()) as ReassignedApplications).items;
    expect(changed).toHaveLength(1);
    await expect(
      dialog.getByRole('heading', {
        name: fill(t.title, { count: before.total - 1 }),
      }),
    ).toBeVisible();
    const refused = await page.request.post(
      `/api/v1/users/${owner.id}/deactivate`,
      { headers: MUTATION_HEADERS, data: { expectedVersion: owner.version } },
    );
    expect(refused.status()).toBe(409);
    expect(((await refused.json()) as { code: string }).code).toBe(
      'USER_HAS_OPEN_WORK',
    );
  } finally {
    if (changed.length > 0) {
      const restored = await page.request.post(
        '/api/v1/applications/reassign-owner',
        {
          headers: {
            ...MUTATION_HEADERS,
            'Idempotency-Key': `e2e-restore-owner-${changed[0]!.applicationId}-${changed[0]!.version}`,
          },
          data: {
            reason: 'Повернення після перевірки',
            items: changed.map((item) => ({
              applicationId: item.applicationId,
              ownerId: owner.id,
              expectedVersion: item.version,
            })),
          },
        },
      );
      expect(restored.status()).toBe(200);
    }
  }
});

const listing = (verticalId: string, other: string): OpenApplications => {
  const item = (
    n: number,
    candidateName: string,
    vacancyTitle: string,
    vertical: { id: string; name: string },
  ) => ({
    applicationId: `00000000-0000-4000-8000-00000000000${n}`,
    version: 1,
    stage: 'IN_WORK' as const,
    candidateId: `00000000-0000-4000-8000-0000000000a${n}`,
    candidateName,
    vacancyId: `00000000-0000-4000-8000-0000000000b${n}`,
    vacancyNumber: `V-00000${n}`,
    vacancyTitle,
    verticalId: vertical.id,
    verticalName: vertical.name,
  });
  const gambling = { id: verticalId, name: 'Гемблінг' };
  return {
    total: 3,
    items: [
      item(1, 'Катерина Бойко', 'Медіабаєр — Facebook', gambling),
      item(
        2,
        'Олександра-Марія Коваленко-Добровольська',
        'Старший спеціаліст із закупівлі трафіку та масштабування кампаній Facebook Ads',
        gambling,
      ),
      item(3, 'Ігор Савченко', 'Афілейт-менеджер', {
        id: other,
        name: 'Крипто',
      }),
    ],
    replacements: [
      {
        verticalId,
        userId: '00000000-0000-4000-8000-0000000000c1',
        fullName: 'Ірина Коваль',
      },
    ],
  };
};

test('captures the dialogs with open applications in both themes [STORY-ROLE-06-2, SHOT-01..03]', async ({
  page,
}, testInfo) => {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const owner = await userByName(page, OWNER);
  const verticalId = owner.roles[0]!.vertical!.id;
  await page.route('**/api/v1/users/*/open-applications*', (route) =>
    route.fulfill({
      json: listing(verticalId, '00000000-0000-4000-8000-0000000000d1'),
    }),
  );
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    const dialog = await openDeactivation(page, owner);
    await expect(
      dialog.getByRole('heading', { name: fill(t.title, { count: 3 }) }),
    ).toBeVisible();
    await checkAccessibility(page, testInfo);
    await expectNoWallClock(page);
    await captureScreen(
      page,
      testInfo,
      `97-admin-user-deactivate-applications-${viewport}-${theme}.png`,
      'phase-2',
    );
  });
  await forEachTheme(page, async (theme) => {
    const card = await openCard(page, owner);
    await card.getByRole('button', { name: drawerT.editRoles }).click();
    const dialog = page.getByRole('dialog', {
      name: fill(drawerT.rolesDialog.title, { name: owner.fullName }),
    });
    await dialog
      .getByRole('checkbox', {
        name: `${messages.common.roles.RECRUITER} · Гемблінг`,
        exact: true,
      })
      .uncheck();
    await expect(
      dialog.getByRole('heading', { name: fill(t.title, { count: 3 }) }),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: drawerT.rolesDialog.submit }),
    ).toBeDisabled();
    await checkAccessibility(page, testInfo);
    await expectNoWallClock(page);
    await captureScreen(
      page,
      testInfo,
      `97-admin-user-roles-applications-${viewport}-${theme}.png`,
      'phase-2',
    );
  });
});
