import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { captureScreen, viewportOf } from './screens';
import { freezeGalleryClock } from './support/vacancy-gallery';

const t = messages.candidates.delete;
const action = messages.candidates.actions.delete;
const HEAD = 'head.recruiter.gambling@demo';
const IHOR = demoCandidateId('ihor-bondarenko');

const shot = (page: Page, info: TestInfo, state: string, theme: string) =>
  captureScreen(
    page,
    info,
    `98-head-recruiter-candidate-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );

const trigger = (page: Page) =>
  page.getByRole('button', { name: action, exact: true });
const dialogOf = (page: Page) => page.getByRole('alertdialog');

async function openDialog(page: Page) {
  await trigger(page).click();
  await expect(
    dialogOf(page).getByRole('heading', { name: t.title }),
  ).toBeVisible();
}

test.describe('delete a candidate: head recruiter [STORY-CAND-DEL-1, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let created: string | undefined;

  test.afterEach(async ({ page }) => {
    if (!created) return;
    await page.request.post(`/api/v1/candidates/${created}/delete`, {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: { expectedVersion: 1, reason: 'Прибирання після тесту' },
    });
    created = undefined;
  });

  test('asks for a reason, returns focus on cancel and explains an active application', async ({
    page,
    isMobile,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page);
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(trigger(page)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-action', 'light');

    await openDialog(page);
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: t.confirm });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-dialog', 'light');
    await dialog.getByRole('button', { name: t.keep }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger(page)).toBeFocused();

    await openDialog(page);
    await dialog.getByRole('textbox').fill('Дубль запису з імпорту');
    await confirm.click();
    await expect(dialog.getByText(t.error.blocked)).toBeVisible();
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-blocked', 'light');

    if (!isMobile) {
      await page
        .context()
        .addCookies([
          { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
        ]);
      await openHydrated(page, `/candidates/${IHOR}`);
      await openDialog(page);
      await shot(page, info, 'delete-dialog', 'dark');
    }
  });

  test('deletes a record, keeps the list filters and leaves a 404 behind', async ({
    page,
  }) => {
    const verticals = (await (
      await page.request.get('/api/v1/verticals')
    ).json()) as { items: { id: string; name: string }[] };
    const name = `Видалення ${randomUUID().slice(0, 8)}`;
    const response = await page.request.post('/api/v1/candidates', {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: {
        verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!
          .id,
        fullName: name,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    const { id } = (await response.json()) as { id: string };
    created = id;

    await openHydrated(page, `/candidates/${id}?source=DJINNI`);
    await openDialog(page);
    const dialog = dialogOf(page);
    await dialog.getByRole('textbox').fill('Помилковий запис');
    await dialog.getByRole('button', { name: t.confirm }).click();
    await expect(page).toHaveURL(/\/candidates\?source=DJINNI$/);
    await expect(page.getByText(t.done)).toBeVisible();

    const gone = await page.goto(`/candidates/${id}`);
    expect(gone?.status()).toBe(404);
    expect(await page.content()).not.toContain(name);
  });
});

test.describe('delete a candidate: recruiter [STORY-CAND-DEL-1]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('gets no delete action on an own candidate', async ({ page }) => {
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(trigger(page)).toHaveCount(0);
  });
});
