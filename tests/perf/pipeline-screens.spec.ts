import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, freemem, loadavg } from 'node:os';
import { createClient } from '@supabase/supabase-js';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { perfUserId, perfVerticalId } from '../../server/db/seed/perf';
import { E2E_ORIGIN, signIn } from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import { observeVitals, painted, readVitals } from './web-vitals';

const RUNS = Number(process.env.PERF_SCREEN_RUNS ?? 5);
const RESULTS = 'tests/perf/results/screens';
const stages = messages.candidates.stages;

type Role = 'recruiter' | 'teamLead';
type State = Awaited<ReturnType<BrowserContext['storageState']>>;

interface Actor {
  state: State;
}

let dataset: 'perf-50k' | 'demo';
let verticalId: string;
const actors = {} as Record<Role, Actor>;

const DEMO_EMAIL: Record<Role, string> = {
  recruiter: 'recruiter1.gambling@demo',
  teamLead: 'vasyl.tl@demo',
};

async function perfEmail(role: Role) {
  const userId = perfUserId(
    0,
    role === 'recruiter' ? 'RECRUITER' : 'TEAM_LEAD',
  );
  return withOwner(async (sql) => {
    const [user] = await sql<{ email: string; authUserId: string | null }[]>`
      select email, auth_user_id as "authUserId" from app.app_user where id = ${userId}`;
    if (!user) throw new Error('Perf user is missing');
    if (user.authUserId) return user.email;
    const admin = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SECRET_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    ).auth.admin;
    const { data, error } = await admin.createUser({
      email: user.email,
      email_confirm: true,
    });
    if (error || !data.user) throw new Error('Perf auth user creation failed');
    await sql`
      update app.app_user set auth_user_id = ${data.user.id}, activated_at = now()
      where id = ${userId}`;
    return user.email;
  });
}

test.beforeAll(async ({ browser }) => {
  const seeded = await withOwner(
    (sql) =>
      sql`select 1 from app.vertical where id = ${perfVerticalId(0)} limit 1`,
  );
  dataset = seeded.length > 0 ? 'perf-50k' : 'demo';
  if (dataset === 'perf-50k') verticalId = perfVerticalId(0);
  for (const role of ['recruiter', 'teamLead'] as const) {
    const email =
      dataset === 'perf-50k' ? await perfEmail(role) : DEMO_EMAIL[role];
    const context = await browser.newContext({ baseURL: E2E_ORIGIN });
    try {
      await signIn(context.request, email);
      if (dataset === 'demo' && !verticalId) {
        const response = await context.request.get('/api/v1/verticals');
        const { items } = (await response.json()) as {
          items: { id: string; name: string }[];
        };
        verticalId = items.find((item) => item.name === 'Гемблінг')!.id;
      }
      actors[role] = { state: await context.storageState() };
    } finally {
      await context.close();
    }
  }
});

type Metrics = Record<string, number>;

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)]! +
      sorted[Math.ceil((sorted.length - 1) / 2)]!) /
    2
  );
};

async function open(browser: Browser, role: Role, mobile: boolean) {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    storageState: actors[role].state,
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    isMobile: mobile,
    deviceScaleFactor: mobile ? 2.75 : 1,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  if (mobile) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
      connectionType: 'cellular4g',
    });
  }
  await observeVitals(page);
  return { context, page };
}

async function load(page: Page, path: string, ready: string, metrics: Metrics) {
  await page.goto(path);
  await expect(page.locator(ready).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await painted(page);
  metrics.lcp = (await readVitals(page)).lcp;
  expect(metrics.lcp).toBeGreaterThan(0);
}

async function interact(
  page: Page,
  metrics: Metrics,
  name: string,
  act: () => Promise<unknown>,
  settled: () => Promise<unknown>,
) {
  await page.evaluate(() => {
    const target = window as unknown as {
      __vitals: { interactions: number[] };
      __inputAt: number;
    };
    target.__vitals.interactions.length = 0;
    target.__inputAt = 0;
    const mark = (event: Event) => {
      target.__inputAt = event.timeStamp;
      for (const type of ['pointerdown', 'keydown'])
        removeEventListener(type, mark, true);
    };
    for (const type of ['pointerdown', 'keydown'])
      addEventListener(type, mark, true);
  });
  await act();
  await settled();
  metrics[`${name}.visible`] = await page.evaluate(
    () =>
      performance.now() -
      (window as unknown as { __inputAt: number }).__inputAt,
  );
  await painted(page);
  await page.waitForTimeout(150);
  metrics[`${name}.inp`] = Math.max(
    0,
    ...(await readVitals(page)).interactions,
  );
}

const waitFor = (page: Page, selector: string) => () =>
  page.locator(selector).first().waitFor({ state: 'visible' });

async function closeDialogs(page: Page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await page.locator('[role="dialog"], [role="menu"]').count())) return;
    await page.keyboard.press('Escape');
    await painted(page);
    await page.waitForTimeout(250);
  }
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
}

const boardPath = (mine = false) =>
  `/candidates/board?vertical=${verticalId}${mine ? '&mine=true' : ''}`;
const BOARD_READY = '[data-board-root] [data-board-card]';
const START_DIALOG = `[role="dialog"] h2:text-is("${messages.applications.pipeline.actions.start}")`;

async function filterMine(page: Page, metrics: Metrics, mobile: boolean) {
  const done = async () => {
    await page.waitForURL(/mine=true/);
    await page
      .locator('section[aria-busy="false"] [data-board-root]')
      .waitFor();
  };
  if (mobile) {
    await interact(
      page,
      metrics,
      'filterOpen',
      () =>
        page
          .getByRole('button', {
            name: messages.candidates.list.filtersButton,
            exact: true,
          })
          .tap(),
      waitFor(page, '#board-sheet-mine'),
    );
    await page.locator('#board-sheet-mine').tap();
    await interact(
      page,
      metrics,
      'filter',
      () =>
        page
          .getByRole('button', {
            name: messages.candidates.list.filtersSheet.apply,
          })
          .tap(),
      done,
    );
    return;
  }
  await interact(
    page,
    metrics,
    'filter',
    () => page.locator('#board-mine').click(),
    done,
  );
}

async function showMoreColumn(page: Page, metrics: Metrics, mobile: boolean) {
  const column = page.locator('[data-board-column]:visible', {
    has: page.getByRole('button', {
      name: messages.candidates.list.loadMore,
      exact: true,
    }),
  });
  if (!(await column.count())) {
    expect(dataset, '«Показати ще» is required on the perf seed').toBe('demo');
    return;
  }
  const stage = await column.first().getAttribute('data-board-column');
  const cards = page.locator(
    `[data-board-column="${stage}"] [data-board-card]`,
  );
  const before = await cards.count();
  const button = page
    .locator(`[data-board-column="${stage}"]`)
    .getByRole('button', {
      name: messages.candidates.list.loadMore,
      exact: true,
    });
  await button.scrollIntoViewIfNeeded();
  await interact(
    page,
    metrics,
    'showMore',
    () => (mobile ? button.tap() : button.click()),
    () => expect.poll(() => cards.count()).toBeGreaterThan(before),
  );
}

async function drag(page: Page, metrics: Metrics) {
  const link = page
    .locator('[data-board-column="NEW"] [data-board-link]')
    .first();
  await link.scrollIntoViewIfNeeded();
  await link.hover();
  await expect(link).toHaveAttribute('aria-roledescription', /.+/);
  const from = (await link.boundingBox())!;
  const to = (await page
    .locator('[data-board-column="IN_WORK"]')
    .boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 8);
  await interact(
    page,
    metrics,
    'dragStart',
    async () => {
      await page.mouse.down();
      await page.mouse.move(from.x + 40, from.y + 18);
    },
    waitFor(page, '.cursor-grabbing'),
  );
  await page.evaluate(() => {
    const target = window as unknown as {
      __frames: number[];
      __framing: boolean;
    };
    target.__frames = [];
    target.__framing = true;
    let last = performance.now();
    const tick = (now: number) => {
      target.__frames.push(now - last);
      last = now;
      if (target.__framing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const x = to.x + to.width / 2;
  const y = Math.min(to.y + to.height - 12, 700);
  for (let step = 1; step <= 40; step += 1) {
    await page.mouse.move(
      from.x + 40 + ((x - from.x - 40) * step) / 40,
      from.y + 18 + ((y - from.y - 18) * step) / 40,
    );
    await painted(page);
  }
  const frames = await page.evaluate(() => {
    const target = window as unknown as {
      __frames: number[];
      __framing: boolean;
    };
    target.__framing = false;
    return target.__frames.slice(1).sort((a, b) => a - b);
  });
  metrics['dragMove.frameP95'] = frames[Math.ceil(frames.length * 0.95) - 1]!;
  metrics['dragMove.frameMax'] = frames.at(-1)!;
  await interact(
    page,
    metrics,
    'drop',
    async () => {
      await page.evaluate(() => {
        addEventListener(
          'mouseup',
          (event) => {
            (window as unknown as { __inputAt: number }).__inputAt =
              event.timeStamp;
          },
          { capture: true, once: true },
        );
      });
      await page.mouse.up();
    },
    waitFor(page, START_DIALOG),
  );
}

async function boardRecruiter(page: Page, mobile: boolean, metrics: Metrics) {
  await load(page, boardPath(), BOARD_READY, metrics);
  await filterMine(page, metrics, mobile);
  const more = page
    .locator('[data-board-column="NEW"] [data-card-more] button:visible')
    .first();
  await interact(
    page,
    metrics,
    'cardMenu',
    () => (mobile ? more.tap() : more.click()),
    waitFor(page, mobile ? '[role="dialog"]' : '[role="menu"]'),
  );
  const move = page
    .getByRole(mobile ? 'button' : 'menuitem', {
      name: stages.IN_WORK,
      exact: true,
    })
    .last();
  await interact(
    page,
    metrics,
    'moveDialog',
    () => (mobile ? move.tap() : move.click()),
    waitFor(page, START_DIALOG),
  );
  await closeDialogs(page);
  await showMoreColumn(page, metrics, mobile);
  if (!mobile) {
    await load(page, boardPath(true), BOARD_READY, {});
    await drag(page, metrics);
  }
}

async function boardTeamLead(page: Page, mobile: boolean, metrics: Metrics) {
  await load(page, boardPath(), BOARD_READY, metrics);
  const decline = page
    .locator('[data-board-card]:visible')
    .getByRole('button', {
      name: messages.applications.pipeline.actions.decline,
      exact: true,
    })
    .first();
  if (await decline.count()) {
    await interact(
      page,
      metrics,
      'decisionDialog',
      () => (mobile ? decline.tap() : decline.click()),
      waitFor(page, '[role="dialog"]'),
    );
    await closeDialogs(page);
  }
  await showMoreColumn(page, metrics, mobile);
}

async function home(page: Page, mobile: boolean, metrics: Metrics) {
  await load(page, '/home', '#my-tasks-heading', metrics);
  const more = page.getByRole('button', {
    name: messages.dashboard.tasks.showMore,
    exact: true,
  });
  if (await more.count()) {
    const rows = page.locator('#my-tasks-list > li');
    const before = await rows.count();
    await interact(
      page,
      metrics,
      'showMore',
      () => (mobile ? more.tap() : more.click()),
      () => expect.poll(() => rows.count()).toBeGreaterThan(before),
    );
  }
  const decline = page
    .locator('#my-tasks-list')
    .getByRole('button', { name: /^Відхилити кандидата/ })
    .first();
  if (await decline.count()) {
    await interact(
      page,
      metrics,
      'decisionDialog',
      () => (mobile ? decline.tap() : decline.click()),
      waitFor(page, '[role="dialog"]'),
    );
    await closeDialogs(page);
  }
}

async function cardPath(browser: Browser, role: Role) {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    storageState: actors[role].state,
  });
  try {
    const stage = role === 'recruiter' ? 'NEW' : 'SUBMITTED_TO_TL';
    const page = await context.newPage();
    await page.goto(boardPath(role === 'recruiter'));
    const link = page
      .locator(`[data-board-column="${stage}"] [data-board-card]`, {
        has:
          role === 'teamLead'
            ? page.getByRole('button', {
                name: messages.applications.pipeline.actions.decline,
                exact: true,
              })
            : page.locator('[data-board-link]'),
      })
      .first()
      .locator('[data-board-link]');
    return (await link.getAttribute('href'))!;
  } finally {
    await context.close();
  }
}

async function card(
  page: Page,
  mobile: boolean,
  metrics: Metrics,
  path: string,
  role: Role,
) {
  const primary = role === 'recruiter' ? 'start' : 'decline';
  const action = page
    .locator(`[data-card-action="${primary}"]:visible`)
    .first();
  await load(
    page,
    path,
    `[data-card-action="${primary}"] >> visible=true`,
    metrics,
  );
  const more = page.locator('[data-card-more] button:visible').last();
  if (await more.count()) {
    await interact(
      page,
      metrics,
      'cardMenu',
      () => (mobile ? more.tap() : more.click()),
      waitFor(page, '[role="dialog"], [role="menu"]'),
    );
    await closeDialogs(page);
  }
  await interact(
    page,
    metrics,
    role === 'recruiter' ? 'moveDialog' : 'decisionDialog',
    () => (mobile ? action.tap() : action.click()),
    waitFor(page, role === 'recruiter' ? START_DIALOG : '[role="dialog"]'),
  );
}

const SCREENS = [
  ['board', 'recruiter'],
  ['board', 'teamLead'],
  ['home', 'recruiter'],
  ['home', 'teamLead'],
  ['card', 'recruiter'],
  ['card', 'teamLead'],
] as const;

for (const mobile of [false, true]) {
  const device = mobile ? 'mobile-4g' : 'desktop';
  for (const [screen, role] of SCREENS) {
    test(`${device} ${screen} ${role} vitals [PERF-03]`, async ({
      browser,
    }) => {
      const path = screen === 'card' ? await cardPath(browser, role) : '';
      const samples: Metrics[] = [];
      const startedAt = Date.now();
      for (let run = 0; run < RUNS; run += 1) {
        const { context, page } = await open(browser, role, mobile);
        const metrics: Metrics = {};
        try {
          if (screen === 'home') await home(page, mobile, metrics);
          else if (screen === 'card')
            await card(page, mobile, metrics, path, role);
          else if (role === 'recruiter')
            await boardRecruiter(page, mobile, metrics);
          else await boardTeamLead(page, mobile, metrics);
          await painted(page);
          metrics.cls = (await readVitals(page)).cls;
          metrics.dom = await page.locator('*').count();
        } finally {
          await context.close();
        }
        samples.push(metrics);
      }
      const summary = Object.fromEntries(
        [...new Set(samples.flatMap(Object.keys))].map((key) => {
          const values = samples.flatMap((sample) =>
            sample[key] === undefined ? [] : [sample[key]],
          );
          return [
            key,
            {
              median: median(values),
              min: Math.min(...values),
              max: Math.max(...values),
              runs: values.length,
            },
          ];
        }),
      );
      await mkdir(RESULTS, { recursive: true });
      await writeFile(
        `${RESULTS}/${device}-${screen}-${role}.json`,
        `${JSON.stringify(
          {
            measuredAt: new Date().toISOString(),
            dataset,
            seconds: (Date.now() - startedAt) / 1000,
            machine: {
              cpus: cpus().length,
              freeGb: freemem() / 1024 ** 3,
              loadavg: loadavg(),
            },
            summary,
            samples,
          },
          null,
          2,
        )}\n`,
      );
      expect
        .soft(summary.lcp!.median, 'LCP')
        .toBeLessThan(mobile ? 2500 : 1200);
      expect.soft(summary.cls!.max, 'CLS').toBeLessThan(mobile ? 0.1 : 0.05);
      for (const [key, value] of Object.entries(summary))
        if (key.endsWith('.inp'))
          expect.soft(value.median, key).toBeLessThan(mobile ? 200 : 100);
    });
  }
}
