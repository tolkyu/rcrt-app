import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { z } from 'zod';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoId } from '../../server/db/seed';
import { E2E_ORIGIN, sessionFile, signIn } from '../support/e2e-session';
import { seedDraft } from '../support/vacancy-draft-db';
import { withOwner } from '../support/vacancy-request-db';
import { installVacancyFormsProbe, vitalsSchema } from './vacancy-forms-probe';

const AUTHOR = 'recruiter2.gambling@demo';
const fixtureTitle = `E2E-D117-PERF-${randomUUID()}`;
let draftId: string | undefined;
let state: Awaited<ReturnType<BrowserContext['storageState']>>;
const stageSchema = z.enum([
  'navigation',
  'readiness',
  'typing',
  'clear',
  'undo',
  'metrics',
  'complete',
]);
const sampleSchema = vitalsSchema.extend({
  cls: z.number().finite().nonnegative().nullable(),
  run: z.number().int().min(1).max(5),
  success: z.union([z.literal(0), z.literal(1)]),
  stage: stageSchema,
  paintResponses: z.array(z.number().finite().positive()).max(6),
});
type Sample = z.infer<typeof sampleSchema>;
const groups: {
  route: 'create' | 'draft';
  device: 'desktop' | 'mobile-4g';
  samples: Sample[];
}[] = [];

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test.beforeAll(async ({ browser }, info) => {
  if (
    !info.config.reporter.some(([name]) => name.endsWith('private-reporter.ts'))
  )
    throw new Error(
      'Authenticated form performance requires the private reporter',
    );
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    ...(existsSync(sessionFile(AUTHOR))
      ? { storageState: sessionFile(AUTHOR) }
      : {}),
  });
  try {
    if ((await context.request.get('/api/v1/me')).status() === 401)
      await signIn(context.request, AUTHOR);
    const identity = await context.request.get('/api/v1/me');
    expect(identity.status()).toBe(200);
    const me = z
      .object({
        user: z.object({ id: z.string() }),
        mfaRequired: z.literal(false),
      })
      .parse(await identity.json());
    expect(me.user.id === demoId(`user:${AUTHOR}`)).toBe(true);
    state = await context.storageState();
    draftId = await seedDraft({ author: AUTHOR, title: fixtureTitle });
  } finally {
    await context.close();
  }
});

test.afterAll(async () => {
  try {
    await mkdir('.cache', { recursive: true });
    const summary = groups.map((group) => {
      const range = (values: (number | null)[]) => {
        const numbers = values
          .filter((value) => value !== null)
          .sort((a, b) => a - b);
        return {
          count: numbers.length,
          median: numbers[Math.floor(numbers.length / 2)] ?? null,
          min: numbers[0] ?? null,
          max: numbers.at(-1) ?? null,
        };
      };
      return {
        route: group.route,
        device: group.device,
        failures: group.samples.filter((sample) => sample.success === 0).length,
        lcp: range(group.samples.map((sample) => sample.lcp)),
        cls: range(group.samples.map((sample) => sample.cls)),
        editorReady: range(group.samples.map((sample) => sample.editorReady)),
        firstTypedPaint: range(
          group.samples.map((sample) => sample.firstTypedPaint),
        ),
        labEventMax: range(group.samples.map((sample) => sample.labEventMax)),
        labPaintResponse: range(
          group.samples.flatMap((sample) => sample.paintResponses),
        ),
      };
    });
    await writeFile(
      '.cache/d117-perf-forms.json',
      `${JSON.stringify({ schemaVersion: 1, groups, summary }, null, 2)}\n`,
    );
  } finally {
    const ownedDraftId = draftId;
    if (ownedDraftId) {
      const remaining = await withOwner(async (sql) => {
        await sql`
      update app.vacancy
      set deleted_at = now(), deleted_by = created_by, delete_reason = 'D117 performance cleanup'
          where id = ${ownedDraftId} and title = ${fixtureTitle}
            and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`;
        const [row] = await sql<{ count: number }[]>`
          select count(*)::int as count from app.vacancy
          where id = ${ownedDraftId} and title = ${fixtureTitle}
            and created_by = ${demoId(`user:${AUTHOR}`)} and deleted_at is null`;
        return z.number().int().nonnegative().parse(row?.count);
      });
      await writeFile(
        '.cache/d117-perf-cleanup.json',
        `${JSON.stringify({ liveFixtures: remaining })}\n`,
      );
      expect(remaining).toBe(0);
    }
  }
});

async function paintedAction(
  page: Page,
  control: Locator,
  options: {
    selector: string;
    expected: string;
    hidden: boolean;
    event: 'keydown' | 'click';
  },
) {
  await control.scrollIntoViewIfNeeded();
  if (options.event === 'keydown') await control.click();
  await page.evaluate((pending) => {
    window.__vacancyFormsPerf.pending = {
      ...pending,
      start: null,
      duration: null,
    };
  }, options);
  if (options.event === 'keydown') await control.press('x');
  else await control.click();
  await page.waitForFunction(
    () => window.__vacancyFormsPerf.pending?.duration != null,
  );
  return z
    .number()
    .finite()
    .positive()
    .parse(
      await page.evaluate(() => window.__vacancyFormsPerf.pending?.duration),
    );
}

for (const mobile of [false, true])
  for (const route of ['create', 'draft'] as const) {
    const device = mobile ? 'mobile-4g' : 'desktop';
    test(`${device} ${route} actual editor cold readiness and response [D117, PERF-03]`, async ({
      browser,
    }) => {
      const samples: Sample[] = [];
      groups.push({ route, device, samples });
      for (let run = 1; run <= 5; run += 1) {
        const context = await browser.newContext({
          baseURL: E2E_ORIGIN,
          storageState: state,
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1440, height: 900 },
          isMobile: mobile,
          hasTouch: mobile,
          deviceScaleFactor: mobile ? 2.75 : 1,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(20_000);
        const sample: Sample = {
          run,
          success: 0,
          stage: 'navigation',
          lcp: null,
          cls: null,
          editorReady: null,
          firstTypedPaint: null,
          eventCount: 0,
          labEventMax: null,
          paintResponses: [],
        };
        try {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.clearBrowserCache');
          if (mobile) {
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await cdp.send('Network.emulateNetworkConditions', {
              offline: false,
              latency: 150,
              downloadThroughput: (1.6 * 1024 * 1024) / 8,
              uploadThroughput: (750 * 1024) / 8,
              connectionType: 'cellular4g',
            });
          }
          await page.addInitScript(installVacancyFormsProbe);
          const path =
            route === 'create'
              ? '/vacancies/new'
              : `/vacancies/${draftId}/edit`;
          const response = await page.goto(path);
          expect(response?.status()).toBe(200);
          expect(new URL(page.url()).pathname).toBe(path);
          sample.stage = 'readiness';
          await expect(page.locator('#vacancy-form-title')).toBeEditable();
          await expect(page.locator('#vacancy-form-location')).toBeEditable();
          await page.waitForFunction(
            () => window.__vacancyFormsPerf.editorReady !== null,
          );
          await page.locator('#vacancy-form-title').fill('Performance form');
          await page.locator('#vacancy-form-location').fill('Kyiv');
          await expect(page.locator('#vacancy-form-title')).toHaveValue(
            'Performance form',
          );
          await expect(page.locator('#vacancy-form-location')).toHaveValue(
            'Kyiv',
          );
          await page.locator('#vacancy-form-seniority').click();
          await expect(page.getByRole('option').first()).toBeVisible();
          await page.keyboard.press('Escape');
          for (const field of ['description', 'requirements'] as const) {
            const selector = `#vacancy-content-${field}`;
            const editor = page.locator(selector);
            await expect(editor).toHaveAttribute('contenteditable', 'true');
            sample.stage = 'typing';
            sample.paintResponses.push(
              await paintedAction(page, editor, {
                selector,
                expected: 'x',
                hidden: false,
                event: 'keydown',
              }),
            );
            await expect(editor).toHaveText('x');
            const section = page
              .locator('[data-slot="form-field"]')
              .filter({ has: editor })
              .locator('..');
            sample.stage = 'clear';
            sample.paintResponses.push(
              await paintedAction(
                page,
                section.getByRole('button', {
                  name: messages.vacancies.contentEdit.clear,
                  exact: true,
                }),
                {
                  selector,
                  expected: messages.vacancies.contentEdit.cleared,
                  hidden: true,
                  event: 'click',
                },
              ),
            );
            await expect(editor).toBeHidden();
            sample.stage = 'undo';
            sample.paintResponses.push(
              await paintedAction(
                page,
                section.getByRole('button', {
                  name: messages.vacancies.contentEdit.undoClear,
                  exact: true,
                }),
                {
                  selector,
                  expected: 'x',
                  hidden: false,
                  event: 'click',
                },
              ),
            );
            await expect(editor).toHaveText('x');
          }
          sample.stage = 'metrics';
          await page.waitForTimeout(1100);
          sample.success = 1;
          sample.stage = 'complete';
        } catch {
          // Persist fixed-stage partial evidence, never authenticated errors or DOM snapshots.
        } finally {
          const observed = vitalsSchema.safeParse(
            await page
              .evaluate(() => {
                const data = window.__vacancyFormsPerf;
                if (!data) return null;
                const {
                  lcp,
                  cls,
                  editorReady,
                  firstTypedPaint,
                  eventCount,
                  labEventMax,
                } = data;
                return {
                  lcp,
                  cls,
                  editorReady,
                  firstTypedPaint,
                  eventCount,
                  labEventMax,
                };
              })
              .catch(() => null),
          );
          if (observed.success) Object.assign(sample, observed.data);
          else sample.success = 0;
          samples.push(sampleSchema.parse(sample));
          await context.close();
          // A failed test restarts its worker; fixed per-group checkpoints retain earlier samples.
          await writeFile(
            `.cache/d117-perf-${device}-${route}.json`,
            `${JSON.stringify({ probeVersion: 1, route, device, samples }, null, 2)}\n`,
          );
        }
      }
      expect(samples.filter((sample) => sample.success === 1)).toHaveLength(5);
      const lcps = samples
        .map((sample) => sample.lcp)
        .filter((value) => value !== null)
        .sort((a, b) => a - b);
      expect(lcps).toHaveLength(5);
      expect(lcps[0]).toBeGreaterThan(0);
      expect(lcps[2]).toBeLessThan(mobile ? 2500 : 1200);
      for (const sample of samples) {
        expect(sample.cls).toBeLessThan(mobile ? 0.1 : 0.05);
        expect(sample.paintResponses).toHaveLength(6);
        expect(Math.max(...sample.paintResponses)).toBeLessThan(
          mobile ? 200 : 100,
        );
        if (sample.labEventMax !== null)
          expect(sample.labEventMax).toBeLessThan(mobile ? 200 : 100);
      }
    });
  }
