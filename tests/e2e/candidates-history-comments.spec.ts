import { expect, test } from '@playwright/test';
import { POLYGRAPH_HISTORY_TYPES } from '../../lib/candidate-history';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { DEMO_COMMENTS } from '../../server/db/seed/comments';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectCvSettled,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import {
  addPolygraphAttempt,
  advance,
  candidateName,
  cleanup,
  openCard,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const ANNA = demoCandidateId('anna-kravets');
const SEEDED = DEMO_COMMENTS.filter(
  (item) => item.candidate === 'anna-kravets',
);
const history = messages.candidates.history;

test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

test('filters the history to comment rows without their text [SHOT-01..03, CAND-04, D232]', async ({
  page,
  isMobile,
}, testInfo) => {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await forEachTheme(page, async (theme) => {
    await page.emulateMedia({ colorScheme: theme });
    await openHydrated(page, `/candidates/${ANNA}`);
    if (isMobile)
      await page
        .getByRole('radio', {
          name: messages.candidates.card.tabs.history,
          exact: true,
        })
        .click();
    const filters = page.getByRole('radiogroup', {
      name: history.filtersLabel,
    });
    const option = filters.getByRole('radio', {
      name: history.filters.comments,
      exact: true,
    });
    await option.click();
    await expect(option).toBeChecked();
    const rows = page.locator('[data-event-type]');
    await expect(rows).toHaveCount(SEEDED.length);
    for (const row of await rows.all()) {
      await expect(row).toHaveAttribute('data-event-type', 'comment.added');
      await expect(row).toContainText(history.events.commentAdded);
      for (const item of SEEDED)
        await expect(row).not.toContainText(item.body.slice(-30));
    }
    await checkAccessibility(page, testInfo);
    await expectCvSettled(page);
    await captureScreen(
      page,
      testInfo,
      `389-head-recruiter-history-comments-${viewportOf(testInfo)}-${theme}.png`,
      'phase-3',
    );
  });
  if (!isMobile) return;
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const group = page.getByRole('radiogroup', { name: history.filtersLabel });
    const bounds = (await group.boundingBox())!;
    for (const radio of await group.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(bounds.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(
        await radio.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
    }
  }
});

const OWNER = 'recruiter1.gambling@demo';
const SCHEDULED_AT = '2026-11-12T10:00:00.000Z';
const ROWS = [...POLYGRAPH_HISTORY_TYPES, 'polygraph.result_recorded'] as const;
const PROTECTED_ROWS = 2;

async function addPolygraphHistory(applicationId: string, polygraphId: string) {
  await withOwner(async (sql) => {
    for (const [index, type] of ROWS.entries())
      await sql`
        insert into app.entity_event
          (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id,
            candidate_id, application_id, subject_type, subject_id, payload)
        select ${`2026-11-16T06:${String(index).padStart(2, '0')}:00.000Z`}::timestamptz,
          u.id, 'USER', ${type}, a.vertical_id, a.vacancy_id, a.candidate_id,
          a.id, 'polygraph', ${polygraphId},
          ${sql.json({ v: 1, polygraphId, attemptNo: 1, scheduledAt: SCHEDULED_AT })}
        from app.application a
        join app.app_user u on u.email = 'head.hr@demo'
        where a.id = ${applicationId}`;
  });
}

for (const [role, email, count] of [
  ['head-hr', 'head.hr@demo', ROWS.length],
  ['recruiter', OWNER, ROWS.length - PROTECTED_ROWS],
] as const)
  test.describe(`polygraph history for ${role} [HIST-02, D258]`, () => {
    test.use({ storageState: sessionFile(email) });
    let seeded: Seeded | null = null;

    test.afterEach(async () => {
      await cleanup(seeded);
      seeded = null;
    });

    test('lists the polygraph events without protected details', async ({
      page,
      isMobile,
    }, testInfo) => {
      test.setTimeout(180_000);
      const name = candidateName(testInfo, `історія поліграфа ${role}`);
      seeded = await seedApplication(OWNER, name);
      await advance(OWNER, seeded.applicationId, 'SUBMITTED_TO_TL');
      await placeLate(seeded.applicationId, 'POLYGRAPH');
      await addPolygraphHistory(
        seeded.applicationId,
        await addPolygraphAttempt(seeded.applicationId),
      );
      await freezeGalleryClock(page, { wallClock: true });
      const open = async () => {
        await openCard(page, seeded!, name);
        if (isMobile)
          await page
            .getByRole('radio', {
              name: messages.candidates.card.tabs.history,
              exact: true,
            })
            .click();
        await expect(
          page.locator('[data-event-type^="polygraph."]'),
        ).toHaveCount(count);
      };
      await open();
      await expect(
        page.locator('[data-event-type="polygraph.result_returned"]'),
      ).toHaveCount(role === 'head-hr' ? 1 : 0);
      await expect(
        page.locator('[data-event-type="polygraph.result_recorded"]'),
      ).toHaveCount(role === 'head-hr' ? 2 : 1);
      await expect(
        page.locator('[data-event-type="polygraph.scheduled"]'),
      ).toContainText(
        history.events.polygraphScheduled.replace(
          '{time}',
          '12.11.2026, 12:00',
        ),
      );
      await checkAccessibility(page, testInfo);
      await forEachTheme(page, async (theme) => {
        await open();
        await expectCvSettled(page);
        await captureScreen(
          page,
          testInfo,
          `411-${role}-history-polygraph-${viewportOf(testInfo)}-${theme}.png`,
          'phase-3',
        );
      });
    });
  });
