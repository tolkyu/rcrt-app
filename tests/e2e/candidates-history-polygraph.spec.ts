import { expect, test } from '@playwright/test';
import { POLYGRAPH_HISTORY_TYPES } from '../../lib/candidate-history';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectCvSettled,
  forEachTheme,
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

const history = messages.candidates.history;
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
