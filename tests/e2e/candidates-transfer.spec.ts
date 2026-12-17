import { randomUUID } from 'node:crypto';
import {
  expect,
  request as apiRequests,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
} from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  installFixedClock,
  viewportOf,
  expectNoWallClock,
  freezeWallClockValues,
  expectCvSettled,
} from './screens';
import {
  collapsedActionTarget,
  moreActions,
  openCollapsedAction,
} from './support/card-actions';

const t = messages.candidates.transfer;
const SHOT_NAME = 'Петро Іваненко';

const shot = async (
  page: Page,
  info: TestInfo,
  state: string,
  theme = 'light',
) => {
  await expectNoWallClock(page);
  await expectCvSettled(page);
  await captureScreen(
    page,
    info,
    `114-candidate-transfer-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

async function asAdmin<T>(run: (admin: APIRequestContext) => Promise<T>) {
  const admin = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('admin@demo'),
    extraHTTPHeaders: MUTATION_HEADERS,
  });
  try {
    return await run(admin);
  } finally {
    await admin.dispose();
  }
}

async function createCandidate(name: string) {
  return asAdmin(async (admin) => {
    const verticals = (await (await admin.get('/api/v1/verticals')).json()) as {
      items: { id: string; name: string }[];
    };
    const response = await admin.post('/api/v1/candidates', {
      headers: { 'idempotency-key': randomUUID() },
      data: {
        verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!
          .id,
        fullName: name,
        sourceChannel: 'DJINNI',
        sourcerId: await headId(),
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  });
}

async function headId() {
  const head = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('head.recruiter.gambling@demo'),
  });
  try {
    const me = (await (await head.get('/api/v1/me')).json()) as {
      user: { id: string };
    };
    return me.user.id;
  } finally {
    await head.dispose();
  }
}

const removeCandidate = (id: string) =>
  asAdmin(async (admin) => {
    const card = (await (
      await admin.get(`/api/v1/candidates/${id}`)
    ).json()) as {
      version: number;
    };
    const removed = await admin.post(`/api/v1/candidates/${id}/delete`, {
      headers: { 'idempotency-key': randomUUID() },
      data: {
        expectedVersion: card.version,
        reason: 'Прибирання після тесту',
      },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
  });

const label = messages.candidates.actions.transfer;
const action = (page: Page) => collapsedActionTarget(page, label);
const openTransfer = (page: Page) => openCollapsedAction(page, label);
const dialog = (page: Page) => page.getByRole('alertdialog', { name: t.title });

async function fill(page: Page) {
  const form = dialog(page);
  await form.getByRole('combobox', { name: new RegExp(t.vertical) }).click();
  await page.getByRole('option', { name: 'Крипто' }).click();
  await form.getByRole('combobox', { name: new RegExp(t.owner) }).click();
  await page.getByRole('option').first().click();
  await form
    .getByRole('textbox', { name: new RegExp(t.reason) })
    .fill('Кандидат переходить до Крипто, де є відповідна вакансія');
}

async function darkTheme(page: Page) {
  await page
    .context()
    .addCookies([
      { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
    ]);
}

test.describe('transfer to another vertical: Admin [STORY-CAND-06-1, CAND-06, D50]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  let candidate: string | undefined;

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (candidate) await removeCandidate(candidate);
    candidate = undefined;
  });

  test('transfers, keeps the card and shows the history row [SHOT-01..03]', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const name = `Перенесення ${randomUUID().slice(0, 8)}`;
    await installFixedClock(page, [[name, SHOT_NAME]], { wallClock: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(
      (url) => url.pathname.startsWith('/api/v1/candidates/'),
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: freezeWallClockValues(await response.text()).replaceAll(
            name,
            SHOT_NAME,
          ),
        });
      },
    );
    candidate = await createCandidate(name);

    await openHydrated(page, `/candidates/${candidate}`);
    await darkTheme(page);
    if (viewportOf(info) === 'desktop') {
      await openHydrated(page, `/candidates/${candidate}`);
      await openTransfer(page);
      await fill(page);
      await shot(page, info, 'filled', 'dark');
    }
    await page.context().clearCookies({ name: 'theme' });

    await openHydrated(page, `/candidates/${candidate}`);
    await openTransfer(page);
    await expect(dialog(page)).toBeVisible();
    await expect(
      dialog(page).getByRole('combobox', { name: new RegExp(t.vertical) }),
    ).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'empty');
    await fill(page);
    await shot(page, info, 'filled');
    await dialog(page).getByRole('button', { name: t.confirm }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(t.done, { exact: true })).toBeVisible();
    if (viewportOf(info) === 'mobile')
      await page
        .getByRole('radio', { name: messages.candidates.card.tabs.history })
        .click();
    await expect(
      page.getByText(messages.candidates.history.events.verticalTransferred),
    ).toBeVisible();
    await shot(page, info, 'history');
  });
});

test.describe('transfer to another vertical: Head Recruiter [STORY-CAND-06-1, D144]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  let candidate: string | undefined;

  test.afterEach(async () => {
    if (candidate) await removeCandidate(candidate);
    candidate = undefined;
  });

  test('returns to the list once the card is out of reach', async ({
    page,
  }) => {
    candidate = await createCandidate(
      `Перенесення ${randomUUID().slice(0, 8)}`,
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await openTransfer(page);
    await fill(page);
    await dialog(page).getByRole('button', { name: t.confirm }).click();
    await expect(page).toHaveURL(/\/candidates(\?|$)/);
    await expect(page.getByText(t.done, { exact: true })).toBeVisible();
    const gone = await page.request.get(`/api/v1/candidates/${candidate}`);
    expect(gone.status()).toBe(404);
  });

  test('shows the refusal for an active application and writes nothing', async ({
    page,
  }, info) => {
    await installFixedClock(page, [], { wallClock: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const busy = demoCandidateId('ihor-bondarenko');
    await openHydrated(page, `/candidates/${busy}`);
    await openTransfer(page);
    await fill(page);
    await dialog(page).getByRole('button', { name: t.confirm }).click();
    await expect(dialog(page).getByRole('alert')).toContainText(t.error.active);
    await shot(page, info, 'active-application');
    await dialog(page)
      .getByRole('button', { name: messages.common.cancel })
      .click();
    await expect(action(page)).toBeFocused();
  });
});

test.describe('card header actions on a phone and a desktop [CAND-06, D-mobile]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('keeps one primary action and one menu on a phone, one row on a desktop', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await installFixedClock(page, [], { wallClock: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const actions = messages.candidates.actions;
    const collapsed = [actions.addToVacancy, label, actions.delete];
    const url = `/candidates/${demoCandidateId('ihor-bondarenko')}`;
    const edit = page.getByRole('link', { name: actions.edit, exact: true });
    await openHydrated(page, url);
    await expect(edit).toBeVisible();
    if (viewportOf(info) === 'desktop') {
      await expect(moreActions(page)).toBeHidden();
      const tops = [(await edit.boundingBox())!.y];
      for (const name of collapsed)
        tops.push(
          (await page.getByRole('button', { name, exact: true }).boundingBox())!
            .y,
        );
      expect(new Set(tops.map(Math.round)).size).toBe(1);
      return;
    }
    for (const name of collapsed)
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toBeHidden();
    const more = moreActions(page);
    expect(Math.round((await more.boundingBox())!.y)).toBe(
      Math.round((await edit.boundingBox())!.y),
    );
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await checkAccessibility(page, info);
    await expect(
      page.getByRole('button', { name: messages.candidates.cv.upload }),
    ).toBeVisible();
    await shot(page, info, 'header');

    await more.focus();
    await page.keyboard.press('Enter');
    const items = page.getByRole('menuitem');
    await expect(items).toHaveText(collapsed);
    await expect(items.first()).toBeFocused();
    await shot(page, info, 'actions-menu');
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await dialog(page)
      .getByRole('button', { name: messages.common.cancel })
      .click();
    await expect(more).toBeFocused();

    await darkTheme(page);
    await openHydrated(page, url);
    await expect(
      page.getByRole('button', { name: messages.candidates.cv.upload }),
    ).toBeVisible();
    await shot(page, info, 'header', 'dark');
    await moreActions(page).click();
    await expect(items.first()).toBeVisible();
    await shot(page, info, 'actions-menu', 'dark');
  });
});

test.describe('card header with two actions: Recruiter [CAND-06, D-mobile]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('shows both actions inline and no menu', async ({ page }) => {
    await openHydrated(
      page,
      `/candidates/${demoCandidateId('ihor-bondarenko')}`,
    );
    await expect(
      page.getByRole('link', {
        name: messages.candidates.actions.edit,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: messages.candidates.actions.addToVacancy,
        exact: true,
      }),
    ).toBeVisible();
    await expect(moreActions(page)).toHaveCount(0);
  });
});

test.describe('transfer to another vertical: Recruiter [STORY-CAND-06-1, negative]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('has no action and the server refuses', async ({ page }) => {
    const busy = demoCandidateId('ihor-bondarenko');
    await openHydrated(page, `/candidates/${busy}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: label, exact: true }),
    ).toHaveCount(0);
    const refused = await page.request.get(
      `/api/v1/candidates/${busy}/transfer-options`,
    );
    expect(refused.status()).toBe(403);
  });
});
