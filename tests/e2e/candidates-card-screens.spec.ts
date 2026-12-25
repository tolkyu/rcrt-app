import { expect, test, type Page } from '@playwright/test';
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
});

const comments = messages.candidates.comments;
const notes = messages.candidates.notes;
const MAKSYM = demoCandidateId('maksym-rudenko');
const ANNA = demoCandidateId('anna-kravets');
const POOL = demoCandidateId('pool-kateryna');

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

test.describe('recruiter1.gambling@demo blocks', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('captures the comment thread, composer errors and notes [SHOT-01..03, CAND-04, CAND-07]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const viewport = viewportOf(testInfo);
    const capture = async (name: string, theme: string) => {
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `${name}-${viewport}-${theme}.png`,
        'phase-3',
      );
    };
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

      block = await openBlocks(page, MAKSYM, isMobile, 'info');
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

      await page.route(
        /\/api\/v1\/(applications\/[^/]+\/comments|candidates\/[^/]+\/private-notes)/,
        (route) =>
          route.fulfill({
            status: 500,
            contentType: 'application/problem+json',
            body: JSON.stringify({ code: 'INTERNAL' }),
          }),
      );
      block = await openBlocks(page, MAKSYM, isMobile, 'comments');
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
      await expect(block.getByRole('listitem')).toHaveCount(2);
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `381-lead-comments-${viewportOf(testInfo)}-${theme}.png`,
        'phase-3',
      );
    });
  });
});
