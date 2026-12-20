import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  freezeWallClockValues,
  installFixedClock,
  viewportOf,
} from './screens';
import { freezeGalleryClock } from './support/vacancy-gallery';

const files = messages.candidates.files;
const cv = messages.candidates.cv;
const dialog = files.removeDialog;
const HEAD = 'head.recruiter.gambling@demo';
const IHOR = demoCandidateId('ihor-bondarenko');
const PDF = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF_TYPE = 'application/pdf';
const SHOT_NAME = 'Петро Іваненко';
const LISTED = '44444444-4444-4444-8444-444444444444';

const listing = {
  canUpload: true,
  cvVersions: [],
  attachments: [
    {
      fileId: LISTED,
      mime: 'image/png',
      size: 1_572_864,
      filename: 'Диплом Іваненко Петро.png',
      previewable: false,
      createdAt: '2026-12-10T09:30:00.000Z',
      canRemove: true,
    },
    {
      fileId: '55555555-5555-4555-8555-555555555555',
      mime: PDF_TYPE,
      size: 184_320,
      filename: 'Тестове завдання.pdf',
      previewable: true,
      createdAt: '2026-12-01T11:05:00.000Z',
      canRemove: false,
    },
  ],
};

const section = (page: Page) => page.getByTestId('attachments-section');
const rows = (page: Page) => page.getByTestId('attachment');
const fileInput = (page: Page) => page.getByTestId('attachment-file-input');
const removeButton = (page: Page, name: string) =>
  page.getByRole('button', {
    name: files.removeLabel.replace('{name}', name),
  });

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
    `97-candidate-files-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

async function createCandidate(request: APIRequestContext, name?: string) {
  const verticals = (await (await request.get('/api/v1/verticals')).json()) as {
    items: { id: string; name: string }[];
  };
  const response = await request.post('/api/v1/candidates', {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data: {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName: name ?? `Файли ${randomUUID().slice(0, 8)}`,
      sourceChannel: 'DJINNI',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function shotCandidate(page: Page) {
  const name = `Файли ${randomUUID().slice(0, 8)}`;
  await installFixedClock(page, [[name, SHOT_NAME]], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(
    (url) =>
      url.pathname.startsWith('/api/v1/candidates/') &&
      !url.pathname.includes('/files'),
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
  return createCandidate(page.request, name);
}

const removeCandidate = (request: APIRequestContext, id: string) =>
  request.post(`/api/v1/candidates/${id}/delete`, {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data: { expectedVersion: 1, reason: 'Прибирання після тесту' },
  });

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', {
      configurable: true,
      get: () => true,
    });
  }),
);

test.describe('Files block [STORY-CAND-01-3, D141, D158]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let candidate: string | undefined;

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (candidate) await removeCandidate(page.request, candidate);
    candidate = undefined;
  });

  test('uploads, previews a PDF, downloads, and removes after a confirmation', async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    candidate = await createCandidate(page.request);
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(page.getByTestId('attachments-empty')).toHaveText(files.empty);
    await checkAccessibility(page, info);

    await fileInput(page).setInputFiles({
      name: 'Завдання.pdf',
      mimeType: PDF_TYPE,
      buffer: PDF,
    });
    await expect(page.getByText(files.uploaded)).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await fileInput(page).setInputFiles({
      name: 'Диплом.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText('Диплом.png');
    await expect(rows(page).first()).toContainText(cv.unscanned);
    await expect(rows(page).nth(1)).not.toContainText(cv.unscanned);
    await expect(page.getByTestId('cv-empty')).toBeVisible();
    await checkAccessibility(page, info);

    await page
      .getByRole('button', {
        name: files.previewLabel.replace('{name}', 'Завдання.pdf'),
      })
      .click();
    await expect(
      page.getByTitle(files.previewTitle.replace('{name}', 'Завдання.pdf')),
    ).toHaveAttribute('src', /\/object\/sign\/attachment\//);
    await page.getByRole('button', { name: cv.previewClose }).click();

    const download = page.waitForEvent('download', (event) =>
      event.url().includes('download='),
    );
    await page
      .getByRole('button', {
        name: files.downloadLabel.replace('{name}', 'Диплом.png'),
      })
      .click();
    expect((await download).suggestedFilename()).toBe('Диплом.png');

    await removeButton(page, 'Диплом.png').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alertdialog')).toContainText('Диплом.png');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(removeButton(page, 'Диплом.png')).toBeFocused();

    const deletes: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'DELETE') deletes.push(request.url());
    });
    await removeButton(page, 'Диплом.png').click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: dialog.confirm })
      .dblclick();
    await expect(page.getByText(dialog.done)).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    expect(deletes).toHaveLength(1);
    await expect(
      section(page).getByRole('heading', { name: files.title }),
    ).toBeFocused();
  });

  test('says that the file is already removed and refreshes the list', async ({
    page,
  }) => {
    candidate = await createCandidate(page.request);
    await openHydrated(page, `/candidates/${candidate}`);
    await fileInput(page).setInputFiles({
      name: 'Завдання.pdf',
      mimeType: PDF_TYPE,
      buffer: PDF,
    });
    await expect(rows(page)).toHaveCount(1);
    await removeButton(page, 'Завдання.pdf').click();
    const listed = (await (
      await page.request.get(`/api/v1/candidates/${candidate}/files`)
    ).json()) as { attachments: { fileId: string }[] };
    const removed = await page.request.delete(
      `/api/v1/candidates/${candidate}/files/${listed.attachments[0]!.fileId}`,
      { headers: MUTATION_HEADERS, data: {} },
    );
    expect(removed.status(), await removed.text()).toBe(200);
    const alert = page.getByRole('alertdialog');
    await alert.getByRole('button', { name: dialog.confirm }).click();
    await expect(alert.getByRole('alert')).toHaveText(
      dialog.error.alreadyRemoved,
    );
    await expect(
      alert.getByRole('button', { name: dialog.confirm }),
    ).toHaveAttribute('aria-disabled', 'true');
    await alert.getByRole('button', { name: dialog.keep }).click();
    await expect(page.getByTestId('attachments-empty')).toBeVisible();
    await expect(
      section(page).getByRole('heading', { name: files.title }),
    ).toBeFocused();
  });

  test('shows the empty block, the list, the confirmation and its errors', async ({
    page,
  }, info) => {
    candidate = await shotCandidate(page);
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(page.getByTestId('attachments-empty')).toBeVisible();
    await shot(page, info, 'empty');

    await page.route('**/api/v1/candidates/*/files', (route) =>
      route.fulfill({ json: listing }),
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(rows(page)).toHaveCount(2);
    await checkAccessibility(page, info);
    await shot(page, info, 'list');

    await page.route(`**/api/v1/candidates/*/files/${LISTED}`, (route) =>
      route.fulfill({
        status: 401,
        json: { code: 'MFA_REQUIRED', message: 'mfa', requestId: 'e2e' },
      }),
    );
    await removeButton(page, listing.attachments[0]!.filename).click();
    const alert = page.getByRole('alertdialog');
    await expect(alert).toBeVisible();
    await shot(page, info, 'remove-confirm');
    await alert.getByRole('button', { name: dialog.confirm }).click();
    await expect(alert.getByRole('alert')).toHaveText(dialog.error.mfa);
    await shot(page, info, 'remove-error');
    await alert.getByRole('button', { name: dialog.keep }).click();

    await page
      .context()
      .addCookies([
        { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
      ]);
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(rows(page)).toHaveCount(2);
    await shot(page, info, 'list', 'dark');
  });
});

test.describe('Files block: team lead [STORY-CAND-01-3, D48]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('sees the block with no upload and no removal control', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(
      section(page).getByRole('heading', { name: files.title }),
    ).toBeVisible();
    await expect(page.getByTestId('attachments-empty')).toBeVisible();
    await expect(page.getByTestId('attachment-dropzone')).toHaveCount(0);
    await checkAccessibility(page, info);
  });
});
