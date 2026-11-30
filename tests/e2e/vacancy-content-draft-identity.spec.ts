import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  expect,
  test as base,
  type APIRequestContext,
  type ElementHandle,
  type Page,
  type Request,
} from '@playwright/test';
import {
  redirectResponseSchema,
  sessionListSchema,
} from '../../lib/schemas/auth';
import {
  patchVacancySchema,
  vacancyDetailSchema,
} from '../../lib/schemas/vacancy';
import { vacancyContentReadSchema } from '../../lib/schemas/vacancy-content';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoId } from '../../server/db/seed';
import { problemSchema } from '../../server/http/openapi';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
  signIn,
} from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { seedDraft } from '../support/vacancy-draft-db';
import { withOwner } from '../support/vacancy-request-db';
import {
  editor,
  fieldSection,
  replaceText,
  tc,
  textDoc,
} from './support/vacancy-content';
import { editPath, publishEdit, saveEdit } from './support/vacancy-edit';
import { apiAs } from './support/vacancy-team';

const AUTHOR = 'recruiter2.gambling@demo';
const INITIAL_DESCRIPTION = 'Initial private draft description';
const INITIAL_REQUIREMENTS = 'Initial private draft requirements';
const PRIVATE_DESCRIPTION = 'Unsaved private description from old identity';
const PRIVATE_REQUIREMENTS = 'Unsaved private requirements from old identity';
const CANONICAL_DESCRIPTION = 'Canonical description for new session';
const CANONICAL_REQUIREMENTS = 'Canonical requirements for new session';
const t = messages.vacancyForm;

const test = base.extend<{
  draft: { id: string; title: string; authorApi: APIRequestContext };
}>({
  draft: async ({ page, playwright }, run) => {
    const authorApi = await apiAs(playwright, AUTHOR);
    try {
      const title = `E2E-D117-IDENTITY-${randomUUID()}`;
      const id = await seedDraft({
        author: AUTHOR,
        title,
        location: 'Initial city',
      });
      try {
        const updated = await withOwner(
          (sql) => sql`
          update app.vacancy
          set description_doc = ${sql.json(textDoc(INITIAL_DESCRIPTION))},
            requirements_doc = ${sql.json(textDoc(INITIAL_REQUIREMENTS))}
          where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)}
          returning id`,
        );
        expect(updated.length).toBe(1);
        await run({ id, title, authorApi });
      } finally {
        try {
          await page.unrouteAll({ behavior: 'wait' });
        } finally {
          const live = await withOwner(async (sql) => {
            await sql`
              update app.vacancy
              set deleted_at = now(), deleted_by = created_by, delete_reason = 'D117 identity cleanup'
              where id = ${id} and title = ${title} and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`;
            return sql<{ count: number }[]>`
              select count(*)::int as count from app.vacancy
              where id = ${id} and title = ${title} and deleted_at is null`;
          });
          expect(live[0]?.count).toBe(0);
        }
      }
    } finally {
      await authorApi.dispose();
    }
  },
});

test.use({ storageState: sessionFile(AUTHOR), trace: 'off' });
test.setTimeout(60_000);

async function sessions(api: APIRequestContext) {
  const response = await api.get('/api/v1/auth/sessions');
  expect(response.status()).toBe(200);
  const list = sessionListSchema.parse(await response.json());
  const current = list.items.find((item) => item.current);
  if (!current) throw new Error('Expected current session');
  return { current, items: list.items };
}

async function readDraft(api: APIRequestContext, id: string) {
  const response = await api.get(`/api/v1/vacancies/${id}`);
  expect(response.status()).toBe(200);
  return vacancyDetailSchema.parse(await response.json());
}

async function readContent(api: APIRequestContext, id: string) {
  const response = await api.get(`/api/v1/vacancies/${id}/content`);
  expect(response.status()).toBe(200);
  return vacancyContentReadSchema.parse(await response.json());
}

async function ready(page: Page) {
  for (const field of ['description', 'requirements'] as const)
    await expect(editor(page, field)).toHaveAttribute(
      'contenteditable',
      'true',
    );
  await expect(saveEdit(page)).toBeEnabled();
  await expect(publishEdit(page)).toBeEnabled();
}

const identity = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.e2eDraftIdentity ??= crypto.randomUUID();
    return {
      marker: document.documentElement.dataset.e2eDraftIdentity,
      timeOrigin: performance.timeOrigin,
    };
  });

async function refreshRoute(page: Page, path: string) {
  const response = page.waitForResponse((answer) => {
    const request = answer.request();
    return (
      request.method() === 'GET' &&
      !request.isNavigationRequest() &&
      request.headers().rsc === '1' &&
      new URL(answer.url()).pathname === path
    );
  });
  await page.evaluate(() => {
    const next: unknown = Reflect.get(window, 'next');
    if (!next || typeof next !== 'object')
      throw new Error('Expected pinned Next runtime');
    const router: unknown = Reflect.get(next, 'router');
    if (!router || typeof router !== 'object')
      throw new Error('Expected pinned Next router');
    const refresh: unknown = Reflect.get(router, 'refresh');
    if (typeof refresh !== 'function')
      throw new Error('Expected pinned router refresh');
    refresh.call(router);
  });
  // Streaming not-found may be HTTP200; rendered state below is authoritative.
  expect((await response).headers()['content-type']).toContain(
    'text/x-component',
  );
}

function writesOf(page: Page, id: string) {
  const writes: Request[] = [];
  const path = `/api/v1/vacancies/${id}`;
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      ['POST', 'PATCH'].includes(request.method()) &&
      (pathname === path || pathname.startsWith(`${path}/`))
    )
      writes.push(request);
  });
  return writes;
}

function gate(label: string) {
  let open: () => void = () => {
    throw new Error('Gate not initialized');
  };
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    open: () => open(),
    wait: async () => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          promise,
          new Promise<never>((_resolve, reject) => {
            deadline = setTimeout(
              () => reject(new Error(`Gate deadline: ${label}`)),
              15_000,
            );
          }),
        ]);
      } finally {
        clearTimeout(deadline);
      }
    },
  };
}

async function disposeAll(jobs: readonly Promise<unknown>[]) {
  const results = await Promise.allSettled(jobs);
  expect(
    results.filter((result) => result.status === 'rejected').length,
    'All private test resources disposed',
  ).toBe(0);
}

test('a genuine new session of the same draft author replaces private buffers and Undo without a document reload [D117,ADR-020]', async ({
  page,
  context,
  playwright,
  draft,
}) => {
  const first = await sessions(draft.authorApi);
  const second = await playwright.request.newContext({ baseURL: E2E_ORIGIN });
  let oldEditor: ElementHandle<HTMLElement | SVGElement> | null = null;
  let newSession: string | null = null;
  try {
    const before = await readContent(draft.authorApi, draft.id);
    await openHydrated(page, editPath(draft.id));
    await ready(page);
    await expect(editor(page, 'description')).toHaveText(INITIAL_DESCRIPTION);
    await expect(editor(page, 'requirements')).toHaveText(INITIAL_REQUIREMENTS);
    const documentBefore = await identity(page);
    const writes = writesOf(page, draft.id);
    await replaceText(editor(page, 'description'), PRIVATE_DESCRIPTION);
    await replaceText(editor(page, 'requirements'), PRIVATE_REQUIREMENTS);
    await fieldSection(page, 'description')
      .getByRole('button', { name: tc.clear, exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: tc.undoClear, exact: true }),
    ).toBeVisible();
    oldEditor = await editor(page, 'requirements').elementHandle();
    if (!oldEditor) throw new Error('Expected old private editor');
    const updated = await withOwner(
      (sql) => sql`
      update app.vacancy
      set version = version + 1, updated_at = now(), location = 'Canonical new session city',
        description_doc = ${sql.json(textDoc(CANONICAL_DESCRIPTION))},
        requirements_doc = ${sql.json(textDoc(CANONICAL_REQUIREMENTS))}
      where id = ${draft.id} and title = ${draft.title} and created_by = ${demoId(`user:${AUTHOR}`)} and version = ${before.version}
      returning id`,
    );
    expect(updated.length).toBe(1);
    await signIn(second, AUTHOR);
    const next = await sessions(second);
    newSession = next.current.id;
    expect(newSession !== first.current.id).toBe(true);
    expect(next.items.some((item) => item.id === first.current.id)).toBe(true);
    expect((await sessions(page.request)).current.id === first.current.id).toBe(
      true,
    );
    await context.clearCookies();
    await context.addCookies((await second.storageState()).cookies);
    await refreshRoute(page, editPath(draft.id));
    await expect(editor(page, 'description')).toHaveText(CANONICAL_DESCRIPTION);
    await expect(editor(page, 'requirements')).toHaveText(
      CANONICAL_REQUIREMENTS,
    );
    await expect(
      page.getByRole('textbox', { name: new RegExp(`^${t.location.label}`) }),
    ).toHaveValue('Canonical new session city');
    await expect(
      page.getByRole('textbox', { name: new RegExp(`^${t.titleField.label}`) }),
    ).toHaveValue(draft.title);
    await ready(page);
    expect(await oldEditor.evaluate((node) => node.isConnected)).toBe(false);
    await expect(
      page.getByRole('button', { name: tc.undoClear, exact: true }),
    ).toHaveCount(0);
    for (const field of ['description', 'requirements'] as const)
      await editor(page, field).press('ControlOrMeta+z');
    await expect(editor(page, 'description')).toHaveText(CANONICAL_DESCRIPTION);
    await expect(editor(page, 'requirements')).toHaveText(
      CANONICAL_REQUIREMENTS,
    );
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const canonical = await readContent(page.request, draft.id);
    expect(canonical.version).toBe(before.version + 1);
    expect(canonical.descriptionDoc).toEqual(textDoc(CANONICAL_DESCRIPTION));
    expect(canonical.requirementsDoc).toEqual(textDoc(CANONICAL_REQUIREMENTS));
    const metadata = await readDraft(page.request, draft.id);
    expect(metadata.location).toBe('Canonical new session city');
    expect(metadata.version).toBe(canonical.version);
    expect(metadata.status).toBe('DRAFT');
    expect(canonical.status).toBe('DRAFT');
    expect((await sessions(page.request)).current.id === newSession).toBe(true);
    expect(await identity(page)).toEqual(documentBefore);
    expect(writes.length).toBe(0);
  } finally {
    try {
      const logout = await second.post('/api/v1/auth/logout', {
        headers: MUTATION_HEADERS,
        data: {},
      });
      expect(logout.status()).toBe(200);
      expect(redirectResponseSchema.parse(await logout.json()).redirectTo).toBe(
        '/login',
      );
      const remaining = await sessions(draft.authorApi);
      expect(remaining.current.id === first.current.id).toBe(true);
      if (newSession)
        expect(remaining.items.some((item) => item.id === newSession)).toBe(
          false,
        );
    } finally {
      await disposeAll([
        second.dispose(),
        ...(oldEditor ? [oldEditor.dispose()] : []),
      ]);
    }
  }
});

test('a delayed matching draft content read cannot publish or restore editors after a different actor takes the route [D117,R3]', async ({
  page,
  context,
  playwright,
  draft,
}) => {
  const foreign = await apiAs(playwright, 'hr@demo');
  const captured = gate('matching content captured');
  const release = gate('old content release');
  const settled = gate('old content settled');
  const delivered = gate('old content delivered or cancelled');
  let heldRequest: Request | null = null;
  const delivery: (
    { kind: 'finished' } | { kind: 'failed'; errorText: string | null }
  )[] = [];
  const finished = (request: Request) => {
    if (request !== heldRequest) return;
    delivery.push({ kind: 'finished' });
    delivered.open();
  };
  const failed = (request: Request) => {
    if (request !== heldRequest) return;
    delivery.push({
      kind: 'failed',
      errorText: request.failure()?.errorText ?? null,
    });
    delivered.open();
  };
  page.on('requestfinished', finished);
  page.on('requestfailed', failed);
  let oldEditor: ElementHandle<HTMLElement | SVGElement> | null = null;
  let held = false;
  try {
    const before = await readDraft(draft.authorApi, draft.id);
    await openHydrated(page, editPath(draft.id));
    await ready(page);
    await replaceText(editor(page, 'description'), PRIVATE_DESCRIPTION);
    oldEditor = await editor(page, 'description').elementHandle();
    if (!oldEditor) throw new Error('Expected old private editor');
    const documentBefore = await identity(page);
    const path = `/api/v1/vacancies/${draft.id}`;
    const writes = writesOf(page, draft.id);
    const updated = await withOwner(
      (sql) => sql`
      update app.vacancy set version = version + 1, updated_at = now(),
        description_doc = ${sql.json(textDoc(PRIVATE_DESCRIPTION))}
      where id = ${draft.id} and title = ${draft.title} and created_by = ${demoId(`user:${AUTHOR}`)} and version = ${before.version}
      returning id`,
    );
    expect(updated.length).toBe(1);
    await page.route(
      (url) => url.pathname === `${path}/content`,
      async (route) => {
        if (route.request().method() !== 'GET' || held) return route.fallback();
        held = true;
        heldRequest = route.request();
        try {
          const response = await route.fetch();
          expect(response.status()).toBe(200);
          const content = vacancyContentReadSchema.parse(await response.json());
          expect(content.id === draft.id).toBe(true);
          expect(content.canEditContent).toBe(false);
          expect(content.version).toBe(before.version + 1);
          expect(content.status).toBe('DRAFT');
          expect(content.descriptionDoc).toEqual(textDoc(PRIVATE_DESCRIPTION));
          expect(content.requirementsDoc).toEqual(
            textDoc(INITIAL_REQUIREMENTS),
          );
          captured.open();
          await release.wait();
          try {
            await route.fulfill({ response });
          } catch (error) {
            if (route.request().failure()?.errorText !== 'net::ERR_ABORTED')
              throw error;
          }
        } finally {
          settled.open();
        }
      },
    );
    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === path,
    );
    const metadata = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === path,
    );
    await expect(publishEdit(page)).toBeEnabled();
    await publishEdit(page).click();
    const stale = await refused;
    expect(stale.status()).toBe(409);
    expect(problemSchema.parse(await stale.json()).code).toBe('STALE_STATE');
    const metadataResponse = await metadata;
    expect(metadataResponse.status()).toBe(200);
    const latest = vacancyDetailSchema.parse(await metadataResponse.json());
    expect(
      isDeepStrictEqual(latest, {
        ...before,
        version: before.version + 1,
        updatedAt: latest.updatedAt,
      }),
    ).toBe(true);
    await captured.wait();
    expect(writes.length).toBe(1);
    expect(patchVacancySchema.parse(writes[0]?.postDataJSON())).toEqual({
      expectedVersion: before.version,
      descriptionDoc: textDoc(PRIVATE_DESCRIPTION),
    });
    await context.clearCookies();
    await context.addCookies((await foreign.storageState()).cookies);
    await refreshRoute(page, editPath(draft.id));
    await expect(
      page.getByRole('heading', {
        name: messages.errors.notFoundTitle,
        exact: true,
      }),
    ).toBeVisible();
    await expect(editor(page, 'description')).toHaveCount(0);
    await expect(
      page.getByText(PRIVATE_DESCRIPTION, { exact: false }),
    ).toHaveCount(0);
    await expect(
      page.getByText(INITIAL_REQUIREMENTS, { exact: false }),
    ).toHaveCount(0);
    await expect(publishEdit(page)).toHaveCount(0);
    expect(await oldEditor.evaluate((node) => node.isConnected)).toBe(false);
    await expect(
      page.getByRole('button', { name: tc.undoClear, exact: true }),
    ).toHaveCount(0);
    const denied = await page.request.get(`${path}/content`);
    expect(denied.status()).toBe(404);
    expect(problemSchema.parse(await denied.json()).code).toBe('NOT_FOUND');
    expect(await identity(page)).toEqual(documentBefore);
    release.open();
    await settled.wait();
    await delivered.wait();
    expect(delivery).toHaveLength(1);
    const [result] = delivery;
    if (result?.kind === 'failed')
      expect(result.errorText).toBe('net::ERR_ABORTED');
    else expect(result?.kind).toBe('finished');
    // Schedule a browser turn before the bounded UI and write observations.
    await page.evaluate(() => Promise.resolve());
    await page.unrouteAll({ behavior: 'wait' });
    const stillDenied = await page.request.get(`${path}/content`);
    expect(stillDenied.status()).toBe(404);
    expect(problemSchema.parse(await stillDenied.json()).code).toBe(
      'NOT_FOUND',
    );
    await expect(
      page.getByRole('heading', {
        name: messages.errors.notFoundTitle,
        exact: true,
      }),
    ).toBeVisible();
    await expect(editor(page, 'description')).toHaveCount(0);
    await expect(editor(page, 'requirements')).toHaveCount(0);
    await expect(
      page.getByText(PRIVATE_DESCRIPTION, { exact: false }),
    ).toHaveCount(0);
    await expect(
      page.getByText(INITIAL_REQUIREMENTS, { exact: false }),
    ).toHaveCount(0);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const stored = await readDraft(draft.authorApi, draft.id);
    expect(stored.status).toBe('DRAFT');
    expect(stored.version).toBe(before.version + 1);
    const content = await readContent(draft.authorApi, draft.id);
    expect(content.status).toBe('DRAFT');
    expect(content.version).toBe(before.version + 1);
    expect(content.descriptionDoc).toEqual(textDoc(PRIVATE_DESCRIPTION));
    expect(content.requirementsDoc).toEqual(textDoc(INITIAL_REQUIREMENTS));
    expect(writes.filter((request) => request.method() === 'POST').length).toBe(
      0,
    );
    expect(writes.length).toBe(1);
  } finally {
    release.open();
    page.off('requestfinished', finished);
    page.off('requestfailed', failed);
    try {
      await page.unrouteAll({ behavior: 'wait' });
    } finally {
      await disposeAll([
        foreign.dispose(),
        ...(oldEditor ? [oldEditor.dispose()] : []),
      ]);
    }
  }
});
