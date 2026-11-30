import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Request } from '@playwright/test';
import { vacancyDetailSchema } from '../../lib/schemas/vacancy';
import { vacancyContentReadSchema } from '../../lib/schemas/vacancy-content';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoId } from '../../server/db/seed';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { seedDraft } from '../support/vacancy-draft-db';
import { withOwner } from '../support/vacancy-request-db';
import {
  editor,
  readContent,
  replaceText,
  textDoc,
} from './support/vacancy-content';
import { editPath, saveEdit } from './support/vacancy-edit';

const AUTHOR = 'recruiter2.gambling@demo';
const t = messages.vacancyForm;
const te = t.edit;

function gate() {
  let open: () => void = () => {
    throw new Error('Gate not initialized');
  };
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open: () => open() };
}

async function confirmReload(page: Page) {
  await page
    .getByRole('alert')
    .filter({ hasText: te.toast.staleDescription })
    .getByRole('button', { name: te.stale.reload, exact: true })
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: te.stale.confirmAction, exact: true })
    .click();
}

test.use({ storageState: sessionFile(AUTHOR) });

test('mismatched real draft reads retain local text; coherent reload replaces metadata, documents and description Undo [D117,R1]', async ({
  page,
}) => {
  const title = `E2E-D117-CONCURRENCY-${randomUUID()}`;
  const id = await seedDraft({
    author: AUTHOR,
    title,
    location: 'Початкове місто',
  });
  const path = `/api/v1/vacancies/${id}`;
  const metadataCaptured = gate();
  const contentCaptured = gate();
  const release = gate();
  const writes: Request[] = [];
  page.on('request', (request) => {
    if (
      ['POST', 'PATCH'].includes(request.method()) &&
      new URL(request.url()).pathname.startsWith(path)
    )
      writes.push(request);
  });
  try {
    await withOwner(
      (sql) => sql`
      update app.vacancy set description_doc = ${sql.json(textDoc('Початковий опис'))}
      where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)}`,
    );
    const original = await readContent(page.request, id);
    await openHydrated(page, editPath(id));
    for (const field of ['description', 'requirements'] as const)
      await expect(editor(page, field)).toHaveAttribute(
        'contenteditable',
        'true',
      );
    await replaceText(editor(page, 'description'), 'Мій незбережений опис');
    const location = page.getByRole('textbox', {
      name: new RegExp(`^${t.location.label}`),
    });
    await location.fill('Моє незбережене місто');
    await withOwner(
      (sql) => sql`
      update app.vacancy set version = version + 1, updated_at = now(), location = 'Перша нова версія'
      where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)}`,
    );
    const staleWrite = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === path,
    );
    await saveEdit(page).click();
    const refused = await staleWrite;
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'STALE_STATE' });
    const stale = page
      .getByRole('alert')
      .filter({ hasText: te.toast.staleDescription });
    await expect(stale).toBeVisible();
    expect(writes).toHaveLength(1);

    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch();
        expect(vacancyDetailSchema.parse(await response.json()).version).toBe(
          original.version + 1,
        );
        metadataCaptured.open();
        await route.fulfill({ response });
      },
    );
    await page.route(
      (url) => url.pathname === `${path}/content`,
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        await metadataCaptured.promise;
        await withOwner(
          (sql) => sql`
        update app.vacancy set version = version + 1, updated_at = now(), location = 'Останнє збережене місто',
          description_doc = ${sql.json(textDoc('Останній збережений опис'))},
          requirements_doc = ${sql.json(textDoc('Останні збережені вимоги'))}
        where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)}`,
        );
        const response = await route.fetch();
        expect(
          vacancyContentReadSchema.parse(await response.json()).version,
        ).toBe(original.version + 2);
        contentCaptured.open();
        await release.promise;
        await route.fulfill({ response });
      },
    );
    await confirmReload(page);
    await contentCaptured.promise;
    const reload = stale.getByRole('button', {
      name: te.stale.reload,
      exact: true,
    });
    await expect(reload).toHaveAttribute('aria-disabled', 'true');
    release.open();
    await expect(reload).not.toHaveAttribute('aria-disabled', 'true');
    await expect(location).toHaveValue('Моє незбережене місто');
    await expect(editor(page, 'description')).toHaveText(
      'Мій незбережений опис',
    );
    await expect(editor(page, 'requirements')).toHaveText('');
    expect(writes).toHaveLength(1);

    await page.unrouteAll({ behavior: 'wait' });
    await confirmReload(page);
    await expect(stale).toHaveCount(0);
    await expect(location).toHaveValue('Останнє збережене місто');
    await expect(editor(page, 'description')).toHaveText(
      'Останній збережений опис',
    );
    await expect(editor(page, 'requirements')).toHaveText(
      'Останні збережені вимоги',
    );
    for (const field of ['description', 'requirements'] as const)
      await editor(page, field).press('ControlOrMeta+z');
    await expect(editor(page, 'description')).toHaveText(
      'Останній збережений опис',
    );
    await expect(editor(page, 'requirements')).toHaveText(
      'Останні збережені вимоги',
    );
    expect(writes).toHaveLength(1);
    expect(await readContent(page.request, id)).toMatchObject({
      version: original.version + 2,
      descriptionDoc: textDoc('Останній збережений опис'),
      requirementsDoc: textDoc('Останні збережені вимоги'),
    });
  } finally {
    release.open();
    metadataCaptured.open();
    await page.unrouteAll({ behavior: 'wait' });
    await withOwner(
      (sql) => sql`
      update app.vacancy set deleted_at = now(), deleted_by = created_by, delete_reason = 'D117 concurrency cleanup'
      where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`,
    );
  }
});
