import { randomUUID } from 'node:crypto';
import { expect, test, type Request } from '@playwright/test';
import { vacancyDetailSchema } from '../../lib/schemas/vacancy';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoId } from '../../server/db/seed';
import { sessionFile } from '../support/e2e-session';
import { openHydrated, waitForHydration } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  field,
  POSITION,
  position,
  saveDraft,
  startDraft,
  t,
} from './support/vacancy-create';
import {
  editor,
  fieldSection,
  readContent,
  replaceText,
  textDoc,
  tc,
} from './support/vacancy-content';
import {
  detailUrl,
  draftListUrl,
  editPath,
  publishEdit,
  saveEdit,
} from './support/vacancy-edit';

const AUTHOR = 'recruiter2.gambling@demo';

test.describe('D117 draft rich-text adoption [VAC-01, D92, ADR-020]', () => {
  test.use({ storageState: sessionFile(AUTHOR) });

  test('persists documents and Clear/Undo through draft reopening and publish', async ({
    page,
  }) => {
    const title = `E2E-D117-${randomUUID()}`;
    const description = 'Опис тестової вакансії D117';
    const requirements = 'Вимоги тестової вакансії D117';
    const revisedDescription = 'Оновлений опис тестової вакансії D117';
    const writes: Request[] = [];
    page.on('request', (request) => {
      if (
        ['POST', 'PATCH'].includes(request.method()) &&
        new URL(request.url()).pathname.startsWith('/api/v1/vacancies')
      )
        writes.push(request);
    });
    const awaitDraftList = async (id: string) => {
      await expect(page).toHaveURL(draftListUrl(id));
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: messages.vacancies.title,
          exact: true,
        }),
      ).toBeVisible();
      await waitForHydration(page);
    };
    const awaitEditors = async () => {
      for (const name of ['description', 'requirements'] as const)
        await expect(editor(page, name)).toHaveAttribute(
          'contenteditable',
          'true',
        );
    };
    try {
      await startDraft(page, title);
      await position(page).click();
      await page.getByRole('option', { name: POSITION, exact: true }).click();
      await field(page, t.titleField.label).fill(title);
      await awaitEditors();
      await replaceText(editor(page, 'description'), description);
      await replaceText(editor(page, 'requirements'), requirements);

      const created = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/vacancies',
      );
      await saveDraft(page).click();
      const createResponse = await created;
      expect(createResponse.status()).toBe(201);
      const draft = vacancyDetailSchema.parse(await createResponse.json());
      expect(draft.status).toBe('DRAFT');
      expect(draft.openedAt).toBeNull();
      await awaitDraftList(draft.id);
      expect(writes).toHaveLength(1);
      expect(writes[0]?.postDataJSON()).toMatchObject({
        descriptionDoc: textDoc(description),
        requirementsDoc: textDoc(requirements),
      });
      const stored = await readContent(page.request, draft.id);
      expect(stored.descriptionDoc).toEqual(textDoc(description));
      expect(stored.requirementsDoc).toEqual(textDoc(requirements));

      await openHydrated(page, editPath(draft.id));
      await awaitEditors();
      await expect(editor(page, 'description')).toHaveText(description);
      await expect(editor(page, 'requirements')).toHaveText(requirements);
      await replaceText(editor(page, 'description'), revisedDescription);
      const patched = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          detailUrl(draft.id).test(response.url()),
      );
      await saveEdit(page).click();
      const patchResponse = await patched;
      expect(patchResponse.status()).toBe(200);
      const saved = vacancyDetailSchema.parse(await patchResponse.json());
      await awaitDraftList(draft.id);
      expect(writes.map((request) => request.method())).toEqual([
        'POST',
        'PATCH',
      ]);
      expect(writes[1]?.postDataJSON()).toEqual({
        expectedVersion: draft.version,
        descriptionDoc: textDoc(revisedDescription),
      });

      await openHydrated(page, editPath(draft.id));
      await awaitEditors();
      await expect(editor(page, 'description')).toHaveText(revisedDescription);
      await expect(editor(page, 'requirements')).toHaveText(requirements);
      const descriptionField = fieldSection(page, 'description');
      await descriptionField
        .getByRole('button', { name: tc.clear, exact: true })
        .click();
      await expect(editor(page, 'description')).toBeHidden();
      await descriptionField
        .getByRole('button', { name: tc.undoClear, exact: true })
        .click();
      await expect(editor(page, 'description')).toHaveText(revisedDescription);
      await fieldSection(page, 'requirements')
        .getByRole('button', { name: tc.clear, exact: true })
        .click();
      const clearing = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          detailUrl(draft.id).test(response.url()),
      );
      await saveEdit(page).click();
      const clearResponse = await clearing;
      expect(clearResponse.status()).toBe(200);
      const cleared = vacancyDetailSchema.parse(await clearResponse.json());
      await awaitDraftList(draft.id);
      expect(writes.map((request) => request.method())).toEqual([
        'POST',
        'PATCH',
        'PATCH',
      ]);
      expect(writes[2]?.postDataJSON()).toEqual({
        expectedVersion: saved.version,
        requirementsDoc: null,
      });
      const clearedContent = await readContent(page.request, draft.id);
      expect(clearedContent.descriptionDoc).toEqual(
        textDoc(revisedDescription),
      );
      expect(clearedContent.requirementsDoc).toBeNull();
      await openHydrated(page, editPath(draft.id));
      await awaitEditors();
      await expect(editor(page, 'description')).toHaveText(revisedDescription);
      await expect(editor(page, 'requirements')).toHaveText('');
      const published = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname ===
            `/api/v1/vacancies/${draft.id}/publish`,
      );
      await publishEdit(page).click();
      expect((await published).status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(`/vacancies/${draft.id}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: title, exact: true }),
      ).toBeVisible();
      await waitForHydration(page);
      expect(writes.map((request) => request.method())).toEqual([
        'POST',
        'PATCH',
        'PATCH',
        'POST',
      ]);
      expect(writes[3]?.postDataJSON()).toEqual({
        expectedVersion: cleared.version,
      });
      const detail = await page.request.get(`/api/v1/vacancies/${draft.id}`);
      expect(detail.status()).toBe(200);
      const opened = vacancyDetailSchema.parse(await detail.json());
      expect(opened.status).toBe('OPEN');
      expect(opened.openedAt).not.toBeNull();
      const finalContent = await readContent(page.request, draft.id);
      expect(finalContent.descriptionDoc).toEqual(textDoc(revisedDescription));
      expect(finalContent.requirementsDoc).toBeNull();
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await withOwner(
        (sql) => sql`
          update app.vacancy
          set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E D117 cleanup'
          where title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`,
      );
    }
  });
});
