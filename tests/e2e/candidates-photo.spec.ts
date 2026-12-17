import { randomUUID } from 'node:crypto';
import {
  expect,
  request as apiRequests,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import sharp from 'sharp';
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

const t = messages.candidates.photo;
const HEAD = 'head.recruiter.gambling@demo';
const ROUTED = demoCandidateId('routed-chain');
const SHOT_NAME = 'Петро Іваненко';
const STORAGE = new URL(process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321')
  .origin;

const png = (background: string) =>
  sharp({ create: { width: 240, height: 240, channels: 3, background } })
    .png()
    .toBuffer();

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
    `113-candidate-photo-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

async function createCandidate(request: APIRequestContext, name: string) {
  const verticals = (await (await request.get('/api/v1/verticals')).json()) as {
    items: { id: string; name: string }[];
  };
  const response = await request.post('/api/v1/candidates', {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data: {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName: name,
      sourceChannel: 'DJINNI',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

const removeCandidate = async (request: APIRequestContext, id: string) => {
  const card = (await (
    await request.get(`/api/v1/candidates/${id}`)
  ).json()) as { version: number };
  await request.post(`/api/v1/candidates/${id}/delete`, {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data: { expectedVersion: card.version, reason: 'Прибирання після тесту' },
  });
};

async function asHead<T>(run: (head: APIRequestContext) => Promise<T>) {
  const head = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile(HEAD),
    extraHTTPHeaders: MUTATION_HEADERS,
  });
  try {
    return await run(head);
  } finally {
    await head.dispose();
  }
}

const versionOf = async (request: APIRequestContext, id: string) =>
  (
    (await (await request.get(`/api/v1/candidates/${id}`)).json()) as {
      version: number;
    }
  ).version;

async function uploadPhoto(request: APIRequestContext, candidateId: string) {
  const bytes = await png('#336699');
  const intent = await request.post('/api/v1/files/upload-intents', {
    data: {
      purpose: 'photo',
      entityType: 'candidate',
      entityId: candidateId,
      filename: 'face.png',
      size: bytes.length,
      mime: 'image/png',
      expectedVersion: await versionOf(request, candidateId),
    },
  });
  expect(intent.status(), await intent.text()).toBe(201);
  const { fileId, uploadUrl } = (await intent.json()) as {
    fileId: string;
    uploadUrl: string;
  };
  const sent = await request.put(uploadUrl, {
    headers: { 'content-type': 'image/png' },
    data: bytes,
  });
  expect(sent.ok()).toBe(true);
  const done = await request.post(`/api/v1/files/${fileId}/complete`, {
    headers: { 'content-type': 'application/json' },
  });
  expect(done.ok(), await done.text()).toBe(true);
}

const photo = (page: Page) => page.getByTestId('candidate-photo');
const input = (page: Page) => page.getByTestId('photo-file-input');
const trigger = (page: Page) => page.getByRole('button', { name: t.menu });
const item = (page: Page, name: string) =>
  page
    .getByRole('menuitem', { name })
    .or(
      page.getByRole('dialog', { name: t.menu }).getByRole('button', { name }),
    );
const confirmation = (page: Page) =>
  page.getByRole('alertdialog', { name: t.removeTitle });
const loaded = (page: Page) =>
  expect
    .poll(() =>
      photo(page).evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);

async function darkTheme(page: Page) {
  await page
    .context()
    .addCookies([
      { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
    ]);
}

test.describe('candidate photo: editor [STORY-CAND-01-4, D57, D141]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let candidate: string | undefined;

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (candidate) await removeCandidate(page.request, candidate);
    candidate = undefined;
  });

  test('adds, replaces and removes the photo', async ({ page }) => {
    test.setTimeout(180_000);
    candidate = await createCandidate(
      page.request,
      `Фото ${randomUUID().slice(0, 8)}`,
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(photo(page)).toHaveCount(0);

    const target = await trigger(page).boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(64);
    expect(target!.height).toBeGreaterThanOrEqual(64);
    await trigger(page).click();
    await expect(item(page, t.add)).toBeVisible();
    await expect(item(page, t.remove)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await input(page).setInputFiles({
      name: 'face.png',
      mimeType: 'image/png',
      buffer: await png('#336699'),
    });
    await expect(page.getByText(t.saved)).toBeVisible();
    await loaded(page);
    const first = await photo(page).getAttribute('src');

    await input(page).setInputFiles({
      name: 'face.png',
      mimeType: 'image/png',
      buffer: await png('#993366'),
    });
    await expect.poll(() => photo(page).getAttribute('src')).not.toBe(first);
    await loaded(page);

    await trigger(page).click();
    await item(page, t.remove).click();
    const dialog = confirmation(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: messages.common.cancel }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
    await loaded(page);

    await trigger(page).click();
    await item(page, t.remove).click();
    await dialog.getByRole('button', { name: t.removeConfirm }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(t.removed)).toBeVisible();
    await expect(photo(page)).toHaveCount(0);
  });

  test('refuses a GIF, and a broken image on the server', async ({ page }) => {
    candidate = await createCandidate(
      page.request,
      `Фото ${randomUUID().slice(0, 8)}`,
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await input(page).setInputFiles({
      name: 'a.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from('GIF89a'),
    });
    await expect(page.getByText(t.errors.typeNotAllowed)).toBeVisible();
    await input(page).setInputFiles({
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not an image at all'),
    });
    await expect(page.getByText(t.errors.contentMismatch)).toBeVisible();
    await expect(photo(page)).toHaveCount(0);
  });

  test('shows the initials, the menu and the photo in both themes [SHOT-01..03]', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const name = `Фото ${randomUUID().slice(0, 8)}`;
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
    await page.route(`${STORAGE}/**`, async (route) =>
      route.fulfill({ response: await route.fetch() }),
    );
    candidate = await createCandidate(page.request, name);
    await openHydrated(page, `/candidates/${candidate}`);
    await checkAccessibility(page, info);
    await shot(page, info, 'initials');
    await trigger(page).click();
    await expect(item(page, t.add)).toBeVisible();
    await shot(page, info, 'menu-add');

    const id = candidate;
    await asHead((head) => uploadPhoto(head, id));
    await openHydrated(page, `/candidates/${candidate}`);
    await loaded(page);
    await checkAccessibility(page, info);
    await shot(page, info, 'shown');
    await trigger(page).click();
    await expect(item(page, t.remove)).toBeVisible();
    await shot(page, info, 'menu-replace');
    await item(page, t.remove).click();
    await expect(confirmation(page)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'remove-confirm');

    await darkTheme(page);
    await openHydrated(page, `/candidates/${candidate}`);
    await loaded(page);
    await shot(page, info, 'shown', 'dark');
    if (viewportOf(info) === 'desktop') {
      await trigger(page).click();
      await item(page, t.remove).click();
      await expect(confirmation(page)).toBeVisible();
      await shot(page, info, 'remove-confirm', 'dark');
    }
  });
});

test.describe('candidate photo: team lead [STORY-CAND-01-4, D48, D141]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test.afterEach(async () => {
    await asHead(async (head) => {
      const version = await versionOf(head, ROUTED);
      await head.delete(
        `/api/v1/candidates/${ROUTED}/photo?expectedVersion=${version}`,
      );
    });
  });

  test('sees the photo and has no control; an upload intent is refused', async ({
    page,
  }, info) => {
    await asHead((head) => uploadPhoto(head, ROUTED));
    await installFixedClock(page, [], { wallClock: true });
    await page.route(`${STORAGE}/**`, async (route) =>
      route.fulfill({ response: await route.fetch() }),
    );
    await openHydrated(page, `/candidates/${ROUTED}`);
    await loaded(page);
    await expect(trigger(page)).toHaveCount(0);
    await expect(input(page)).toHaveCount(0);
    const refused = await page.request.post('/api/v1/files/upload-intents', {
      headers: MUTATION_HEADERS,
      data: {
        purpose: 'photo',
        entityType: 'candidate',
        entityId: ROUTED,
        filename: 'face.png',
        size: 10,
        mime: 'image/png',
        expectedVersion: 1,
      },
    });
    expect(refused.status()).toBe(403);
    await shot(page, info, 'team-lead');
  });
});
