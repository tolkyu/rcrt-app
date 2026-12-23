import { expect, test, type Locator, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption } from '../support/select';
import {
  addDeleteCandidate,
  removeDeleteWorld,
  seedDeleteWorld,
  storedDelete,
  storedPlacement,
  type DeleteWorld,
  type DeleteWorldSeed,
} from '../support/vacancy-delete-db';
import { toastWith } from './support/vacancy-edit';

const t = messages.vacancies.deleteDialog;
const menu = messages.vacancies.statusMenu;
const DELETE_URL = /\/api\/v1\/vacancies\/[^/]+\/delete$/;
const HEAD = 'head.recruiter.gambling@demo';
const OTHER_REASON = 'Інше';
const DUPLICATE_REASON = 'Дублікат';
const RUN = Math.random().toString(36).slice(2, 8);

let worlds: DeleteWorld[] = [];

async function seed(
  name: string,
  candidates: DeleteWorldSeed['candidates'],
  createdBy: DeleteWorldSeed['createdBy'] = HEAD,
) {
  const world = await seedDeleteWorld({
    title: `E2E видалення ${RUN} ${name}`,
    createdBy,
    candidates,
  });
  worlds.push(world);
  return world;
}

const TWO = [
  { name: 'Ганна Видалення', owner: 'recruiter1.gambling@demo' },
  { name: 'Ірина Видалення', owner: 'recruiter2.gambling@demo' },
] as const;

const cardPath = (world: DeleteWorld) => `/vacancies/${world.vacancyId}`;
const dialog = (page: Page) => page.getByRole('alertdialog');
const confirm = (page: Page) =>
  dialog(page).getByRole('button', { name: t.confirm, exact: true });
const moreActions = (page: Page, world: DeleteWorld, isMobile: boolean) =>
  page.getByRole('button', {
    name: isMobile
      ? menu.moreActions
      : menu.menuLabel.replace('{title}', world.title),
    exact: true,
  });

async function openDelete(page: Page, world: DeleteWorld, isMobile: boolean) {
  await openHydrated(page, cardPath(world));
  await moreActions(page, world, isMobile).click();
  await page
    .getByRole(isMobile ? 'button' : 'menuitem', { name: menu.delete })
    .click();
  await expect(confirm(page)).toBeVisible();
}

const deletes = (page: Page) => {
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && DELETE_URL.test(request.url()))
      bodies.push(request.postDataJSON());
  });
  return bodies;
};

async function expectDeleted(page: Page, world: DeleteWorld) {
  await expect(toastWith(page, t.toast.done)).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === '/vacancies');
  expect((await storedDelete(world)).deleted).toBe(true);
  expect((await page.request.get(`/api/v1${cardPath(world)}`)).status()).toBe(
    404,
  );
}

test.afterEach(async () => {
  for (const world of worlds) await removeDeleteWorld(world);
  worlds = [];
});

test.describe('delete a vacancy with active applications [STORY-ARCH-03-1, ARCH-03, D13, D152]', () => {
  test.use({ storageState: sessionFile(HEAD) });
  test.describe.configure({ mode: 'serial' });

  test('one choice sends every application to the pool and one request', async ({
    page,
    isMobile,
  }, testInfo) => {
    const world = await seed('пул', TWO);
    const sent = deletes(page);
    await openDelete(page, world, isMobile);
    await expect(dialog(page).getByTestId('delete-count')).toContainText('2');
    await expect(
      dialog(page).getByRole('radio', { name: t.toPool }),
    ).toBeChecked();
    await expect(dialog(page).getByText(t.irreversible)).toBeVisible();
    await checkAccessibility(page, testInfo);
    const box = (await confirm(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (isMobile) expect(box.height).toBeGreaterThanOrEqual(44);
    await confirm(page).dblclick();
    await expectDeleted(page, world);
    expect(sent).toHaveLength(1);
    const stored = await storedDelete(world);
    for (const id of world.applicationIds)
      expect(stored.applications.get(id)).toEqual({
        stage: 'REJECTED',
        reason: 'VACANCY_DELETED',
      });
  });

  test('a rejection needs a reason and, for «Інше», a comment', async ({
    page,
    isMobile,
  }) => {
    const world = await seed('відмова', TWO);
    const sent = deletes(page);
    await openDelete(page, world, isMobile);
    await dialog(page).getByRole('radio', { name: t.reject }).click();
    await expect(confirm(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(confirm(page)).toHaveAccessibleDescription(t.blocker.reason);
    const reason = dialog(page).getByRole('combobox', {
      name: new RegExp(`^${t.reasonLabel}`),
    });
    await chooseOption(page, reason, OTHER_REASON);
    await expect(confirm(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(confirm(page)).toHaveAccessibleDescription(t.blocker.comment);
    await confirm(page).click({ force: true });
    expect(sent).toHaveLength(0);
    await dialog(page)
      .getByRole('textbox', { name: new RegExp(`^${t.commentLabel}`) })
      .fill('Бюджет позиції закрито');
    await expect(confirm(page)).not.toHaveAttribute('aria-disabled', 'true');
    await confirm(page).click();
    await expectDeleted(page, world);
    const stored = await storedDelete(world);
    for (const id of world.applicationIds)
      expect(stored.applications.get(id)).toEqual({
        stage: 'REJECTED',
        reason: 'OTHER',
      });
  });

  test('«Налаштувати окремо» decides each application on its own', async ({
    page,
    isMobile,
  }) => {
    const world = await seed('окремо', TWO);
    await openDelete(page, world, isMobile);
    await dialog(page).getByRole('button', { name: t.customize }).click();
    await expect(dialog(page).getByTestId('delete-overrides')).toBeVisible();
    await chooseOption(
      page,
      dialog(page).getByRole('combobox', {
        name: t.perApplication.replace('{name}', TWO[1].name),
      }),
      `${t.reject}: ${DUPLICATE_REASON}`,
    );
    await confirm(page).click();
    await expectDeleted(page, world);
    const stored = await storedDelete(world);
    expect(stored.applications.get(world.applicationIds[0]!)?.reason).toBe(
      'VACANCY_DELETED',
    );
    expect(stored.applications.get(world.applicationIds[1]!)?.reason).toBe(
      'DUPLICATE',
    );
  });

  test('a new application after opening reloads the real list and then deletes', async ({
    page,
    isMobile,
  }) => {
    const world = await seed('застаріле', TWO);
    await openDelete(page, world, isMobile);
    await dialog(page).getByRole('radio', { name: t.reject }).click();
    await chooseOption(
      page,
      dialog(page).getByRole('combobox', {
        name: new RegExp(`^${t.reasonLabel}`),
      }),
      DUPLICATE_REASON,
    );
    await addDeleteCandidate(world, {
      name: 'Яна Видалення',
      owner: 'recruiter1.gambling@demo',
    });
    await confirm(page).click();
    await expect(dialog(page).getByRole('alert')).toContainText(t.error.stale);
    await expect(dialog(page).getByTestId('delete-count')).toContainText('3');
    await expect(
      dialog(page).getByRole('radio', { name: t.toPool }),
    ).toBeChecked();
    expect((await storedDelete(world)).deleted).toBe(false);
    await confirm(page).click();
    await expectDeleted(page, world);
  });

  test('keyboard opens the dialog, keeps focus inside and returns it on Escape', async ({
    page,
    isMobile,
  }) => {
    const world = await seed('клавіатура', TWO);
    await openHydrated(page, cardPath(world));
    const trigger = moreActions(page, world, isMobile);
    await trigger.focus();
    await page.keyboard.press('Enter');
    const item = page.getByRole(isMobile ? 'button' : 'menuitem', {
      name: menu.delete,
    });
    await expect(item).toBeVisible();
    await item.focus();
    await page.keyboard.press('Enter');
    await expect(confirm(page)).toBeVisible();
    const focusInside = () =>
      dialog(page).evaluate((node) => node.contains(document.activeElement));
    expect(await focusInside()).toBe(true);
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      expect(await focusInside()).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect((await storedDelete(world)).deleted).toBe(false);
  });

  test('deleting from the list preview drops the selection', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'the preview panel exists on wide screens only');
    const world = await seed('панель', []);
    await openHydrated(page, `/vacancies?selected=${world.vacancyId}`);
    const preview = page.getByRole('complementary', {
      name: messages.vacancies.previewLabel,
    });
    await preview
      .getByRole('button', {
        name: menu.menuLabel.replace('{title}', world.title),
        exact: true,
      })
      .click();
    await page.getByRole('menuitem', { name: menu.delete }).click();
    await confirm(page).click();
    await expect(toastWith(page, t.toast.done)).toBeVisible();
    await expect(
      preview.getByRole('heading', { level: 2, name: world.title }),
    ).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/selected=/);
    expect((await storedDelete(world)).deleted).toBe(true);
  });

  test('an application handed to the Team Lead leaves no delete action', async ({
    page,
    isMobile,
  }) => {
    const world = await seed('у тімліда', [
      { ...TWO[0], stage: 'SUBMITTED_TO_TL' },
    ]);
    await openHydrated(page, cardPath(world));
    await expect(
      page.getByRole('heading', { level: 1, name: world.title }),
    ).toBeVisible();
    const trigger = moreActions(page, world, isMobile);
    await trigger.click();
    await expect(
      page.getByRole(isMobile ? 'button' : 'menuitem', { name: menu.cancel }),
    ).toBeVisible();
    await expect(
      page.getByRole(isMobile ? 'button' : 'menuitem', { name: menu.delete }),
    ).toHaveCount(0);
  });
});

const targetOption = (world: DeleteWorld) => new RegExp(` · ${world.title} · `);

async function chooseTarget(page: Page, field: Locator, world: DeleteWorld) {
  await field.click();
  await page.getByRole('option', { name: targetOption(world) }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

const targetField = (scope: Locator) =>
  scope.getByRole('combobox', { name: new RegExp(`^${t.targetLabel}`) });

test.describe('move applications to another vacancy on delete [STORY-ARCH-03-2, D199]', () => {
  test.use({ storageState: sessionFile(HEAD) });
  test.describe.configure({ mode: 'serial' });

  test('moves every application with its stage to the chosen vacancy', async ({
    page,
    isMobile,
  }, testInfo) => {
    const target = await seed('ціль усіх', []);
    const source = await seed('перевести всіх', [
      TWO[0],
      { ...TWO[1], stage: 'IN_WORK' },
    ]);
    const sent = deletes(page);
    await openDelete(page, source, isMobile);
    await dialog(page).getByRole('radio', { name: t.toMove }).click();
    await expect(confirm(page)).toHaveAccessibleDescription(t.blocker.target);
    await confirm(page).click({ force: true });
    expect(sent).toHaveLength(0);
    await chooseTarget(page, targetField(dialog(page)), target);
    await checkAccessibility(page, testInfo);
    const box = (await confirm(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await confirm(page).click();
    await expectDeleted(page, source);
    expect(sent).toHaveLength(1);
    const placed = await storedPlacement(source.applicationIds);
    expect(source.applicationIds.map((id) => placed.get(id))).toEqual(
      ['NEW', 'IN_WORK'].map((stage) => ({
        vacancyId: target.vacancyId,
        stage,
        reason: null,
      })),
    );
  });

  test('keeps the shared target and lets one application go to another vacancy or the reserve', async ({
    page,
    isMobile,
  }, testInfo) => {
    const first = await seed('ціль перша', []);
    const second = await seed('ціль друга', []);
    const source = await seed('різні рішення', [
      TWO[0],
      TWO[1],
      { name: 'Олена Видалення', owner: 'recruiter1.gambling@demo' },
    ]);
    await openDelete(page, source, isMobile);
    await dialog(page).getByRole('radio', { name: t.toMove }).click();
    await chooseTarget(page, targetField(dialog(page)), first);
    await dialog(page).getByRole('button', { name: t.customize }).click();
    const rows = dialog(page)
      .getByTestId('delete-overrides')
      .getByRole('listitem');
    await chooseTarget(
      page,
      targetField(rows.filter({ hasText: TWO[1].name })),
      second,
    );
    await chooseOption(
      page,
      dialog(page).getByRole('combobox', {
        name: t.perApplication.replace('{name}', 'Олена Видалення'),
      }),
      t.toPool,
    );
    await checkAccessibility(page, testInfo);
    await confirm(page).click();
    await expectDeleted(page, source);
    const placed = await storedPlacement(source.applicationIds);
    expect(source.applicationIds.map((id) => placed.get(id))).toEqual([
      { vacancyId: first.vacancyId, stage: 'NEW', reason: null },
      { vacancyId: second.vacancyId, stage: 'NEW', reason: null },
      {
        vacancyId: source.vacancyId,
        stage: 'REJECTED',
        reason: 'VACANCY_DELETED',
      },
    ]);
  });

  test('without a target the move is disabled with its reason', async ({
    page,
    isMobile,
  }, testInfo) => {
    await page.route('**/api/v1/vacancies/*/delete-preview', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), moveTargets: [] },
      });
    });
    const source = await seed('без цілі', TWO);
    await openDelete(page, source, isMobile);
    const radio = dialog(page).getByRole('radio', { name: t.toMove });
    await expect(radio).toBeDisabled();
    await expect(radio).toHaveAccessibleDescription(t.noTargets);
    await checkAccessibility(page, testInfo);
    await confirm(page).click();
    await expectDeleted(page, source);
  });
});

test.describe('a recruiter deleting their own vacancy [STORY-ARCH-03-1, D13]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('chooses only for own applications; the others are read-only and go to the pool', async ({
    page,
    isMobile,
  }) => {
    const world = await seed(
      'рекрутер',
      [
        TWO[0],
        { ...TWO[1], sourcer: 'recruiter1.gambling@demo' },
        {
          name: 'Юлія Видалення',
          owner: 'recruiter2.gambling@demo',
        },
      ],
      'recruiter1.gambling@demo',
    );
    await openDelete(page, world, isMobile);
    await expect(
      dialog(page).getByRole('heading', { name: t.othersHeading }),
    ).toBeVisible();
    await expect(dialog(page).getByText(t.othersNote)).toBeVisible();
    await expect(dialog(page).getByTestId('delete-count')).toContainText('2');
    await expect(dialog(page).getByText('Юлія Видалення')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: t.customize }).click();
    await expect(
      dialog(page).getByTestId('delete-overrides').getByRole('listitem'),
    ).toHaveCount(1);
    await confirm(page).click();
    await expectDeleted(page, world);
    const stored = await storedDelete(world);
    for (const id of world.applicationIds)
      expect(stored.applications.get(id)?.reason).toBe('VACANCY_DELETED');
  });
});
