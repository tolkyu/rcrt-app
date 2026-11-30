import { randomUUID } from 'node:crypto';
import {
  expect,
  test as base,
  type Page,
  type Request,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { vacancyDetailSchema } from '../../lib/schemas/vacancy';
import { demoId } from '../../server/db/seed';
import { sessionFile } from '../support/e2e-session';
import { openHydrated, waitForHydration } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import { seedDraft } from '../support/vacancy-draft-db';
import { apiAs } from './support/vacancy-team';
import {
  field,
  POSITION,
  position,
  publish,
  saveDraft,
  startDraft,
  t,
} from './support/vacancy-create';
import {
  editor,
  editorRuntimePath,
  fieldSection,
  readContent,
  replaceText,
  tc,
  textDoc,
  tr,
} from './support/vacancy-content';
import {
  draftListUrl,
  editPath,
  publishEdit,
  saveEdit,
  write,
} from './support/vacancy-edit';

const AUTHOR = 'recruiter2.gambling@demo';
const test = base.extend<{ fixtureTitle: string }>({
  fixtureTitle: async ({ page }, run) => {
    const title = `E2E-D117-QA-${randomUUID()}`;
    try {
      await run(title);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await withOwner(
        (sql) => sql`
        update app.vacancy
        set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E D117 QA cleanup'
        where title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`,
      );
    }
  },
});
test.use({ storageState: sessionFile(AUTHOR) });

function writesOf(page: Page) {
  const writes: Request[] = [];
  page.on('request', (request) => {
    if (
      ['POST', 'PATCH'].includes(request.method()) &&
      new URL(request.url()).pathname.startsWith('/api/v1/vacancies')
    )
      writes.push(request);
  });
  return writes;
}
async function ready(page: Page) {
  for (const name of ['description', 'requirements'] as const) {
    await expect(editor(page, name)).toHaveAttribute('contenteditable', 'true');
  }
}
async function listCommitted(page: Page, id: string) {
  await expect(page).toHaveURL(draftListUrl(id));
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: messages.vacancies.title,
      exact: true,
    }),
  ).toBeVisible();
  await waitForHydration(page);
}
async function cardCommitted(page: Page, id: string, title: string) {
  await expect(page).toHaveURL(new RegExp(`/vacancies/${id}$`));
  await expect(
    page.getByRole('heading', { level: 1, name: title, exact: true }),
  ).toBeVisible();
  await waitForHydration(page);
}

test('OPEN creation stores both real editor documents through card reload [D117]', async ({
  page,
  fixtureTitle,
}) => {
  const writes = writesOf(page);
  await startDraft(page, fixtureTitle);
  await position(page).click();
  await page.getByRole('option', { name: POSITION, exact: true }).click();
  await field(page, t.titleField.label).fill(fixtureTitle);
  await ready(page);
  await replaceText(editor(page, 'description'), 'Опис відкритої вакансії');
  await replaceText(editor(page, 'requirements'), 'Незмінні вимоги');
  const response = page.waitForResponse(
    (answer) =>
      answer.request().method() === 'POST' &&
      new URL(answer.url()).pathname === '/api/v1/vacancies',
  );
  await publish(page).dblclick();
  const created = await response;
  expect(created.status()).toBe(201);
  const vacancy = vacancyDetailSchema.parse(await created.json());
  expect(vacancy.status).toBe('OPEN');
  await cardCommitted(page, vacancy.id, fixtureTitle);
  await page.reload();
  await cardCommitted(page, vacancy.id, fixtureTitle);
  expect(writes).toHaveLength(1);
  expect(writes[0]?.postDataJSON()).toMatchObject({
    mode: 'PUBLISH',
    descriptionDoc: textDoc('Опис відкритої вакансії'),
    requirementsDoc: textDoc('Незмінні вимоги'),
  });
  expect(await readContent(page.request, vacancy.id)).toMatchObject({
    status: 'OPEN',
    descriptionDoc: textDoc('Опис відкритої вакансії'),
    requirementsDoc: textDoc('Незмінні вимоги'),
  });
});

test('minimal NULL draft stays clean, refuses incomplete publish atomically and hides content from foreign authors [D92,D98,D117]', async ({
  page,
  playwright,
  fixtureTitle,
}) => {
  const writes = writesOf(page);
  await startDraft(page, fixtureTitle);
  await ready(page);
  const response = page.waitForResponse(
    (answer) =>
      answer.request().method() === 'POST' &&
      new URL(answer.url()).pathname === '/api/v1/vacancies',
  );
  await saveDraft(page).click();
  const created = await response;
  expect(created.status()).toBe(201);
  const draft = vacancyDetailSchema.parse(await created.json());
  await listCommitted(page, draft.id);
  const before = await readContent(page.request, draft.id);
  expect(before).toMatchObject({
    status: 'DRAFT',
    descriptionDoc: null,
    requirementsDoc: null,
  });
  await openHydrated(page, editPath(draft.id));
  await ready(page);
  await expect(editor(page, 'description')).toHaveText('');
  await expect(editor(page, 'requirements')).toHaveText('');
  const refused = await page.request.post(
    `/api/v1/vacancies/${draft.id}/publish`,
    { headers: write(), data: { expectedVersion: draft.version } },
  );
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  expect(await readContent(page.request, draft.id)).toEqual(before);
  const detail = await page.request.get(`/api/v1/vacancies/${draft.id}`);
  expect(vacancyDetailSchema.parse(await detail.json())).toMatchObject({
    status: 'DRAFT',
    openedAt: null,
    version: draft.version,
  });
  for (const actor of [
    'admin@demo',
    'head.recruiter.gambling@demo',
    'recruiter.crypto@demo',
  ] as const) {
    const foreign = await apiAs(playwright, actor);
    try {
      const hidden = await foreign.get(`/api/v1/vacancies/${draft.id}/content`);
      expect(hidden.status()).toBe(404);
      expect(await hidden.json()).toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      await foreign.dispose();
    }
  }
  await saveEdit(page).click();
  await listCommitted(page, draft.id);
  expect(writes).toHaveLength(1);
  expect(await readContent(page.request, draft.id)).toEqual(before);
});

test('unsaved Clear/Undo and leave-stay retain buffers; publication saves once and keeps non-null requirements [D117]', async ({
  page,
  fixtureTitle,
}) => {
  const id = await seedDraft({ author: AUTHOR, title: fixtureTitle });
  const writes = writesOf(page);
  await openHydrated(page, editPath(id));
  await ready(page);
  const before = await readContent(page.request, id);
  await replaceText(editor(page, 'description'), 'Незбережений опис');
  await replaceText(editor(page, 'requirements'), 'Вимоги перед публікацією');
  const description = fieldSection(page, 'description');
  await description
    .getByRole('button', { name: tc.clear, exact: true })
    .click();
  await expect(editor(page, 'description')).toBeHidden();
  await description
    .getByRole('button', { name: tc.undoClear, exact: true })
    .click();
  await expect(editor(page, 'description')).toHaveText('Незбережений опис');
  await editor(page, 'description').dispatchEvent('keydown', {
    key: 'Enter',
    ctrlKey: true,
    isComposing: true,
    bubbles: true,
  });
  expect(writes).toHaveLength(0);
  await page.getByRole('link', { name: t.actions.leave, exact: true }).click();
  const leave = page.getByRole('alertdialog', {
    name: messages.common.leaveTitle,
  });
  await leave
    .getByRole('button', { name: messages.common.leaveStay, exact: true })
    .click();
  await expect(leave).toHaveCount(0);
  await expect(editor(page, 'description')).toHaveText('Незбережений опис');
  await expect(editor(page, 'requirements')).toHaveText(
    'Вимоги перед публікацією',
  );
  const published = page.waitForResponse(
    (answer) =>
      answer.request().method() === 'POST' &&
      new URL(answer.url()).pathname === `/api/v1/vacancies/${id}/publish`,
  );
  await publishEdit(page).dblclick();
  expect((await published).status()).toBe(200);
  await cardCommitted(page, id, fixtureTitle);
  expect(writes.map((request) => request.method())).toEqual(['PATCH', 'POST']);
  expect(writes[0]?.postDataJSON()).toEqual({
    expectedVersion: before.version,
    descriptionDoc: textDoc('Незбережений опис'),
    requirementsDoc: textDoc('Вимоги перед публікацією'),
  });
  expect(writes[1]?.postDataJSON()).toEqual({
    expectedVersion: before.version + 1,
  });
  expect(await readContent(page.request, id)).toMatchObject({
    status: 'OPEN',
    descriptionDoc: textDoc('Незбережений опис'),
    requirementsDoc: textDoc('Вимоги перед публікацією'),
  });
});

test('actual editor chunk failure blocks draft writes; independent retry preserves the other unsaved field [ADR-020,D117]', async ({
  page,
  fixtureTitle,
}) => {
  const id = await seedDraft({ author: AUTHOR, title: fixtureTitle });
  const before = await readContent(page.request, id);
  const writes = writesOf(page);
  const runtime = await editorRuntimePath();
  let attempts = 0;
  let failInitial = () => {};
  const initialLoad = new Promise<void>((resolve) => {
    failInitial = resolve;
  });
  await page.route(
    (url) => url.pathname === runtime,
    async (route) => {
      attempts += 1;
      if (attempts === 1) {
        await initialLoad;
        return route.abort('failed');
      }
      return route.continue();
    },
  );
  const location = page.getByRole('textbox', {
    name: new RegExp(`^${t.location.label}`),
  });
  const reason = page.locator('#vacancy-conditions-status');
  const blocked = async (status: 'loading' | 'failed') => {
    await expect(reason).toHaveAttribute('role', 'status');
    await expect(reason).toHaveText(t.contentAvailability[status]);
    for (const action of [saveEdit(page), publishEdit(page)]) {
      await expect(action).toBeDisabled();
      await expect(action).toHaveAttribute(
        'aria-describedby',
        'vacancy-conditions-status',
      );
    }
  };
  try {
    await page.goto(editPath(id), { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await location.fill('Львів');
    await blocked('loading');
    await location.press('ControlOrMeta+Enter');
    expect(writes).toHaveLength(0);
  } finally {
    failInitial();
  }
  const field = (name: 'description' | 'requirements') =>
    page
      .locator('[data-slot="form-field"]')
      .filter({ has: page.locator(`#vacancy-content-${name}-label`) });
  await expect(field('description').getByRole('alert')).toContainText(
    tr.loadFailed,
  );
  await expect(field('requirements').getByRole('alert')).toContainText(
    tr.loadFailed,
  );
  await blocked('failed');
  await location.press('ControlOrMeta+Enter');
  await expect(page).toHaveURL(new RegExp(`${id}/edit$`));
  expect(writes).toHaveLength(0);
  await expect(publishEdit(page)).toBeDisabled();
  expect(writes).toHaveLength(0);
  await field('description')
    .getByRole('button', { name: tr.retry, exact: true })
    .click();
  await expect(editor(page, 'description')).toHaveAttribute(
    'contenteditable',
    'true',
  );
  await replaceText(
    editor(page, 'description'),
    'Буфер після повторного завантаження',
  );
  await expect(field('requirements').getByRole('alert')).toContainText(
    tr.loadFailed,
  );
  await blocked('failed');
  await editor(page, 'description').press('ControlOrMeta+Enter');
  expect(writes).toHaveLength(0);
  await field('requirements')
    .getByRole('button', { name: tr.retry, exact: true })
    .click();
  await ready(page);
  await expect(saveEdit(page)).toBeEnabled();
  await expect(publishEdit(page)).toBeEnabled();
  await expect(reason).toHaveCount(0);
  await expect(editor(page, 'description')).toHaveText(
    'Буфер після повторного завантаження',
  );
  expect(writes).toHaveLength(0);
  expect(await readContent(page.request, id)).toEqual(before);
  const saving = page.waitForResponse(
    (answer) =>
      answer.request().method() === 'PATCH' &&
      new URL(answer.url()).pathname === `/api/v1/vacancies/${id}`,
  );
  await saveEdit(page).click();
  expect((await saving).status()).toBe(200);
  await listCommitted(page, id);
  expect(writes).toHaveLength(1);
  expect(writes[0]?.postDataJSON()).toEqual({
    expectedVersion: before.version,
    location: 'Львів',
    descriptionDoc: textDoc('Буфер після повторного завантаження'),
  });
  expect(await readContent(page.request, id)).toMatchObject({
    version: before.version + 1,
    descriptionDoc: textDoc('Буфер після повторного завантаження'),
    requirementsDoc: null,
  });
  const detail = await page.request.get(`/api/v1/vacancies/${id}`);
  expect(vacancyDetailSchema.parse(await detail.json())).toMatchObject({
    location: 'Львів',
    version: before.version + 1,
  });
});

test('invalid real-editor buffer survives Clear/Undo and neither UI save nor unsafe HTTP input partially writes [D117]', async ({
  page,
  fixtureTitle,
}) => {
  const id = await seedDraft({ author: AUTHOR, title: fixtureTitle });
  const before = await readContent(page.request, id);
  const writes = writesOf(page);
  await openHydrated(page, editPath(id));
  await ready(page);
  const invalid = 'Неприпустимий \u202e буфер';
  await editor(page, 'description').click();
  await page.keyboard.insertText(invalid);
  await replaceText(editor(page, 'requirements'), 'Правильні вимоги');
  const description = fieldSection(page, 'description');
  await description
    .getByRole('button', { name: tc.clear, exact: true })
    .click();
  await expect(editor(page, 'description')).toBeHidden();
  await description
    .getByRole('button', { name: tc.undoClear, exact: true })
    .click();
  await expect(editor(page, 'description')).toHaveText(invalid);
  await saveEdit(page).click();
  await expect(editor(page, 'description')).toBeFocused();
  await expect(editor(page, 'requirements')).toHaveText('Правильні вимоги');
  expect(writes).toHaveLength(0);
  expect(await readContent(page.request, id)).toEqual(before);
  const refused = await page.request.patch(`/api/v1/vacancies/${id}`, {
    headers: write(),
    data: {
      expectedVersion: before.version,
      location: 'Львів',
      descriptionDoc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Посилання',
                marks: [
                  { type: 'link', attrs: { href: 'javascript:alert(1)' } },
                ],
              },
            ],
          },
        ],
      },
    },
  });
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  expect(await readContent(page.request, id)).toEqual(before);
  const detail = await page.request.get(`/api/v1/vacancies/${id}`);
  expect(vacancyDetailSchema.parse(await detail.json())).toMatchObject({
    version: before.version,
    location: null,
  });
});

const FORM_PAGES = ['create', 'edit'] as const;

async function openForm(
  page: Page,
  kind: (typeof FORM_PAGES)[number],
  title: string,
) {
  if (kind === 'create') return openHydrated(page, '/vacancies/new');
  const id = await seedDraft({ author: AUTHOR, title });
  await openHydrated(page, editPath(id));
}

/** The caret's line is inside the editor and not covered by the sticky header, the action bar or the tab bar. */
function caretLineClear(page: Page) {
  return page.evaluate(() => {
    const anchor = getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const line = element?.closest('p,li,h1,h2,h3');
    if (!line) return false;
    const box = line.getBoundingClientRect();
    if (box.top < 0 || box.bottom > innerHeight) return false;
    return [box.top + 4, box.bottom - 4].every((y) =>
      document
        .elementFromPoint(box.left + 8, y)
        ?.closest('[contenteditable="true"]'),
    );
  });
}

for (const kind of FORM_PAGES) {
  test(`caret stays clear of the sticky chrome while typing in «Вимоги» on ${kind} [D117]`, async ({
    page,
    isMobile,
    fixtureTitle,
  }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await openForm(page, kind, fixtureTitle);
    await ready(page);
    const requirements = editor(page, 'requirements');
    await requirements.click();
    await page.keyboard.press('ControlOrMeta+End');
    for (let line = 1; line <= 30; line += 1) {
      await page.keyboard.type(`Рядок ${line}`);
      await expect
        .poll(() => caretLineClear(page), { timeout: 2000 })
        .toBe(true);
      await page.keyboard.press('Enter');
      await expect
        .poll(() => caretLineClear(page), { timeout: 2000 })
        .toBe(true);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await requirements.focus();
    await page.keyboard.press('ControlOrMeta+End');
    await expect.poll(() => caretLineClear(page), { timeout: 2000 }).toBe(true);
  });

  test(`a 320x256 viewport releases the fixed chrome so the title field can be used on ${kind} [D117]`, async ({
    page,
    fixtureTitle,
  }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await openForm(page, kind, fixtureTitle);
    const positions = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[data-bottom-nav],[data-sticky-action-bar],[data-slot="form-page-footer"]',
        ),
      ].map((bar) => getComputedStyle(bar).position),
    );
    expect(positions.length).toBeGreaterThan(0);
    expect(positions.every((position) => position === 'static')).toBe(true);
    const title = field(page, t.titleField.label);
    await title.focus();
    await expect(title).toBeFocused();
    const covered = await title.evaluate((input) => {
      const box = input.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return box.top < 0 || box.bottom > innerHeight || hit !== input;
    });
    expect(covered).toBe(false);
  });

  test(`a landscape phone keeps its sticky chrome and a usable form on ${kind} [D117]`, async ({
    page,
    fixtureTitle,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openForm(page, kind, fixtureTitle);
    const footer = page.locator('[data-slot="form-page-footer"]');
    await expect(footer).toHaveCSS('position', 'sticky');
    const room = await footer.evaluate(
      (bar) =>
        innerHeight -
        bar.getBoundingClientRect().height -
        (document.querySelector('[data-app-header]')?.getBoundingClientRect()
          .height ?? 0),
    );
    expect(room).toBeGreaterThan(200);
    await field(page, t.titleField.label).focus();
    await expect(field(page, t.titleField.label)).toBeFocused();
  });
}
