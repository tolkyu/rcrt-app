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
import { buildZip, DOCX_ENTRIES } from '../support/zip-fixture';
import {
  captureScreen,
  installFixedClock,
  viewportOf,
  expectNoWallClock,
  freezeWallClockValues,
  expectCvSettled,
} from './screens';
import { freezeGalleryClock } from './support/vacancy-gallery';

const cv = messages.candidates.cv;
const files = messages.candidates.files;
const HEAD = 'head.recruiter.gambling@demo';
const IHOR = demoCandidateId('ihor-bondarenko');
const ROUTED = demoCandidateId('routed-chain');
const TL_FILE = 'Шевчук_CV.pdf';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const DOCX = Buffer.from(buildZip(DOCX_ENTRIES));
const PDF_TYPE = 'application/pdf';
const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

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
    `97-candidate-cv-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

const SHOT_NAME = 'Петро Іваненко';

const pdfViewer = (page: Page, enabled: boolean) =>
  page.addInitScript((value) => {
    Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', {
      configurable: true,
      get: () => value,
    });
  }, enabled);

test.beforeEach(({ page }) => pdfViewer(page, true));

async function createCandidate(request: APIRequestContext, name?: string) {
  const verticals = (await (await request.get('/api/v1/verticals')).json()) as {
    items: { id: string; name: string }[];
  };
  const response = await request.post('/api/v1/candidates', {
    headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
    data: {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName: name ?? `Резюме ${randomUUID().slice(0, 8)}`,
      sourceChannel: 'DJINNI',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function shotCandidate(page: Page) {
  const name = `Резюме ${randomUUID().slice(0, 8)}`;
  await installFixedClock(page, [[name, SHOT_NAME]], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(
    (url) =>
      url.pathname.startsWith('/api/v1/candidates/') &&
      !url.pathname.endsWith('/files'),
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

const droppedFiles = (
  page: Page,
  items: readonly (readonly [name: string, type: string, bytes: Buffer])[],
) =>
  page.evaluateHandle(
    (list) => {
      const transfer = new DataTransfer();
      for (const [name, type, bytes] of list)
        transfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
      return transfer;
    },
    items.map(([name, type, bytes]) => [name, type, [...bytes]] as const),
  );

const section = (page: Page) => page.getByTestId('cv-section');
const fileInput = (page: Page) => page.getByTestId('cv-file-input');
const versions = (page: Page) => page.getByTestId('cv-version');

const OLD = '22222222-2222-4222-8222-222222222222';
const NEW = '33333333-3333-4333-8333-333333333333';
const STORAGE = new URL(process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321')
  .origin;
const listing = {
  canUpload: true,
  cvVersions: [
    {
      fileId: NEW,
      version: 2,
      mime: DOCX_TYPE,
      size: 184_320,
      filename: 'Іваненко Петро.docx',
      previewable: false,
      createdAt: '2026-12-10T09:30:00.000Z',
    },
    {
      fileId: OLD,
      version: 1,
      mime: PDF_TYPE,
      size: 2_621_440,
      filename: 'Іваненко Петро.pdf',
      previewable: true,
      createdAt: '2026-12-01T11:05:00.000Z',
    },
  ],
};

async function useListing(page: Page, body: object = listing) {
  await page.route('**/api/v1/candidates/*/files', (route) =>
    route.fulfill({ json: body }),
  );
}

async function darkTheme(page: Page) {
  await page
    .context()
    .addCookies([
      { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
    ]);
}

test.describe('CV block: head recruiter, real upload [STORY-CAND-01-3]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let candidate: string | undefined;

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (candidate) await removeCandidate(page.request, candidate);
    candidate = undefined;
  });

  test('uploads by the button and by drop, lists the current version first, previews the PDF and downloads', async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    candidate = await createCandidate(page.request);
    const urlRequests: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/v1\/files\/[^/]+\/url/.test(request.url()))
        urlRequests.push(request.url());
    });
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(
      section(page).getByRole('heading', { name: cv.title }),
    ).toBeVisible();
    await expect(page.getByTestId('cv-empty')).toHaveText(cv.empty);
    await expect(page.getByTestId('cv-dropzone')).toBeVisible();
    await checkAccessibility(page, info);

    await fileInput(page).setInputFiles({
      name: 'Іваненко Петро.pdf',
      mimeType: PDF_TYPE,
      buffer: PDF,
    });
    await expect(page.getByText(cv.uploaded)).toBeVisible();
    await expect(versions(page)).toHaveCount(1);
    await expect(versions(page).first()).toContainText(
      cv.version.replace('{n}', '1'),
    );
    await expect(versions(page).first()).toContainText(cv.current);
    await expect(page.getByTestId('cv-filename').first()).toHaveText(
      'Іваненко Петро.pdf',
    );
    expect(urlRequests).toEqual([]);

    await page.getByTestId('cv-dropzone').dispatchEvent('drop', {
      dataTransfer: await droppedFiles(page, [
        ['Іваненко Петро.docx', DOCX_TYPE, DOCX],
      ]),
    });
    await expect(versions(page)).toHaveCount(2);
    await expect(versions(page).first()).toContainText(
      cv.version.replace('{n}', '2'),
    );
    await expect(versions(page).first()).toContainText(cv.current);
    await expect(versions(page).first()).toContainText(cv.unscanned);
    await expect(
      versions(page)
        .first()
        .getByRole('button', { name: /Переглянути/ }),
    ).toHaveCount(0);
    await expect(versions(page).nth(1)).not.toContainText(cv.current);
    await checkAccessibility(page, info);

    await page
      .getByRole('button', { name: cv.previewLabel.replace('{n}', '1') })
      .click();
    const frame = page.getByTitle(cv.previewTitle.replace('{n}', '1'));
    await expect(frame).toBeVisible();
    expect(urlRequests).toHaveLength(1);
    expect(urlRequests[0]).toContain('disposition=inline');
    await expect(frame).toHaveAttribute('src', /\/object\/sign\/cv\//);
    await page.getByRole('button', { name: cv.previewClose }).click();
    await expect(page.getByTestId('cv-preview')).toHaveCount(0);

    const download = page.waitForEvent('download', (event) =>
      event.url().includes('download='),
    );
    await page
      .getByRole('button', { name: cv.downloadLabel.replace('{n}', '2') })
      .click();
    expect((await download).suggestedFilename()).toBe('Іваненко Петро.docx');
    expect(urlRequests).toHaveLength(2);
    expect(urlRequests[1]).toContain('disposition=attachment');
  });

  test('shows the server refusal of a macro document', async ({ page }) => {
    candidate = await createCandidate(page.request);
    await openHydrated(page, `/candidates/${candidate}`);
    await fileInput(page).setInputFiles({
      name: 'macro.docx',
      mimeType: DOCX_TYPE,
      buffer: Buffer.from(
        buildZip([...DOCX_ENTRIES, { name: 'word/vbaProject.bin' }]),
      ),
    });
    await expect(page.getByTestId('cv-dropzone').getByRole('alert')).toHaveText(
      cv.errors.macroEnabled,
    );
    await expect(page.getByTestId('cv-empty')).toBeVisible();
  });
});

test.describe('CV block: head recruiter, screens [STORY-CAND-01-3, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let candidate: string | undefined;

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (candidate) await removeCandidate(page.request, candidate);
    candidate = undefined;
  });

  test('shows the empty block with the drop zone and refuses wrong files before any request', async ({
    page,
  }, info) => {
    candidate = await shotCandidate(page);
    const intents: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/files/upload-intents'))
        intents.push(request.url());
    });
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(page.getByTestId('cv-empty')).toBeVisible();
    await expect(
      page.getByRole('button', { name: cv.upload, exact: true }),
    ).toBeVisible();
    await shot(page, info, 'empty-upload');
    const alert = page.getByTestId('cv-dropzone').getByRole('alert');

    await fileInput(page).setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from([1]),
    });
    await expect(alert).toHaveText(files.typeNotAllowed);
    await shot(page, info, 'error-type');

    await fileInput(page).setInputFiles({
      name: 'huge.pdf',
      mimeType: PDF_TYPE,
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    await expect(alert).toHaveText(files.tooLarge);

    await page.getByTestId('cv-dropzone').dispatchEvent('drop', {
      dataTransfer: await droppedFiles(page, [
        ['a.pdf', PDF_TYPE, PDF],
        ['b.pdf', PDF_TYPE, PDF],
      ]),
    });
    await expect(alert).toHaveText(cv.errors.oneFile);
    expect(intents).toEqual([]);
  });

  test('shows the versions with the current one first, the preview and the dark theme', async ({
    page,
  }, info) => {
    candidate = await shotCandidate(page);
    await useListing(page);
    await page.route(`**/api/v1/files/${OLD}/url?*`, (route) =>
      route.fulfill({
        json: {
          url: `${STORAGE}/storage/v1/object/sign/cv/fixture`,
          expiresAt: '2026-12-15T10:00:00.000Z',
          disposition: 'inline',
          scanned: false,
        },
      }),
    );
    await page.route(`${STORAGE}/storage/v1/object/sign/cv/fixture`, (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<body style="font:16px sans-serif;padding:24px">Іваненко Петро — резюме</body>',
      }),
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(versions(page)).toHaveCount(2);
    await checkAccessibility(page, info);
    await shot(page, info, 'versions');

    await page
      .getByRole('button', { name: cv.previewLabel.replace('{n}', '1') })
      .click();
    await expect(
      page.frameLocator('iframe').getByText('Іваненко Петро — резюме'),
    ).toBeVisible();
    await shot(page, info, 'preview');

    await darkTheme(page);
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(versions(page)).toHaveCount(2);
    await shot(page, info, 'versions', 'dark');
  });

  test('shows the pending upload, a lost connection, a failed preview and the list error with a retry', async ({
    page,
  }, info) => {
    candidate = await shotCandidate(page);
    let release: () => Promise<void> = () => Promise.resolve();
    await page.route('**/api/v1/files/upload-intents', (route) => {
      release = () => route.abort('failed');
    });
    await openHydrated(page, `/candidates/${candidate}`);
    await fileInput(page).setInputFiles({
      name: 'slow.pdf',
      mimeType: PDF_TYPE,
      buffer: PDF,
    });
    await expect(
      page.getByRole('button', { name: cv.uploading }),
    ).toBeDisabled();
    await shot(page, info, 'uploading');
    await release();
    await expect(page.getByTestId('cv-dropzone').getByRole('alert')).toHaveText(
      cv.errors.network,
    );
    await shot(page, info, 'error-network');
    await page.unroute('**/api/v1/files/upload-intents');

    await useListing(page);
    await page.route(`**/api/v1/files/${OLD}/url?*`, (route) =>
      route.fulfill({ status: 503, json: { code: 'STORAGE_UNAVAILABLE' } }),
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await page
      .getByRole('button', { name: cv.previewLabel.replace('{n}', '1') })
      .click();
    await expect(page.getByText(cv.previewError)).toBeVisible();
    await shot(page, info, 'preview-error');

    await page.unroute('**/api/v1/candidates/*/files');
    await page.route('**/api/v1/candidates/*/files', (route) =>
      route.fulfill({ status: 500, json: { code: 'INTERNAL' } }),
    );
    await openHydrated(page, `/candidates/${candidate}`);
    await expect(page.getByText(cv.loadError)).toBeVisible();
    await shot(page, info, 'load-error');
    await page.unroute('**/api/v1/candidates/*/files');
    await section(page).getByRole('button', { name: cv.retry }).click();
    await expect(page.getByTestId('cv-empty')).toBeVisible();
  });
});

test.describe('CV block: roles without upload [STORY-CAND-01-3, D48]', () => {
  for (const [who, email] of [
    ['hr', 'hr@demo'],
    ['team-lead', 'vasyl.tl@demo'],
  ] as const) {
    test.describe(who, () => {
      test.use({ storageState: sessionFile(email) });

      test('sees the block with no upload control', async ({ page }, info) => {
        await freezeGalleryClock(page, { wallClock: true });
        await openHydrated(page, `/candidates/${IHOR}`);
        await expect(
          section(page).getByRole('heading', { name: cv.title }),
        ).toBeVisible();
        await expect(page.getByTestId('cv-empty')).toBeVisible();
        await expect(page.getByTestId('cv-dropzone')).toHaveCount(0);
        await checkAccessibility(page, info);
        await shot(page, info, `${who}-no-upload`);
      });
    });
  }
});

async function uploadAsHead(candidateId: string) {
  const head = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile(HEAD),
    extraHTTPHeaders: MUTATION_HEADERS,
  });
  try {
    const intent = await head.post('/api/v1/files/upload-intents', {
      data: {
        purpose: 'cv',
        entityType: 'candidate',
        entityId: candidateId,
        filename: TL_FILE,
        size: PDF.length,
        mime: PDF_TYPE,
      },
    });
    expect(intent.status(), await intent.text()).toBe(201);
    const { fileId, uploadUrl } = (await intent.json()) as {
      fileId: string;
      uploadUrl: string;
    };
    const sent = await head.put(uploadUrl, {
      headers: { 'content-type': PDF_TYPE },
      data: PDF,
    });
    expect(sent.ok(), `put ${sent.status()} ${await sent.text()}`).toBe(true);
    const done = await head.post(`/api/v1/files/${fileId}/complete`, {
      headers: { 'content-type': 'application/json' },
    });
    expect(done.ok(), `complete ${done.status()} ${await done.text()}`).toBe(
      true,
    );
  } finally {
    await head.dispose();
  }
}

test.describe('CV block: team lead preview [STORY-CAND-01-3, D48]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('previews and downloads the CV of a candidate submitted to the team lead', async ({
    page,
  }) => {
    await uploadAsHead(ROUTED);
    await openHydrated(page, `/candidates/${ROUTED}`);
    await expect(page.getByTestId('cv-dropzone')).toHaveCount(0);
    await expect(page.getByTestId('cv-filename').first()).toHaveText(TL_FILE);

    await versions(page)
      .first()
      .getByRole('button', { name: /Переглянути/ })
      .click();
    const frame = page.getByTestId('cv-preview').locator('iframe');
    await expect(frame).toHaveAttribute('src', /\/object\/sign\/cv\//);
    const inline = await page.request.get((await frame.getAttribute('src'))!);
    expect(inline.status()).toBe(200);
    expect(inline.headers()['content-type']).toBe(PDF_TYPE);

    await pdfViewer(page, false);
    await openHydrated(page, `/candidates/${ROUTED}`);
    await versions(page)
      .first()
      .getByRole('button', { name: /Переглянути/ })
      .click();
    const open = page.getByRole('link', {
      name: cv.previewOpenLabel.replace(
        '{n}',
        String(await versions(page).count()),
      ),
    });
    const linked = await page.request.get((await open.getAttribute('href'))!);
    expect(linked.status()).toBe(200);
    expect(linked.headers()['content-type']).toBe(PDF_TYPE);

    await page.getByRole('button', { name: cv.previewClose }).click();
    await expect(page.getByTestId('cv-preview')).toHaveCount(0);

    const download = page.waitForEvent('download', (event) =>
      event.url().includes('download='),
    );
    await versions(page)
      .first()
      .getByRole('button', { name: /Завантажити/ })
      .click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(TL_FILE);
    const attachment = await page.request.get(saved.url());
    expect(attachment.headers()['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent(TL_FILE)}`,
    );
  });
});

test.describe('CV block: browser without inline PDF [STORY-CAND-01-3, D170]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test.beforeEach(async ({ page }) => {
    await pdfViewer(page, false);
    await useListing(page, { ...listing, canUpload: false });
  });

  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  const openPreview = async (page: Page) => {
    await openHydrated(page, `/candidates/${ROUTED}`);
    await page
      .getByRole('button', { name: cv.previewLabel.replace('{n}', '1') })
      .click();
  };
  const link = (page: Page) =>
    page.getByRole('link', {
      name: cv.previewOpenLabel.replace('{n}', '1'),
    });

  test('offers the signed link in a new tab instead of a frame and renews an expired one', async ({
    page,
    context,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await useListing(page, { ...listing, canUpload: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let minted = 0;
    const signed = () =>
      `${STORAGE}/storage/v1/object/sign/cv/fixture-${minted}`;
    await page.route(`**/api/v1/files/${OLD}/url?*`, (route) => {
      minted += 1;
      return route.fulfill({
        json: {
          url: signed(),
          expiresAt: '2026-12-15T10:00:00.000Z',
          disposition: 'inline',
          scanned: false,
        },
      });
    });
    await context.route(`${STORAGE}/storage/v1/object/sign/cv/*`, (route) =>
      route.fulfill({ contentType: 'text/html', body: 'CV' }),
    );
    await openPreview(page);

    await expect(page.getByText(cv.previewUnsupported)).toBeVisible();
    await expect(page.getByTestId('cv-preview').locator('iframe')).toHaveCount(
      0,
    );
    await expect(link(page)).toHaveText(cv.previewOpen);
    await expect(link(page)).toHaveAttribute('href', signed());
    await expect(link(page)).toHaveAttribute('rel', 'noopener noreferrer');
    await checkAccessibility(page, info);
    if (viewportOf(info) === 'mobile') {
      await shot(page, info, 'preview-unsupported');
      await darkTheme(page);
      await openPreview(page);
      await expect(link(page)).toBeVisible();
      await shot(page, info, 'preview-unsupported', 'dark');
    }

    const first = signed();
    const opened = context.waitForEvent('page');
    await link(page).click();
    const tab = await opened;
    await tab.waitForLoadState();
    expect(tab.url()).toBe(first);
    await tab.close();

    const before = minted;
    await page.evaluate(() => {
      const later = Date.now() + 60_000;
      Date.now = () => later;
    });
    await link(page).click();
    await expect.poll(() => minted).toBe(before + 1);
    await expect(link(page)).toHaveAttribute('href', signed());
    expect(context.pages()).toHaveLength(1);
  });

  test('offers no link when the signed URL is refused', async ({ page }) => {
    await page.route(`**/api/v1/files/${OLD}/url?*`, (route) =>
      route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
    );
    await openPreview(page);
    await expect(page.getByText(cv.previewError)).toBeVisible();
    await expect(link(page)).toHaveCount(0);
  });
});

test.describe('CV block: other recruiter [STORY-CAND-01-3]', () => {
  test.use({ storageState: sessionFile('recruiter.crypto@demo') });

  test('answers 404 for the files of a candidate outside the vertical', async ({
    page,
  }) => {
    const response = await page.request.get(`/api/v1/candidates/${IHOR}/files`);
    expect(response.status()).toBe(404);
  });
});
