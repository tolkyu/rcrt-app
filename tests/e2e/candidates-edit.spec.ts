import { expect, test, type Page, type Request } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { removeCandidates } from '../support/candidate-db';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { toastWith } from '../support/toast';
import { viewportOf } from './screens';
import {
  address,
  createByApi,
  domain,
  expectTouchTarget,
  f,
  field,
  shot,
  shotBothThemes,
  withApi,
} from './support/candidate';

const t = messages.candidates;
const PATCH_API = /\/api\/v1\/candidates\/[0-9a-f-]{36}$/;

const editLink = (page: Page) =>
  page.getByRole('link', { name: t.actions.edit, exact: true });
const save = (page: Page) =>
  page.getByRole('button', { name: t.edit.submit, exact: true });
const cardHeading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true });

const patches = (page: Page) => {
  const seen: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && PATCH_API.test(request.url()))
      seen.push(request);
  });
  return seen;
};

const openEdit = async (page: Page, id: string) => {
  await openHydrated(page, `/candidates/${id}/edit`);
  await expect(cardHeading(page, t.edit.title)).toBeVisible();
};

const patchByApi = (id: string, change: Record<string, unknown>) =>
  withApi('recruiter1.gambling@demo', async (api) => {
    const card = (await (await api.get(`/api/v1/candidates/${id}`)).json()) as {
      version: number;
    };
    const response = await api.patch(`/api/v1/candidates/${id}`, {
      headers: MUTATION_HEADERS,
      data: { expectedVersion: card.version, ...change },
    });
    expect(response.status(), await response.text()).toBe(200);
  });

const seed = () =>
  createByApi({
    fullName: 'Оксана Мельничук',
    email: address('oksana'),
    phone: '067 111 22 33',
    location: 'Київ',
    currentTitle: 'Медіабаєр',
    currentCompany: 'Traffic Lab',
  });

test.beforeEach(async () => {
  await removeCandidates(domain());
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeCandidates(domain());
});

test.describe('recruiter1 edits an own candidate [STORY-CAND-01-2]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('from the card: prefilled form, one patch of the changed fields', async ({
    page,
  }, testInfo) => {
    const id = await seed();
    const sent = patches(page);
    await openHydrated(page, `/candidates/${id}`);
    await expectTouchTarget(testInfo, editLink(page));
    await editLink(page).click();
    await expect(page).toHaveURL(`/candidates/${id}/edit`);
    await expect(field(page, f.fullName)).toHaveValue('Оксана Мельничук');
    await expect(field(page, f.email)).toHaveValue(address('oksana'));
    await expect(field(page, f.location)).toHaveValue('Київ');
    await expect(
      page.getByRole('combobox', { name: new RegExp(`^${f.vertical}`) }),
    ).toHaveCount(0);
    await checkAccessibility(page, testInfo);
    await shot(page, testInfo, '103-recruiter-candidate-edit');
    if (viewportOf(testInfo) === 'desktop') {
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot(page, testInfo, '103-recruiter-candidate-edit', 'dark');
      await page.emulateMedia({ colorScheme: 'light' });
    }

    await field(page, f.fullName).fill('');
    await save(page).click();
    await expect(field(page, f.fullName)).toBeFocused();
    expect(sent).toHaveLength(0);
    await expectTouchTarget(
      testInfo,
      page.getByRole('link', { name: f.fullName, exact: true }),
    );
    await checkAccessibility(page, testInfo);
    await shotBothThemes(page, testInfo, '107-recruiter-candidate-edit-errors');
    await field(page, f.fullName).fill('Оксана Мельничук');
    await field(page, f.location).fill('Львів');
    await field(page, f.tags).fill('Facebook');
    await field(page, f.tags).press('Control+Enter');
    await expect(toastWith(page, t.edit.saved)).toBeVisible();
    await expect(page).toHaveURL(`/candidates/${id}`);
    await expect(cardHeading(page, 'Оксана Мельничук')).toBeVisible();
    await expect(page.getByText('Львів').first()).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0]!.postDataJSON() as object).sort()).toEqual([
      'expectedVersion',
      'location',
      'tags',
    ]);
  });

  test('saving an untouched form goes back without a write', async ({
    page,
  }) => {
    const id = await seed();
    const sent = patches(page);
    await openEdit(page, id);
    await save(page).click();
    await expect(page).toHaveURL(`/candidates/${id}`);
    expect(sent).toHaveLength(0);
  });

  test('another save wins: the warning keeps the input until «Оновити»', async ({
    page,
  }, testInfo) => {
    const id = await seed();
    await openEdit(page, id);
    await field(page, f.location).fill('Одеса');
    await patchByApi(id, { location: 'Харків' });
    await save(page).click();
    const alert = page
      .getByRole('alert')
      .filter({ hasText: t.edit.toast.stale });
    await expect(alert).toBeVisible();
    await expect(field(page, f.location)).toHaveValue('Одеса');
    await expect(save(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(save(page)).toHaveAccessibleDescription(
      t.edit.stale.saveReason,
    );
    await expectTouchTarget(
      testInfo,
      alert.getByRole('button', { name: t.edit.stale.reload }),
    );
    await checkAccessibility(page, testInfo);
    await shotBothThemes(page, testInfo, '104-recruiter-candidate-edit-stale');
    await alert.getByRole('button', { name: t.edit.stale.reload }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: t.edit.stale.confirmAction })
      .click();
    await expect(field(page, f.location)).toHaveValue('Харків');
    await expect(alert).toHaveCount(0);
    await field(page, f.location).fill('Одеса');
    await save(page).click();
    await expect(page).toHaveURL(`/candidates/${id}`);
  });

  test('a saved change whose answer was lost is recognised on retry', async ({
    page,
  }) => {
    const id = await seed();
    let lost = false;
    await page.route(PATCH_API, async (route) => {
      if (route.request().method() !== 'PATCH' || lost) return route.fallback();
      lost = true;
      await route.fetch();
      await route.abort('connectionfailed');
    });
    await openEdit(page, id);
    await field(page, f.phone).fill('067 999 88 77');
    await save(page).click();
    const offline = toastWith(page, f.toast.noConnection);
    await offline.getByRole('button', { name: f.toast.retry }).click();
    await expect(toastWith(page, t.edit.saved)).toBeVisible();
    await expect(page).toHaveURL(`/candidates/${id}`);
  });

  test('confirms a save that answers after the user left', async ({ page }) => {
    const id = await seed();
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(PATCH_API, async (route) => {
      if (route.request().method() === 'PATCH') await held;
      await route.fallback();
    });
    await openEdit(page, id);
    await field(page, f.location).fill('Дніпро');
    await save(page).click();
    await expect(save(page)).toHaveAttribute('aria-busy', 'true');
    await page.getByRole('link', { name: f.leave }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: messages.common.leaveConfirm })
      .click();
    await expect(page).toHaveURL(`/candidates/${id}`);
    answer();
    await expect(toastWith(page, t.edit.saved)).toBeVisible();
  });

  test('a key of another candidate is refused [STORY-CAND-02-1]', async ({
    page,
  }, testInfo) => {
    const id = await seed();
    const other = await createByApi({
      fullName: 'Інший Кандидат',
      email: address('other'),
    });
    await openEdit(page, id);
    await field(page, f.email).fill(address('other'));
    await save(page).click();
    const alert = page.getByRole('alert').filter({ hasText: t.dedupe.visible });
    await expect(
      alert.getByRole('link', { name: t.dedupe.open }),
    ).toHaveAttribute('href', `/candidates/${other}`);
    await expect(field(page, f.email)).toHaveValue(address('other'));
    await expectTouchTarget(
      testInfo,
      alert.getByRole('link', { name: t.dedupe.open }),
    );
    await checkAccessibility(page, testInfo);
    await shotBothThemes(
      page,
      testInfo,
      '108-recruiter-candidate-edit-duplicate',
    );
  });
});

for (const [user, allowed] of [
  ['head.recruiter.gambling@demo', true],
  ['admin@demo', true],
  ['recruiter2.gambling@demo', false],
  ['vasyl.tl@demo', false],
  ['head.hr@demo', false],
  ['hr@demo', false],
  ['finance@demo', false],
] as const) {
  test.describe(`${user} and another owner’s candidate [D159]`, () => {
    test.use({ storageState: sessionFile(user) });

    test(allowed ? 'may edit' : 'may not edit', async ({ page }) => {
      const id = await seed();
      if (allowed) {
        await openHydrated(page, `/candidates/${id}`);
        await editLink(page).click();
        await expect(field(page, f.location)).toHaveValue('Київ');
        return;
      }
      await page.goto(`/candidates/${id}`);
      await expect(editLink(page)).toHaveCount(0);
      const response = await page.goto(`/candidates/${id}/edit`);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('textbox', { name: f.fullName })).toHaveCount(
        0,
      );
    });
  });
}
