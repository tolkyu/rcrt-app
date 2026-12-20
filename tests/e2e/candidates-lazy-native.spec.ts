import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import messages from '../../messages/uk.json' with { type: 'json' };
import { candidateCardSchema } from '../../lib/schemas/candidate-card';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  collapsedActionTarget,
  moreActions,
  openCollapsedAction,
} from './support/card-actions';
import { createCandidate, removeCandidate } from './support/candidates';
import { withApi } from './support/candidate';

const kinds = ['add', 'transfer', 'former', 'merge', 'delete'] as const;
type Kind = (typeof kinds)[number];
const actions = messages.candidates.actions;
const former = messages.candidates.former;
const chunkDir = fileURLToPath(
  new URL('../../.next/static/chunks/', import.meta.url),
);

function emittedChunks() {
  const chunks = readdirSync(chunkDir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js'))
    .map((name) => ({
      name: name.replaceAll('\\', '/'),
      body: readFileSync(`${chunkDir}/${name}`, 'utf8'),
    }));
  const hosts = chunks.filter(
    ({ body }) =>
      body.includes('flagOpener') &&
      body.includes('case"merge"') &&
      body.includes('onCloseAutoFocus'),
  );
  expect(hosts).toHaveLength(1);
  const host = hosts[0];
  if (!host) throw Error('Built renderer missing');
  const lazy = new Map(
    [
      ...host.body.matchAll(
        /(\w+)=\(0,\w+\.lazy\)\(\(\)=>[\s\S]*?\.then\(\w+\.bind\(\w+,(\d+)\)\)\)/g,
      ),
    ].map((m) => [m[1], m[2]]),
  );
  const leaves = Object.fromEntries(
    kinds.map((kind) => {
      const variable = new RegExp(
        `case"${kind}":\\w+=\\(0,\\w+\\.jsx\\)\\((\\w+),`,
      ).exec(host.body)?.[1];
      const id = variable ? lazy.get(variable) : undefined;
      if (!id) throw Error('Built form loader missing: ' + kind);
      const definitions = chunks.filter(({ body }) =>
        new RegExp(`(?:[,{])${id}:(?:\\([^)]*\\)|\\w+)=>`).test(body),
      );
      expect(definitions).toHaveLength(1);
      const definition = definitions[0];
      if (!definition) throw Error('Built form definition missing: ' + kind);
      return [kind, '/_next/static/chunks/' + definition.name];
    }),
  );
  return {
    host: '/_next/static/chunks/' + host.name,
    leaves: z
      .object({
        add: z.string(),
        transfer: z.string(),
        former: z.string(),
        merge: z.string(),
        delete: z.string(),
      })
      .parse(leaves),
  };
}

const chunks = emittedChunks();
const operations = {
  add: {
    label: actions.addToVacancy,
    title: messages.applications.add.title,
    failed: messages.applications.add.loadFailed,
  },
  transfer: {
    label: actions.transfer,
    title: messages.candidates.transfer.title,
    failed: messages.candidates.transfer.loadFailed,
  },
  former: {
    label: actions.setFormerEmployee,
    title: former.set.title,
    failed: former.loadFailed,
  },
  merge: {
    label: actions.merge,
    title: messages.candidates.merge.title,
    failed: messages.candidates.merge.loadFailed,
  },
  delete: {
    label: actions.delete,
    title: messages.candidates.delete.title,
    failed: messages.candidates.delete.loadFailed,
  },
} satisfies Record<Kind, { label: string; title: string; failed: string }>;

function latch() {
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

async function holdChunk(page: Page, path: string) {
  const seen = latch();
  const finish = latch();
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      seen.release();
      await finish.ready;
      await route.continue();
    },
  );
  return { seen: seen.ready, release: finish.release };
}

async function openAction(page: Page, kind: Kind, keyboard = false) {
  const label = operations[kind].label;
  if (kind === 'add' || kind === 'transfer')
    return openCollapsedAction(page, label);
  if (kind === 'delete' && (page.viewportSize()?.width ?? 0) >= 768) {
    const target = collapsedActionTarget(page, label);
    if (keyboard) {
      await target.focus();
      await page.keyboard.press('Enter');
    } else await openCollapsedAction(page, label);
    return;
  }
  if (keyboard) {
    await moreActions(page).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: label, exact: true }).focus();
    await page.keyboard.press('Enter');
  } else {
    await moreActions(page).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  }
}

function form(page: Page, kind: Kind) {
  return page.getByRole(kind === 'add' ? 'dialog' : 'alertdialog', {
    name: operations[kind].title,
    exact: true,
  });
}

async function closeForm(page: Page, kind: Kind) {
  const close =
    kind === 'add'
      ? form(page, kind)
          .getByRole('button', { name: messages.common.close, exact: true })
          .last()
      : form(page, kind).getByRole('button', {
          name:
            kind === 'delete'
              ? messages.candidates.delete.keep
              : messages.common.cancel,
          exact: true,
        });
  await close.click();
}

async function expectOpener(page: Page, kind: Kind) {
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  if (phone || kind === 'former' || kind === 'merge')
    await expect(moreActions(page)).toBeFocused();
  else
    await expect(
      collapsedActionTarget(page, operations[kind].label),
    ).toBeFocused();
}

async function refreshCanonical(page: Page, path: string) {
  await page.clock.fastForward(31_000);
  const response = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === path &&
      r.request().method() === 'GET' &&
      r.ok(),
  );
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    window.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    window.dispatchEvent(new Event('visibilitychange'));
  });
  await response;
}

test.describe('real lazy candidate dialogs [CAND-02, CAND-05, PERF-04]', () => {
  test.use({ storageState: sessionFile('admin@demo') });
  let created: string[] = [];
  const releases: (() => void)[] = [];

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    created = [
      await createCandidate(`Нативна перевірка ${randomUUID().slice(0, 8)}`),
    ];
  });
  test.afterEach(async ({ page }) => {
    for (const release of releases.splice(0)) release();
    await page.unrouteAll({ behavior: 'wait' });
    for (const id of created) await removeCandidate(id);
  });

  for (const kind of kinds) {
    test(`${kind}: holds real host then leaf and returns focus`, async ({
      page,
    }) => {
      const id = created[0]!;
      const host = await holdChunk(page, chunks.host);
      const leaf = await holdChunk(page, chunks.leaves[kind]);
      releases.push(host.release, leaf.release);
      await openHydrated(page, `/candidates/${id}`);
      await openAction(page, kind, true);
      await host.seen;
      await expect(form(page, kind)).toHaveCount(0);
      host.release();
      await leaf.seen;
      await expect(form(page, kind)).toHaveCount(0);
      leaf.release();
      await expect(form(page, kind)).toBeVisible();
      await closeForm(page, kind);
      await expect(form(page, kind)).toHaveCount(0);
      await expectOpener(page, kind);
    });

    for (const layer of ['host', 'leaf'] as const) {
      test(`${kind}: actual ${layer} chunk abort has localized feedback and reload recovery`, async ({
        page,
      }) => {
        const path = layer === 'host' ? chunks.host : chunks.leaves[kind];
        let blocked = 0;
        let writes = 0;
        page.on('request', (r) => {
          if (
            new URL(r.url()).pathname.startsWith('/api/v1/candidates/') &&
            !['GET', 'HEAD'].includes(r.method())
          )
            writes += 1;
        });
        await page.route(
          (url) => url.pathname === path,
          async (route) => {
            blocked += 1;
            await route.abort('failed');
          },
        );
        await openHydrated(page, `/candidates/${created[0]}`);
        await openAction(page, kind);
        await expect(
          page.getByText(operations[kind].failed, { exact: true }),
        ).toBeVisible();
        expect(blocked).toBe(1);
        expect(writes).toBe(0);
        await expect(form(page, kind)).toHaveCount(0);
        await expectOpener(page, kind);
        await page.unrouteAll({ behavior: 'wait' });
        await page.reload();
        await openAction(page, kind);
        await expect(form(page, kind)).toBeVisible();
        await closeForm(page, kind);
        await expectOpener(page, kind);
      });
    }
  }

  for (const layer of ['host', 'leaf'] as const) {
    test(`former: real version change during held ${layer} freezes opening`, async ({
      page,
    }) => {
      const id = created[0]!;
      const held = await holdChunk(
        page,
        layer === 'host' ? chunks.host : chunks.leaves.former,
      );
      releases.push(held.release);
      let writes = 0;
      page.on('request', (r) => {
        if (r.url().endsWith('/former-employee') && r.method() === 'PUT')
          writes += 1;
      });
      await openHydrated(page, `/candidates/${id}`);
      await openAction(page, 'former');
      await held.seen;
      await withApi('admin@demo', async (api) => {
        const before = candidateCardSchema.parse(
          await (await api.get(`/api/v1/candidates/${id}`)).json(),
        );
        const response = await api.patch(`/api/v1/candidates/${id}`, {
          headers: MUTATION_HEADERS,
          data: { expectedVersion: before.version, location: 'Львів' },
        });
        expect(response.status()).toBe(200);
      });
      await refreshCanonical(page, `/api/v1/candidates/${id}`);
      held.release();
      await expect(form(page, 'former').getByRole('alert')).toContainText(
        former.error.stale,
      );
      await expect(
        form(page, 'former').getByLabel(new RegExp(former.leftOn)),
      ).toHaveCount(0);
      expect(writes).toBe(0);
      await form(page, 'former')
        .getByRole('button', { name: messages.common.close, exact: true })
        .click();
      await expectOpener(page, 'former');
    });

    test(`former: real cookie actor retirement during held ${layer} cannot resurrect opening`, async ({
      page,
      context,
    }) => {
      const id = created[0]!;
      const held = await holdChunk(
        page,
        layer === 'host' ? chunks.host : chunks.leaves.former,
      );
      releases.push(held.release);
      let writes = 0;
      page.on('request', (r) => {
        if (r.url().endsWith('/former-employee') && r.method() === 'PUT')
          writes += 1;
      });
      await openHydrated(page, `/candidates/${id}`);
      await openAction(page, 'former');
      await held.seen;
      const original = await context.cookies();
      const alternate = z
        .object({
          cookies: z.array(
            z.object({
              name: z.string(),
              value: z.string(),
              domain: z.string(),
              path: z.string(),
              expires: z.number(),
              httpOnly: z.boolean(),
              secure: z.boolean(),
              sameSite: z.enum(['Strict', 'Lax', 'None']),
            }),
          ),
        })
        .parse(
          JSON.parse(
            readFileSync(sessionFile('recruiter.crypto@demo'), 'utf8'),
          ),
        );
      await context.clearCookies();
      await context.addCookies(alternate.cookies);
      await refreshCanonical(page, '/api/v1/me');
      held.release();
      await expect(form(page, 'former')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(
        /Нативна перевірка/,
      );
      await context.clearCookies();
      await context.addCookies(original);
      expect(writes).toBe(0);
      await expect(
        page.getByText(former.set.done, { exact: true }),
      ).toHaveCount(0);
    });
  }

  test('former: a real version change retires an already typed date', async ({
    page,
  }) => {
    const id = created[0]!;
    let writes = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/former-employee') && r.method() === 'PUT')
        writes += 1;
    });
    await openHydrated(page, `/candidates/${id}`);
    await openAction(page, 'former');
    await form(page, 'former')
      .getByLabel(new RegExp(former.leftOn))
      .fill('2026-10-01');
    await withApi('admin@demo', async (api) => {
      const before = candidateCardSchema.parse(
        await (await api.get(`/api/v1/candidates/${id}`)).json(),
      );
      expect(
        (
          await api.patch(`/api/v1/candidates/${id}`, {
            headers: MUTATION_HEADERS,
            data: { expectedVersion: before.version, location: 'Львів' },
          })
        ).status(),
      ).toBe(200);
    });
    await refreshCanonical(page, `/api/v1/candidates/${id}`);
    await expect(form(page, 'former').getByRole('alert')).toContainText(
      former.error.stale,
    );
    await expect(
      form(page, 'former').getByLabel(new RegExp(former.leftOn)),
    ).toHaveCount(0);
    expect(writes).toBe(0);
  });

  test('merge: real selected-record version change retires the typed confirmation', async ({
    page,
  }) => {
    const otherName = `Нативний дубль ${randomUUID().slice(0, 8)}`;
    const other = await createCandidate(otherName);
    created.push(other);
    let writes = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/merge') && r.method() === 'POST') writes += 1;
    });
    await openHydrated(page, `/candidates/${created[0]}`);
    await openAction(page, 'merge');
    const dialog = form(page, 'merge');
    await dialog
      .getByRole('searchbox', {
        name: new RegExp(messages.candidates.merge.search),
      })
      .fill(otherName);
    await dialog
      .getByRole('list', { name: messages.candidates.merge.results })
      .getByRole('button')
      .click();
    await dialog
      .getByRole('textbox', {
        name: new RegExp(messages.candidates.merge.reason),
      })
      .fill('Два записи однієї людини');
    await withApi('admin@demo', async (api) => {
      const before = candidateCardSchema.parse(
        await (await api.get(`/api/v1/candidates/${other}`)).json(),
      );
      expect(
        (
          await api.patch(`/api/v1/candidates/${other}`, {
            headers: MUTATION_HEADERS,
            data: { expectedVersion: before.version, location: 'Львів' },
          })
        ).status(),
      ).toBe(200);
    });
    await refreshCanonical(page, `/api/v1/candidates/${other}`);
    await expect(dialog.getByRole('alert')).toContainText(
      messages.candidates.merge.error.stale,
    );
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    expect(writes).toBe(0);
    await dialog
      .getByRole('button', { name: messages.common.close, exact: true })
      .click();
    await expectOpener(page, 'merge');
  });

  test('former: double activation writes once; held actual success after navigation stays silent', async ({
    page,
  }) => {
    const id = created[0]!;
    const stored = latch();
    const finish = latch();
    const delivered = latch();
    releases.push(finish.release);
    let writes = 0;
    await page.route(
      `**/api/v1/candidates/${id}/former-employee`,
      async (route) => {
        if (route.request().method() !== 'PUT') return route.continue();
        writes += 1;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        stored.release();
        await finish.ready;
        await route.fulfill({ response });
        delivered.release();
      },
    );
    await openHydrated(page, `/candidates/${id}`);
    await openAction(page, 'former');
    const dialog = form(page, 'former');
    await dialog.getByLabel(new RegExp(former.leftOn)).fill('2026-10-01');
    await dialog
      .getByRole('button', { name: former.set.confirm, exact: true })
      .dblclick();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+Enter');
    await stored.ready;
    await page
      .locator('a[href="/candidates"]')
      .first()
      .evaluate((link) => {
        if (!(link instanceof HTMLAnchorElement))
          throw Error('Card back link missing');
        link.click();
      });
    await expect(page).toHaveURL(/\/candidates(?:\?|$)/);
    const completed = page.waitForEvent(
      'requestfinished',
      (request) =>
        request.url().endsWith('/former-employee') &&
        request.method() === 'PUT',
    );
    finish.release();
    await delivered.ready;
    await completed;
    await expect(page.getByText(former.set.done, { exact: true })).toHaveCount(
      0,
    );
    expect(writes).toBe(1);
    await withApi('admin@demo', async (api) => {
      const card = candidateCardSchema.parse(
        await (await api.get(`/api/v1/candidates/${id}`)).json(),
      );
      expect(card.version).toBe(2);
      expect(card.formerEmployee).toBe(true);
      expect(card.formerEmployeeLeftOn).toBe('2026-10-01');
    });
  });
});
