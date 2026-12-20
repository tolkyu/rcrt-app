import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { closeButton, toastWith } from '../support/toast';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  freezeWallClockValues,
  installFixedClock,
  viewportOf,
} from './screens';
import { createCandidate, removeCandidate } from './support/candidates';
import { moreActions, openCollapsedAction } from './support/card-actions';

const actions = messages.candidates.actions;
const former = messages.candidates.former;
const merge = messages.candidates.merge;
const OLDER = 'Петро Іваненко';
const NEWER = 'Петро Іваненко (дубль)';
const SEARCH = 'Злиттєва перевірка';
const PINNED_NUMBERS = ['41', '42'] as const;

function pinNumbers(
  value: unknown,
  pins: ReadonlyMap<string, string>,
): unknown {
  if (Array.isArray(value)) return value.map((item) => pinNumbers(item, pins));
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).map(([key, item]) => [
    key,
    pinNumbers(item, pins),
  ]);
  const record = Object.fromEntries(entries) as Record<string, unknown>;
  const pinned =
    typeof record.id === 'string' ? pins.get(record.id) : undefined;
  return pinned && 'publicNo' in record
    ? { ...record, publicNo: pinned }
    : record;
}

const shot = async (
  page: Page,
  info: TestInfo,
  name: string,
  theme = 'light',
) => {
  await expectNoWallClock(page);
  await expectCvSettled(page);
  await captureScreen(
    page,
    info,
    `${name}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

async function openRare(page: Page, name: string) {
  await moreActions(page).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

const dialog = (page: Page, name: string) =>
  page.getByRole('alertdialog', { name });

test.describe('former employee and merge: Admin [STORY-CAND-05-1, STORY-CAND-02-3]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  let created: string[] = [];

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    for (const id of created) await removeCandidate(id);
    created = [];
  });

  test('sets and clears the flag, then merges the duplicate into the older record [SHOT-01..03]', async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const olderName = SEARCH;
    const newerName = `${SEARCH} дубль`;
    const older = await createCandidate(olderName);
    const newer = await createCandidate(newerName);
    created = [newer, older];
    await installFixedClock(
      page,
      [
        [newerName, NEWER],
        [olderName, OLDER],
      ],
      { wallClock: true },
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const stamps: Record<string, string> = {
      [older]: '2026-09-01T09:00:00.000Z',
      [newer]: '2026-09-15T09:00:00.000Z',
    };
    const pins = new Map([
      [older, PINNED_NUMBERS[0]],
      [newer, PINNED_NUMBERS[1]],
    ]);
    await page.route(
      (url) => url.pathname.startsWith('/api/v1/candidates'),
      async (route) => {
        const response = await route.fetch();
        const text = freezeWallClockValues(await response.text())
          .replaceAll(newerName, NEWER)
          .replaceAll(olderName, OLDER);
        const body = JSON.parse(text) as { id?: string; createdAt?: string };
        const stamp = body.id ? stamps[body.id] : undefined;
        const stamped =
          stamp && body.createdAt ? { ...body, createdAt: stamp } : body;
        await route.fulfill({
          response,
          body: JSON.stringify(pinNumbers(stamped, pins)),
        });
      },
    );

    await openHydrated(page, `/candidates/${newer}`);
    await openRare(page, actions.setFormerEmployee);
    const set = dialog(page, former.set.title);
    await set.getByLabel(new RegExp(former.leftOn)).fill('2026-10-01');
    await checkAccessibility(page, info);
    await shot(page, info, '116-candidate-former-employee-set');
    await set.getByRole('button', { name: former.set.confirm }).click();
    await expect(set).toHaveCount(0);
    await expect(
      page.getByText(former.set.done, { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Дата звільнення: 01.10.2026')).toBeVisible();
    await expect(moreActions(page)).toBeFocused();
    await shot(page, info, '116-candidate-former-employee-badge');

    await closeButton(toastWith(page, former.set.done)).click();
    await expect(toastWith(page, former.set.done)).toHaveCount(0);
    await openRare(page, actions.clearFlag);
    const clear = dialog(page, former.clear.title);
    await clear
      .getByRole('textbox', { name: new RegExp(former.reason) })
      .fill('Позначку поставлено помилково');
    await shot(page, info, '116-candidate-former-employee-clear');
    await clear.getByRole('button', { name: former.clear.confirm }).click();
    await expect(clear).toHaveCount(0);
    await expect(page.getByText('Дата звільнення: 01.10.2026')).toHaveCount(0);

    await openHydrated(page, `/candidates/${newer}`);
    await openRare(page, actions.merge);
    const form = dialog(page, merge.title);
    await form
      .getByRole('searchbox', { name: new RegExp(merge.search) })
      .fill(SEARCH);
    await form
      .getByRole('list', { name: merge.results })
      .getByRole('button')
      .click();
    await expect(form.getByText(merge.stays)).toBeVisible();
    await expect(form.getByText(merge.irreversible)).toBeVisible();
    await form
      .getByRole('textbox', { name: new RegExp(merge.reason) })
      .fill('Та сама людина, два записи');
    await checkAccessibility(page, info);
    await shot(page, info, '117-candidate-merge-filled');
    if (viewportOf(info) === 'desktop') {
      await page.evaluate(() => document.documentElement.classList.add('dark'));
      await shot(page, info, '117-candidate-merge-filled', 'dark');
      await page.evaluate(() =>
        document.documentElement.classList.remove('dark'),
      );
    }
    await form.getByRole('button', { name: merge.confirm }).click();
    await expect(page).toHaveURL(new RegExp(`/candidates/${older}`));
    await expect(page.getByText(merge.done, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: OLDER }),
    ).toBeVisible();
    const gone = await page.request.get(`/api/v1/candidates/${newer}`);
    expect(gone.status()).toBe(404);
  });
});

test.describe('merge refusal: Head Recruiter [STORY-CAND-02-3]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  let created: string[] = [];

  test.afterEach(async () => {
    for (const id of created) await removeCandidate(id);
    created = [];
  });

  test('names the active applications of one group and writes nothing', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const token = randomUUID().slice(0, 8);
    created = [
      await createCandidate(`Злиття ${token}`),
      await createCandidate(`Злиття ${token} дубль`),
    ];
    await installFixedClock(page, [], { wallClock: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/v1/candidates/*/merge', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'urn:hris:problem:conflict',
          title: 'Conflict',
          status: 409,
          code: 'MERGE_ACTIVE_SAME_GROUP',
        }),
      }),
    );
    await openHydrated(page, `/candidates/${created[0]}`);
    await openRare(page, actions.merge);
    const form = dialog(page, merge.title);
    await form
      .getByRole('searchbox', { name: new RegExp(merge.search) })
      .fill(token);
    await form
      .getByRole('list', { name: merge.results })
      .getByRole('button')
      .click();
    await form
      .getByRole('textbox', { name: new RegExp(merge.reason) })
      .fill('Та сама людина');
    await form.getByRole('button', { name: merge.confirm }).click();
    await expect(form.getByRole('alert')).toContainText(merge.error.sameGroup);
    await checkAccessibility(page, info);
    await form.getByRole('button', { name: messages.common.cancel }).click();
    await expect(moreActions(page)).toBeFocused();
  });
});

test.describe('former employee and merge: Recruiter [STORY-CAND-05-1, negative]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('offers the flag on an own candidate and neither merge nor clear', async ({
    page,
  }) => {
    await openHydrated(
      page,
      `/candidates/${demoCandidateId('ihor-bondarenko')}`,
    );
    await moreActions(page).click();
    await expect(
      page.getByRole('menuitem', { name: actions.setFormerEmployee }),
    ).toBeVisible();
    for (const name of [actions.merge, actions.clearFlag])
      await expect(page.getByRole('menuitem', { name })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await openCollapsedAction(page, actions.addToVacancy);
    await expect(
      page.getByRole('dialog', { name: messages.applications.add.title }),
    ).toBeVisible();
  });
});
