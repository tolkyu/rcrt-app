import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
  expectCvSettled,
} from './screens';

const IHOR = demoCandidateId('ihor-bondarenko');
const card = messages.candidates.card;

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const SEEDED_PROBATION_DAY = 35;

async function freezeClock(page: Page) {
  const response = await page.request.get(`/api/v1/candidates/${IHOR}`);
  expect(response.status()).toBe(200);
  const probation = (
    (await response.json()) as CandidateCard
  ).applications.find((application) => application.probation)?.probation;
  const masks: [string, string][] = [];
  if (probation && probation.day !== SEEDED_PROBATION_DAY) {
    const json = (day: number, left: number) =>
      `"day":${day},"length":${probation.length},"daysLeft":${left}`;
    const real = json(probation.day, probation.daysLeft);
    const fixed = json(
      SEEDED_PROBATION_DAY,
      probation.length - SEEDED_PROBATION_DAY,
    );
    masks.push(
      [real, fixed],
      [real.replaceAll('"', '\\"'), fixed.replaceAll('"', '\\"')],
      [
        `День ${probation.day} з ${probation.length}`,
        `День ${SEEDED_PROBATION_DAY} з ${probation.length}`,
      ],
    );
  }
  await installFixedClock(page, masks);
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/candidates/'),
    async (route) => {
      const reply = await route.fetch();
      const body = masks.reduce(
        (text, [real, fixed]) => text.replaceAll(real, fixed),
        await reply.text(),
      );
      await route.fulfill({ response: reply, body });
    },
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

test.describe('admin@demo', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the candidate card and, on a phone, its history tab [SHOT-01..03, STORY-CAND-04-2]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/candidates/${IHOR}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Ігор Бондаренко' }),
      ).toBeVisible();
      if (!isMobile)
        await expect(
          page.getByRole('heading', {
            level: 2,
            name: messages.candidates.history.title,
          }),
        ).toBeVisible();
      await checkAccessibility(page, testInfo);
      await expectCvSettled(page);
      await captureScreen(
        page,
        testInfo,
        `64-admin-candidate-card-${viewport}-${theme}.png`,
        'phase-2',
      );
      if (!isMobile) return;
      await page
        .getByRole('radio', { name: card.tabs.history, exact: true })
        .click();
      await expect(
        page.getByRole('heading', {
          level: 2,
          name: messages.candidates.history.title,
        }),
      ).toBeVisible();
      await expectCvSettled(page);
      await captureScreen(
        page,
        testInfo,
        `65-admin-candidate-history-${viewport}-${theme}.png`,
        'phase-2',
      );
    });
  });

  test('captures the open author bubble of the stage bar [HIST-02, D281, SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/candidates/${IHOR}`);
      const date = page
        .getByRole('group', { name: card.stepper })
        .locator(`[data-view="${isMobile ? 'compact' : 'full'}"]`)
        .locator('[data-stage="PROBATION"] button');
      const bubble = page.locator('[data-stage-author]');
      await expectCvSettled(page);
      if (isMobile) await date.tap();
      else await date.focus();
      await expect(bubble).toBeInViewport({ ratio: 1 });
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `448-admin-candidate-stage-author-${viewport}-${theme}.png`,
        'phase-3',
        { keepFocus: true },
      );
      await expect(bubble).toBeVisible();
    });
  });
});

const comments = messages.candidates.comments;
const notes = messages.candidates.notes;
const MAKSYM = demoCandidateId('maksym-rudenko');
const ANNA = demoCandidateId('anna-kravets');
const POOL = demoCandidateId('pool-kateryna');
const ROMAN = demoCandidateId('routed-chain');

const author = (fullName: string, role: string, active = true) => ({
  userId: '00000000-0000-4000-8000-000000000901',
  fullName,
  role,
  active,
});
const row = (
  n: number,
  body: string | null,
  over: Record<string, unknown> = {},
) => ({
  id: `00000000-0000-4000-8000-00000000070${n}`,
  author: author('Марія Шевченко', 'RECRUITER'),
  createdAt: `2026-11-12T1${n}:05:00.000Z`,
  body,
  deleted: body === null,
  edited: false,
  mentions: [],
  canEdit: false,
  canDelete: false,
  ...over,
});
const RICH_THREAD = {
  items: [
    row(3, null),
    row(2, '@Олена Мельник, дивись: кейси підтверджують досвід.', {
      edited: true,
      mentions: [
        {
          userId: '00000000-0000-4000-8000-000000000902',
          fullName: 'Олена Мельник',
        },
      ],
    }),
    row(1, 'Провів співбесіду.\nПитання щодо гео лишилися.', {
      author: author('Василь Мороз', 'TEAM_LEAD', false),
    }),
  ],
  nextCursor: 'older',
  closedNotice: true,
};

const OWN_THREAD = {
  items: [
    row(1, 'Кандидат чекає на офер. Відповідь обіцяв дати за два дні.', {
      canEdit: true,
      canDelete: true,
      version: 1,
    }),
  ],
  nextCursor: null,
  closedNotice: false,
};

const problem = (status: number, code: string, errors?: unknown) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ code, errors }),
});

async function openBlocks(
  page: Page,
  candidate: string,
  mobile: boolean,
  tab: 'comments' | 'info',
) {
  await openHydrated(page, `/candidates/${candidate}`);
  if (mobile && tab === 'comments')
    await page
      .getByRole('radio', { name: card.tabs.comments, exact: true })
      .click();
  return page.getByRole('region', {
    name: tab === 'comments' ? comments.title : notes.title,
    exact: true,
  });
}

const blockCapture =
  (page: Page, testInfo: TestInfo) => async (name: string, theme: string) => {
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `${name}-${viewportOf(testInfo)}-${theme}.png`,
      'phase-3',
    );
  };

async function prepareBlocks(page: Page) {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

test.describe('recruiter1.gambling@demo blocks', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('captures the comment thread and composer errors [SHOT-01..03, CAND-04]', async ({
    page,
    isMobile,
  }, testInfo) => {
    const capture = blockCapture(page, testInfo);
    await prepareBlocks(page);
    await forEachTheme(page, async (theme) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.route('**/api/v1/applications/*/comments*', (route) =>
        route.fulfill({ json: RICH_THREAD }),
      );
      let block = await openBlocks(page, MAKSYM, isMobile, 'comments');
      await expect(block.getByText(comments.deleted)).toBeVisible();
      await expectCvSettled(page);
      await capture('380-recruiter-comments-thread', theme);

      await block
        .getByRole('textbox', { name: comments.field })
        .fill('а'.repeat(2001));
      await expect(block.getByRole('alert')).toBeVisible();
      await capture('382-recruiter-comments-too-long', theme);
      await page.unroute('**/api/v1/applications/*/comments*');

      block = await openBlocks(page, POOL, isMobile, 'comments');
      await expect(block.getByText(comments.pool)).toBeVisible();
      await expectCvSettled(page);
      await capture('386-recruiter-pool-candidate', theme);
    });
  });

  test('captures the private notes [SHOT-01..03, CAND-07]', async ({
    page,
    isMobile,
  }, testInfo) => {
    const capture = blockCapture(page, testInfo);
    await prepareBlocks(page);
    await forEachTheme(page, async (theme) => {
      await page.emulateMedia({ colorScheme: theme });
      const block = await openBlocks(page, MAKSYM, isMobile, 'info');
      await expect(block.getByRole('listitem')).toHaveCount(1);
      await block.getByRole('button', { name: notes.menu }).click();
      await page.getByRole('menuitem', { name: notes.delete }).click();
      const dialog = page.getByRole('alertdialog', { name: notes.deleteTitle });
      await expect(dialog).toBeVisible();
      await capture('384-recruiter-private-note-delete', theme);
      await dialog.getByRole('button', { name: notes.cancel }).click();
      await expect(dialog).toBeHidden();
      await block.getByRole('button', { name: notes.add }).click();
      await block
        .getByRole('textbox', { name: notes.field })
        .fill('Перевірити рекомендації до п’ятниці.');
      await expectCvSettled(page);
      await capture('387-recruiter-private-notes-add', theme);
    });
  });

  test('captures the load errors of both blocks [SHOT-01..03, CAND-04, CAND-07]', async ({
    page,
    isMobile,
  }, testInfo) => {
    const capture = blockCapture(page, testInfo);
    await prepareBlocks(page);
    await forEachTheme(page, async (theme) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.route(
        /\/api\/v1\/(applications\/[^/]+\/comments|candidates\/[^/]+\/private-notes)/,
        (route) =>
          route.fulfill({
            status: 500,
            contentType: 'application/problem+json',
            body: JSON.stringify({ code: 'INTERNAL' }),
          }),
      );
      const block = await openBlocks(page, MAKSYM, isMobile, 'comments');
      await expect(block.getByText(comments.loadError)).toBeVisible({
        timeout: 20_000,
      });
      await expectCvSettled(page);
      await capture('388-recruiter-blocks-load-error', theme);
      if (isMobile) {
        await page
          .getByRole('radio', { name: card.tabs.info, exact: true })
          .click();
        await expect(page.getByText(notes.loadError)).toBeVisible({
          timeout: 20_000,
        });
        await capture('388-recruiter-notes-load-error', theme);
      }
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installFixedClock(page);
    });
  });
});

test.describe('recruiter1.gambling@demo comment actions', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('captures the refused mention, the edit conflict and the delete confirm [SHOT-01..03, CAND-04]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const capture = async (name: string) => {
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `${name}-${viewportOf(testInfo)}-${theme}.png`,
        'phase-3',
      );
    };
    let theme = '';
    await forEachTheme(page, async (current) => {
      theme = current;
      await page.emulateMedia({ colorScheme: current });
      await page.route('**/api/v1/applications/*/comments*', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ json: OWN_THREAD })
          : route.fulfill(
              problem(400, 'VALIDATION_FAILED', [
                { path: 'body.mentionIds', code: 'not_reader' },
              ]),
            ),
      );
      await page.route('**/api/v1/comments/*', (route) =>
        route.fulfill(problem(409, 'STALE_STATE')),
      );
      const block = await openBlocks(page, MAKSYM, isMobile, 'comments');
      const field = block.getByRole('textbox', { name: comments.field });
      await field.pressSequentially('@Олена');
      await page.getByRole('option', { name: /Олена Мельник/ }).click();
      await field.pressSequentially('глянь, будь ласка.');
      await block
        .getByRole('button', { name: comments.send, exact: true })
        .click();
      await expect(block.getByText(comments.mentionRefused)).toBeVisible();
      await expectCvSettled(page);
      await capture('382-recruiter-comments-mention-refused');

      await block.getByRole('button', { name: comments.menu }).click();
      await page.getByRole('menuitem', { name: comments.delete }).click();
      const dialog = page.getByRole('alertdialog', {
        name: comments.deleteTitle,
      });
      await expect(dialog).toBeVisible();
      await capture('384-recruiter-comment-delete');
      await dialog.getByRole('button', { name: comments.cancel }).click();
      await expect(dialog).toBeHidden();

      await block.getByRole('button', { name: comments.menu }).click();
      await page.getByRole('menuitem', { name: comments.edit }).click();
      const item = block.getByRole('listitem').first();
      await item
        .getByRole('textbox', { name: comments.field })
        .fill('Кандидат прийняв офер.');
      await item.getByRole('button', { name: comments.save }).click();
      await expect(item.getByText(comments.conflict)).toBeVisible();
      await capture('383-recruiter-comment-edit-conflict');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installFixedClock(page);
    });
  });
});

test.describe('vasyl.tl@demo blocks', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('captures the Team Lead thread [SHOT-01..03, CAND-04, D227]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forEachTheme(page, async (theme) => {
      await page.emulateMedia({ colorScheme: theme });
      const block = await openBlocks(page, ANNA, isMobile, 'comments');
      await expect(
        block.getByRole('listitem').filter({ has: page.locator('time') }),
      ).toHaveCount(2);
      await block
        .getByRole('textbox', { name: comments.field })
        .pressSequentially('@');
      await expect(page.getByRole('option').first()).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `381-lead-comments-${viewportOf(testInfo)}-${theme}.png`,
        'phase-3',
      );
    });
  });

  test('captures the closed application with an own later comment [SHOT-01..03, CAND-04, D235]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forEachTheme(page, async (theme) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.route('**/api/v1/applications/*/comments*', async (route) => {
        const reply = await route.fetch();
        const stored = (await reply.json()) as { items: unknown[] };
        await route.fulfill({
          json: {
            ...stored,
            items: [
              row(9, 'Повернуся до цього кандидата, якщо відкриємо позицію.', {
                author: author('Василь Мороз', 'TEAM_LEAD'),
                canEdit: true,
                canDelete: true,
                version: 1,
              }),
              ...stored.items,
            ],
          },
        });
      });
      const block = await openBlocks(page, ROMAN, isMobile, 'comments');
      await expect(
        block.getByRole('button', { name: comments.menu }),
      ).toBeVisible();
      await expect(
        block.getByRole('textbox', { name: comments.field }),
      ).toBeVisible();
      await expectCvSettled(page);
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `385-lead-comments-closed-${viewportOf(testInfo)}-${theme}.png`,
        'phase-3',
        { deviceViewport: !isMobile },
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installFixedClock(page);
    });
  });
});
