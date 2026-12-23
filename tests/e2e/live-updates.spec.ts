import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile, signIn } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  changes,
  changesFor,
  insertOwnChange,
  joinTopic,
  joins,
  realtimeSession,
  removeOwnChange,
  tapRealtime,
  waitForJoin,
} from './support/live';
import {
  advance,
  button,
  candidateName,
  cleanup,
  copy,
  dialogOf,
  MEET,
  openCard,
  pickMenuItem,
  seedApplication,
  status,
  VACANCY,
  type Seeded,
} from './support/pipeline';
import { REALTIME_SESSION_PATH, withoutLiveUpdates } from './support/realtime';

const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const TARAS = 'taras.tl@demo';
const CRYPTO = 'recruiter.crypto@demo';
const FEW_SECONDS = 5_000;
const PAYLOAD_KEYS = [
  'at',
  'entityId',
  'entityType',
  'id',
  'kind',
  'mutationId',
  'verticalId',
];

let seeded: Seeded | null = null;
const contexts: BrowserContext[] = [];

test.beforeEach(async () => {
  test.setTimeout(240_000);
  await resetRateLimits();
});
test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close();
  await cleanup(seeded);
  seeded = null;
});

type Stage = 'IN_WORK' | 'SUBMITTED_TO_TL';

async function start(page: Page) {
  await button(page, copy.actions.start).click();
  return dialogOf(page).getByRole('button', { name: copy.start.confirm });
}

async function submit(page: Page) {
  await button(page, copy.actions.submit).click();
  const dialog = dialogOf(page);
  await dialog.getByLabel(new RegExp(copy.submit.meetUrl)).fill(MEET);
  await dialog
    .getByLabel(new RegExp(copy.submit.notes))
    .fill('Нотатки зі скринінгу');
  await dialog.getByLabel(new RegExp(copy.submit.summary)).fill('Рекомендую');
  return dialog.getByRole('button', { name: copy.submit.confirm });
}

async function moveBack(page: Page) {
  const item = page.getByRole('menuitem', {
    name: copy.menu.moveBack,
    exact: true,
  });
  if (await item.isVisible()) await item.click();
  else await pickMenuItem(page, copy.menu.moveBack);
  const dialog = dialogOf(page);
  await dialog
    .getByLabel(new RegExp(copy.moveBack.comment))
    .fill('Потрібно уточнити умови');
  return dialog.getByRole('button', { name: copy.moveBack.confirm });
}

const onCard = (page: Page, stage: Stage) =>
  page
    .waitForFunction(
      (text) =>
        document
          .querySelector('[data-pipeline-status] [role="status"]')
          ?.textContent?.includes(text),
      stage === 'IN_WORK' ? copy.status.inWork : copy.status.pending,
      { polling: 25, timeout: 15_000 },
    )
    .then(() => Date.now());

const funnelCount = (page: Page, stage: Stage) =>
  page
    .getByRole('list', { name: messages.vacancies.candidates.funnelLabel })
    .getByRole('listitem')
    .filter({ hasText: messages.candidates.stages[stage] })
    .locator('span')
    .last();

const openPage = async (context: BrowserContext) => {
  const page = await context.newPage();
  return { page, tap: tapRealtime(page) };
};

test('a move by one user reaches the card and the vacancy page of another [ADR-007]', async ({
  browser,
}, info) => {
  const name = candidateName(info, 'живе');
  seeded = await seedApplication(RECRUITER, name);
  const { applicationId } = seeded;

  const actor = await browser.newContext({ storageState: sessionFile(HEAD) });
  const watcher = await browser.newContext({
    storageState: sessionFile(RECRUITER),
  });
  contexts.push(actor, watcher);

  const a = await openPage(actor);
  const card = await openPage(watcher);
  const vacancy = await openPage(watcher);
  const offline = await openPage(watcher);
  await withoutLiveUpdates(offline.page);

  await openCard(a.page, seeded, name);
  for (const { page } of [card, offline]) {
    await page.goto(`/candidates/${seeded.candidateId}`);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  await openHydrated(vacancy.page, `/vacancies/${VACANCY}`);
  await expect(funnelCount(vacancy.page, 'IN_WORK')).toHaveText(/^\d+$/);
  for (const { tap } of [a, card, vacancy]) await waitForJoin(tap);

  const base = {
    IN_WORK: Number(await funnelCount(vacancy.page, 'IN_WORK').textContent()),
    SUBMITTED_TO_TL: Number(
      await funnelCount(vacancy.page, 'SUBMITTED_TO_TL').textContent(),
    ),
  };
  let navigations = 0;
  for (const { page } of [card, vacancy])
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations += 1;
    });

  const moves = [
    [start, 'IN_WORK'],
    ...Array.from({ length: 9 }, (_, index) =>
      index % 2 === 0
        ? ([submit, 'SUBMITTED_TO_TL'] as const)
        : ([moveBack, 'IN_WORK'] as const),
    ),
  ] as const;

  const samples: {
    stage: Stage;
    cardFromClick: number;
    cardFromResponse: number;
    vacancyFromClick: number;
  }[] = [];
  for (const [prepare, stage] of moves) {
    const confirm = await prepare(a.page);
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');

    const reads: string[] = [];
    const track = (request: { method(): string; url(): string }) => {
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.pathname.startsWith('/api/v1/'))
        reads.push(url.pathname + url.search);
    };
    a.page.on('request', track);
    const write = a.page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().includes(`/api/v1/applications/${applicationId}/`),
    );
    const onVacancy = expect
      .poll(
        async () =>
          Number(await funnelCount(vacancy.page, stage).textContent()),
        { intervals: [25], timeout: 15_000 },
      )
      .toBe(base[stage] + 1)
      .then(() => Date.now());
    const seenOnCard = onCard(card.page, stage);
    const seenFrames = a.tap.received.length;

    const clicked = Date.now();
    await confirm.click();
    const response = await write;
    const answered = Date.now();
    const [cardAt, vacancyAt] = await Promise.all([seenOnCard, onVacancy]);
    await expect(dialogOf(a.page)).toBeHidden();
    await expect(status(a.page)).toContainText(
      stage === 'IN_WORK' ? copy.status.inWork : copy.status.pending,
    );

    const mutationId = response.request().headers()['x-mutation-id'];
    await expect
      .poll(() =>
        changesFor(a.tap.received.slice(seenFrames), applicationId).map(
          (change) => change.mutationId,
        ),
      )
      .toContain(mutationId);
    a.page.off('request', track);
    const repeated = reads.filter((url, index) => reads.indexOf(url) !== index);
    expect(repeated, 'own change refetched twice').toEqual([]);
    expect(reads.length, 'own change was never refetched').toBeGreaterThan(0);

    samples.push({
      stage,
      cardFromClick: cardAt - clicked,
      cardFromResponse: cardAt - answered,
      vacancyFromClick: vacancyAt - clicked,
    });
  }

  writeFileSync(
    info.outputPath('latency.json'),
    JSON.stringify(samples, null, 2),
  );
  for (const sample of samples) {
    expect(sample.cardFromClick).toBeLessThan(FEW_SECONDS);
    expect(sample.vacancyFromClick).toBeLessThan(FEW_SECONDS);
  }
  expect(navigations).toBe(0);
  await expect(status(offline.page)).toHaveText(copy.status.new);
  expect(changesFor(card.tap.received, applicationId).length).toBe(
    moves.length,
  );
});

test('other verticals get nothing, a same-vertical Team Lead gets opaque ids only [VIS-02]', async ({
  browser,
}, info) => {
  const name = candidateName(info, 'ізоляція');
  seeded = await seedApplication(RECRUITER, name);
  const { applicationId, candidateId } = seeded;
  const cryptoSession = await realtimeSession(CRYPTO);
  const cryptoVertical = cryptoSession.topics
    .find((topic) => topic.startsWith('vertical:'))!
    .slice('vertical:'.length);

  const open = async (user: Parameters<typeof sessionFile>[0]) => {
    const context = await browser.newContext({
      storageState: sessionFile(user),
    });
    contexts.push(context);
    const opened = await openPage(context);
    await openHydrated(opened.page, '/profile');
    return opened;
  };
  const owner = await open(RECRUITER);
  const taras = await open(TARAS);
  const crypto = await open(CRYPTO);
  const financeContext = await browser.newContext({
    storageState: sessionFile('finance@demo'),
  });
  contexts.push(financeContext);
  const finance = await openPage(financeContext);
  const financeSession = finance.page.waitForResponse((response) =>
    response.url().endsWith(REALTIME_SESSION_PATH),
  );
  await finance.page.goto('/profile');
  expect(
    ((await (await financeSession).json()) as { topics: string[] }).topics,
  ).toEqual([]);
  for (const { tap } of [owner, taras, crypto]) await waitForJoin(tap);

  await advance(RECRUITER, applicationId, 'SUBMITTED_TO_TL');
  await expect
    .poll(() => changesFor(owner.tap.received, applicationId).length)
    .toBe(2);
  const sentinel = randomUUID();
  try {
    await insertOwnChange(sentinel, cryptoVertical);
    await expect
      .poll(() => changesFor(crypto.tap.received, sentinel).length)
      .toBe(1);
  } finally {
    await removeOwnChange(sentinel);
  }

  expect(changesFor(crypto.tap.received, applicationId)).toEqual([]);
  expect(changesFor(owner.tap.received, sentinel)).toEqual([]);
  expect(changesFor(taras.tap.received, sentinel)).toEqual([]);
  expect(finance.tap.opened).toEqual([]);

  await expect
    .poll(() => changesFor(taras.tap.received, applicationId).length)
    .toBe(2);
  const api = await taras.page.request.get(
    `/api/v1/applications/${applicationId}`,
  );
  expect(api.status()).toBe(404);
  expect(
    (
      await taras.page.request.get(`/api/v1/candidates/${candidateId}`)
    ).status(),
  ).toBe(404);

  for (const { tap } of [owner, taras, crypto]) {
    for (const change of changes(tap.received))
      expect(Object.keys(change).sort()).toEqual(PAYLOAD_KEYS);
    const inbound = tap.received.join('\n');
    for (const secret of [name, ...name.split(' '), '@demo', MEET])
      expect(inbound.includes(secret), 'frame carries personal data').toBe(
        false,
      );
  }
});

test('the server refuses foreign topics and public channels receive nothing [DG-11]', async () => {
  const owner = await realtimeSession(RECRUITER);
  const head = await realtimeSession(HEAD);
  const taras = await realtimeSession(TARAS);
  const outsider = await realtimeSession(CRYPTO);
  const vertical = owner.topics.find((topic) => topic.startsWith('vertical:'))!;
  const headUser = head.topics.find((topic) => topic.startsWith('user:'))!;
  const clients: Awaited<ReturnType<typeof joinTopic>>[] = [];
  const join = async (...input: Parameters<typeof joinTopic>) => {
    const client = await joinTopic(...input);
    clients.push(client);
    return client;
  };
  const sentinel = randomUUID();
  try {
    const member = await join(owner, vertical, { token: owner.accessToken });
    const peer = await join(head, vertical, { token: head.accessToken });
    expect(member.status).toBe('SUBSCRIBED');
    expect(peer.status).toBe('SUBSCRIBED');

    for (const [topic, token] of [
      [vertical, outsider.accessToken],
      [headUser, owner.accessToken],
      [headUser, taras.accessToken],
      [vertical, undefined],
    ] as const) {
      const refused = await join(owner, topic, token ? { token } : {});
      expect(refused.status).toBe('CHANNEL_ERROR');
    }

    const publicListeners = [
      await join(owner, vertical, { isPrivate: false }),
      await join(outsider, vertical, {
        token: outsider.accessToken,
        isPrivate: false,
      }),
    ];
    const publicSender = await join(owner, vertical, { isPrivate: false });
    await publicSender.send({ forged: 'public' });
    await member.send({ forged: 'private' });
    await insertOwnChange(sentinel, vertical.slice('vertical:'.length));

    for (const listener of [member, peer])
      await expect
        .poll(() => listener.received.join().includes(sentinel))
        .toBe(true);
    for (const listener of [member, peer])
      expect(listener.received.join()).not.toContain('forged');
    for (const listener of publicListeners)
      expect(listener.received.join()).not.toContain(sentinel);
  } finally {
    for (const client of clients) await client.close();
    await removeOwnChange(sentinel);
  }
});

test('refetches after a dropped connection', async ({ browser }, info) => {
  const name = candidateName(info, 'обрив');
  seeded = await seedApplication(RECRUITER, name);
  const context = await browser.newContext({ storageState: sessionFile(HEAD) });
  contexts.push(context);
  const page = await context.newPage();

  const received: string[] = [];
  let blocked = false;
  let refused = 0;
  let drop = async () => {};
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (socket) => {
    if (blocked) {
      refused += 1;
      void socket.close({ code: 4000 });
      return;
    }
    const server = socket.connectToServer();
    server.onMessage((message) => {
      received.push(message.toString());
      socket.send(message);
    });
    socket.onMessage((message) => server.send(message));
    drop = async () => {
      await server.close();
      await socket.close({ code: 4000 });
    };
  });
  await openCard(page, seeded, name);
  await expect.poll(() => joins(received)).toBe(2);
  await expect(status(page)).toHaveText(copy.status.new);

  blocked = true;
  await drop();
  await advance(RECRUITER, seeded.applicationId, 'IN_WORK');
  await expect.poll(() => refused, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(status(page)).toHaveText(copy.status.new);

  blocked = false;
  await expect(status(page)).toContainText(copy.status.inWork, {
    timeout: 30_000,
  });
  await expect.poll(() => joins(received)).toBe(4);
  expect(changesFor(received, seeded.applicationId)).toEqual([]);
});

test('a renewed token keeps the subscription', async ({ browser }, info) => {
  const name = candidateName(info, 'токен');
  seeded = await seedApplication(RECRUITER, name);
  const context = await browser.newContext();
  contexts.push(context);
  await signIn(context.request, HEAD);
  const { page, tap } = await openPage(context);
  await page.route(
    `**${REALTIME_SESSION_PATH}`,
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: {
          ...body,
          expiresAt: new Date(Date.now() + 75_000).toISOString(),
        },
      });
    },
    { times: 1 },
  );
  await openCard(page, seeded, name);
  await waitForJoin(tap);
  await expireSessionCookie(context);

  const tokens = (event: string) =>
    tap.sent
      .filter((frame) => frame.includes(`"${event}"`))
      .flatMap((frame) => /"access_token":"([^"]+)"/.exec(frame)?.[1] ?? []);
  await expect
    .poll(
      () => {
        const joined = new Set(tokens('phx_join'));
        return tokens('access_token').filter((token) => !joined.has(token))
          .length;
      },
      { timeout: 40_000 },
    )
    .toBeGreaterThanOrEqual(2);

  await advance(RECRUITER, seeded.applicationId, 'IN_WORK');
  await expect(status(page)).toContainText(copy.status.inWork);
  expect(changesFor(tap.received, seeded.applicationId).length).toBe(1);
  expect(tap.opened.length).toBe(1);
  expect(
    tap.received.filter((frame) => /"phx_(close|error)"/.test(frame)),
  ).toEqual([]);
});

test('sign-out closes the socket', async ({ browser }, info) => {
  const name = candidateName(info, 'вихід');
  seeded = await seedApplication(RECRUITER, name);
  const context = await browser.newContext();
  contexts.push(context);
  await signIn(context.request, HEAD);
  const first = await openPage(context);
  const second = await openPage(context);
  await openCard(first.page, seeded, name);
  await openCard(second.page, seeded, name);
  await waitForJoin(first.tap);
  await waitForJoin(second.tap);

  await first.page
    .getByRole('button', { name: messages.shell.userMenu })
    .click();
  await first.page
    .getByRole('menuitem', { name: messages.shell.logout, exact: true })
    .click();
  await expect(first.page).toHaveURL(/\/login/);
  const framesAtSignOut = first.tap.received.length;
  const socketsAtSignOut = first.tap.opened.length;

  const refused = second.page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/') && response.status() === 401,
  );
  await advance(RECRUITER, seeded.applicationId, 'IN_WORK');
  await expect
    .poll(() => changesFor(second.tap.received, seeded!.applicationId).length)
    .toBe(1);
  await refused;
  expect(first.tap.received.length).toBe(framesAtSignOut);
  expect(first.tap.opened.length).toBe(socketsAtSignOut);
});

async function expireSessionCookie(context: BrowserContext) {
  const pattern = /^sb-.+-auth-token(\.\d+)?$/;
  const chunks = (await context.cookies())
    .filter((cookie) => pattern.test(cookie.name))
    .sort((left, right) => left.name.localeCompare(right.name));
  const template = chunks[0]!;
  const key = template.name.replace(/\.\d+$/, '');
  const stored = chunks.map((cookie) => cookie.value).join('');
  const session = JSON.parse(
    Buffer.from(stored.replace(/^base64-/, ''), 'base64url').toString('utf8'),
  ) as { expires_at: number };
  session.expires_at = Math.floor(Date.now() / 1000) + 30;
  const next = `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
  const parts = next.match(/.{1,3180}/g)!;
  await context.clearCookies({ name: pattern });
  await context.addCookies(
    parts.map((value, index) => ({
      ...template,
      name: parts.length === 1 ? key : `${key}.${index}`,
      value,
    })),
  );
}
