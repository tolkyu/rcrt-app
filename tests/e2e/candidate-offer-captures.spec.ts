import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '../../lib/offer-template-default';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import { ensureTemplate, removeOfferData } from './support/offer';
import { mockProbation, probationViewFor } from './support/probation';
import {
  advance,
  candidateName,
  capture,
  cleanup,
  dialogOf,
  openCard,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.applications.offer;
const OWNER = 'recruiter1.gambling@demo';
const BOARD_API = '**/api/v1/applications/board?**';
const LIVE_UNTIL = '2030-01-05';
const SHOWN_UNTIL = '2026-11-21';

type State =
  | 'NONE'
  | 'DRAFT'
  | 'LETTER'
  | 'SENT'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'REPLACED';

interface Version {
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'SUPERSEDED';
  amount: string;
  letter: boolean;
  terms?: string;
  lapsed?: true;
}

const VERSIONS: Record<State, readonly Version[]> = {
  NONE: [],
  DRAFT: [
    {
      status: 'DRAFT',
      amount: '400000',
      letter: false,
      terms: 'Компенсація коворкінгу.\nНавчання за рахунок компанії.',
    },
  ],
  LETTER: [{ status: 'DRAFT', amount: '250000', letter: true }],
  SENT: [{ status: 'SENT', amount: '280000', letter: true }],
  ACCEPTED: [{ status: 'ACCEPTED', amount: '270000', letter: true }],
  DECLINED: [{ status: 'DECLINED', amount: '220000', letter: true }],
  EXPIRED: [
    { status: 'EXPIRED', amount: '260000', letter: true, lapsed: true },
  ],
  REPLACED: [
    { status: 'SUPERSEDED', amount: '230000', letter: true },
    { status: 'DRAFT', amount: '320000', letter: false },
  ],
};

let seeded: Seeded | null = null;
let template: string | null = null;
const files: string[] = [];

test.beforeEach(async () => {
  test.setTimeout(420_000);
  template = await ensureTemplate();
});
async function discard() {
  await cleanup(seeded);
  await removeOfferData(seeded?.applicationId, null);
  await withOwner(async (sql) => {
    for (const id of files.splice(0))
      await sql`delete from app.file_object where id = ${id}`;
  });
  seeded = null;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await discard();
  await removeOfferData(undefined, template);
  template = null;
});

async function setState(applicationId: string, state: State) {
  await withOwner(async (sql) => {
    await sql`delete from app.offer where application_id = ${applicationId}`;
    for (const [index, version] of VERSIONS[state].entries()) {
      const id = randomUUID();
      const sent = !['DRAFT'].includes(version.status);
      let fileId: string | null = null;
      if (version.letter) {
        fileId = randomUUID();
        files.push(fileId);
        await sql`
          insert into app.file_object (id, bucket, storage_key, vertical_id,
            owner_type, owner_id, status, original_filename, mime_type,
            size_bytes, completed_at)
          select ${fileId}, 'offer', v.vertical_id::text || '/' || ${fileId}::text,
            v.vertical_id, 'offer', ${id}, 'READY', 'offer-1.pdf',
            'application/pdf', 1000, '2026-11-16T07:00:00Z'
          from app.application a join app.vacancy v on v.id = a.vacancy_id
          where a.id = ${applicationId}`;
      }
      const lapsed = Boolean(version.lapsed);
      const letterDate = lapsed ? '2026-11-05' : '2026-11-16';
      await sql`
        insert into app.offer (id, application_id, version_no, status,
          created_by, created_at, updated_at, salary_amount_minor,
          salary_currency, gross_net, pay_period, start_date, probation_days,
          additional_terms, letter_file_id, template_id, template_version,
          signer_id, signer_name, prepared_by, prepared_at, letter_date,
          validity_days, valid_through, valid_until, sent_by, sent_at,
          answered_on, confirmed_start_date, accepted_at, declined_at,
          decline_reason_code, decline_comment, outcome_recorded_by,
          expired_at, superseded_at, superseded_by, superseded_cause)
        select ${id}, ${applicationId}, ${index + 1}, ${version.status},
          u.id, '2026-11-16T06:00:00Z', '2026-11-16T06:00:00Z',
          ${version.amount}, 'USD', 'NET', 'MONTH', '2027-03-01', 90,
          ${version.terms ?? null},
          ${fileId}::uuid,
          case when ${version.letter} then t.id end,
          case when ${version.letter} then t.version end,
          case when ${version.letter} then u.id end,
          case when ${version.letter} then u.full_name end,
          case when ${version.letter} then u.id end,
          case when ${version.letter} then '2026-11-16T07:00:00Z'::timestamptz end,
          case when ${version.letter} then ${letterDate}::date end,
          case when ${version.letter} then 5 end,
          case when ${version.letter}
            then ${lapsed ? '2026-11-10' : LIVE_UNTIL}::date end,
          case when ${version.letter}
            then ${lapsed ? '2026-11-10T22:00:00Z' : '2030-01-05T22:00:00Z'}::timestamptz end,
          case when ${sent} then u.id end,
          case when ${sent} then '2026-11-16T07:30:00Z'::timestamptz end,
          case when ${version.status} in ('ACCEPTED', 'DECLINED')
            then '2026-11-16'::date end,
          case when ${version.status} = 'ACCEPTED' then '2027-03-01'::date end,
          case when ${version.status} = 'ACCEPTED'
            then '2026-11-16T07:45:00Z'::timestamptz end,
          case when ${version.status} = 'DECLINED'
            then '2026-11-16T07:45:00Z'::timestamptz end,
          case when ${version.status} = 'DECLINED' then 'SALARY_MISMATCH' end,
          case when ${version.status} = 'DECLINED'
            then 'Очікував більшу зарплату.' end,
          case when ${version.status} in ('ACCEPTED', 'DECLINED') then u.id end,
          case when ${version.status} = 'EXPIRED'
            then '2026-11-10T22:05:00Z'::timestamptz end,
          case when ${version.status} = 'SUPERSEDED'
            then '2026-11-16T07:50:00Z'::timestamptz end,
          case when ${version.status} = 'SUPERSEDED' then u.id end,
          case when ${version.status} = 'SUPERSEDED' then 'NEW_VERSION' end
        from app.app_user u, app.offer_template t
        where u.email = 'head.hr@demo' and t.is_active`;
    }
  });
}

async function seed(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  seeded = await seedApplication(OWNER, name);
  await advance(OWNER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(seeded.applicationId, 'OFFER');
  return name;
}

async function freeze(page: Page) {
  await installFixedClock(page, [[LIVE_UNTIL, SHOWN_UNTIL]], {
    wallClock: true,
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

const panel = (page: Page) => page.locator('[data-offer-panel]');
const status = (page: Page) => panel(page).getByRole('status');
const action = (page: Page, name: string) =>
  page
    .getByRole('button', { name, exact: true })
    .filter({ visible: true })
    .first();

async function card(
  page: Page,
  info: TestInfo,
  series: string,
  role: string,
  state: string,
  offer: State,
  expected: string,
  prepare?: () => Promise<void>,
) {
  await setState(seeded!.applicationId, offer);
  await capture(
    page,
    info,
    role,
    state,
    seeded!,
    async () => {
      await expect(status(page)).toHaveText(expected);
      await prepare?.();
      await checkAccessibility(page, info);
    },
    undefined,
    series,
  );
}

test.describe('Head HR offer captures [OFFER-01..04, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('captures first-day confirmation [PROB-01, SHOT-01..03]', async ({
    page,
  }, info) => {
    await seed(info, 'підтвердження першого дня');
    await freeze(page);
    const title = messages.applications.probation.actions.confirmFirstDay;
    await card(
      page,
      info,
      '449',
      'head-hr',
      'first-day-confirmation-dialog',
      'ACCEPTED',
      t.states.ACCEPTED,
      async () => {
        await page
          .locator('[data-probation-panel]')
          .getByRole('button', { name: title, exact: true })
          .click();
        await expect(page.getByRole('dialog', { name: title })).toBeVisible();
      },
    );
  });

  test('captures the no-show dialog [PROB-01, SHOT-01..03]', async ({
    page,
  }, info) => {
    await seed(info, 'не вийшов на роботу');
    await freeze(page);
    await mockProbation(
      page,
      seeded!.applicationId,
      probationViewFor('head-hr', { status: 'AWAITING_FIRST_DAY' }),
    );
    const title = messages.applications.probation.actions.noShow;
    await card(
      page,
      info,
      '450',
      'head-hr',
      'first-day-no-show-dialog',
      'ACCEPTED',
      t.states.ACCEPTED,
      async () => {
        await page
          .locator('[data-probation-panel]')
          .getByRole('button', { name: title, exact: true })
          .click();
        await expect(page.getByRole('dialog', { name: title })).toBeVisible();
      },
    );
  });

  test('captures every card state', async ({ page }, info) => {
    await seed(info, 'офер стани');
    await freeze(page);
    await card(
      page,
      info,
      '429',
      'head-hr',
      'offer-none',
      'NONE',
      t.states.NONE,
    );
    await card(
      page,
      info,
      '431',
      'head-hr',
      'offer-draft-range',
      'DRAFT',
      t.states.DRAFT,
      () => expect(panel(page)).toContainText(t.warnings.SALARY_OUTSIDE_RANGE),
    );
    await card(
      page,
      info,
      '433',
      'head-hr',
      'offer-letter-ready',
      'LETTER',
      t.states.DRAFT,
      () =>
        expect(panel(page)).toContainText(
          messages.applications.pipeline.message.title,
        ),
    );
    await card(
      page,
      info,
      '435',
      'head-hr',
      'offer-sent',
      'SENT',
      t.states.SENT,
    );
    await card(
      page,
      info,
      '438',
      'head-hr',
      'offer-accepted',
      'ACCEPTED',
      t.states.ACCEPTED,
    );
    await card(
      page,
      info,
      '439',
      'head-hr',
      'offer-declined',
      'DECLINED',
      t.states.DECLINED,
    );
    await card(
      page,
      info,
      '440',
      'head-hr',
      'offer-expired',
      'EXPIRED',
      t.states.EXPIRED,
    );
    await card(
      page,
      info,
      '441',
      'head-hr',
      'offer-version-2',
      'REPLACED',
      t.states.DRAFT,
      async () => {
        await panel(page).locator('summary').click();
        await expect(panel(page).locator('details')).toHaveAttribute(
          'open',
          '',
        );
      },
    );
  });

  test('captures every dialog and the cancellation message', async ({
    page,
  }, info) => {
    await seed(info, 'офер вікна');
    await freeze(page);
    await card(
      page,
      info,
      '430',
      'head-hr',
      'offer-draft-dialog',
      'NONE',
      t.states.NONE,
      async () => {
        await action(page, t.actions.CREATE).click();
        const dialog = dialogOf(page);
        await dialog
          .getByRole('textbox', { name: t.fields.amount })
          .fill('9 000');
        await dialog.getByLabel(t.fields.startDate).fill('2027-03-01');
        await expect(dialog).toContainText(t.warnings.SALARY_OUTSIDE_RANGE);
        await dialog.getByRole('textbox', { name: t.fields.amount }).focus();
      },
    );
    await card(
      page,
      info,
      '432',
      'head-hr',
      'offer-letter-dialog',
      'DRAFT',
      t.states.DRAFT,
      async () => {
        await action(page, t.actions.FORM_LETTER).click();
        await expect(
          dialogOf(page).getByLabel(t.fields.letterDate),
        ).toHaveValue('2026-11-16');
      },
    );
    await card(
      page,
      info,
      '434',
      'head-hr',
      'offer-mark-sent-dialog',
      'LETTER',
      t.states.DRAFT,
      async () => {
        await action(page, t.actions.MARK_SENT).click();
        await expect(dialogOf(page)).toContainText('21.11.2026');
      },
    );
    await card(
      page,
      info,
      '436',
      'head-hr',
      'offer-accept-dialog',
      'SENT',
      t.states.SENT,
      async () => {
        await action(page, t.actions.ACCEPT).click();
        await expect(
          dialogOf(page).getByLabel(t.fields.confirmedStartDate),
        ).toHaveValue('2027-03-01');
      },
    );
    await card(
      page,
      info,
      '437',
      'head-hr',
      'offer-decline-dialog',
      'SENT',
      t.states.SENT,
      async () => {
        await action(page, t.actions.DECLINE).click();
        await dialogOf(page)
          .getByRole('radio', { name: t.declineReasons.OTHER })
          .click();
        await expect(dialogOf(page).getByRole('textbox')).toBeVisible();
      },
    );
    await card(
      page,
      info,
      '442',
      'head-hr',
      'offer-new-version-dialog',
      'SENT',
      t.states.SENT,
      async () => {
        await action(page, t.actions.REPLACE_SENT).click();
        await expect(dialogOf(page)).toContainText(t.notes.replaceSent);
      },
    );
    await forEachTheme(page, async (theme) => {
      await discard();
      const name = await seed(info, 'офер зі скасуванням');
      await setState(seeded!.applicationId, 'SENT');
      await openCard(page, seeded!, name);
      await action(page, t.actions.REPLACE_SENT).click();
      const dialog = dialogOf(page);
      await dialog
        .getByRole('textbox', { name: t.fields.amount })
        .fill('3 200');
      await dialog
        .getByRole('button', { name: messages.candidates.edit.submit })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(status(page)).toHaveText(t.states.DRAFT);
      await expect(panel(page)).toContainText(
        'Пропозицію про роботу від 16.11.2026 скасовано.',
      );
      await checkAccessibility(page, info);
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `443-head-hr-candidate-offer-cancellation-message-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
    });
  });
});

test.describe('Recruiter offer captures [VIS-01, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(OWNER) });

  test('captures the restricted view', async ({ page }, info) => {
    await seed(info, 'офер очима рекрутера');
    await freeze(page);
    await card(
      page,
      info,
      '444',
      'recruiter',
      'offer-preparing',
      'DRAFT',
      t.states.PREPARING,
      async () => {
        await expect(panel(page).getByRole('button')).toHaveCount(0);
        await expect(panel(page)).not.toContainText(t.fields.amount);
      },
    );
    await card(
      page,
      info,
      '445',
      'recruiter',
      'offer-sent',
      'SENT',
      t.states.SENT,
      async () => {
        await expect(panel(page)).toContainText(t.fields.amount);
        await expect(panel(page).getByRole('button')).toHaveCount(0);
      },
    );
  });
});

const uuid = (value: number) =>
  `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const boardCard = (index: number, fullName: string, state: string) => ({
  id: uuid(index),
  version: 1,
  stage: 'OFFER',
  candidate: { id: uuid(index + 500), fullName, initials: 'КК' },
  vacancy: { id: uuid(900), number: '42', title: 'Медіабаєр — Facebook' },
  owner: { id: uuid(901), fullName: 'Катерина Ярошенко' },
  stageEnteredAt: '2026-11-13T09:00:00.000Z',
  tlDecision: null,
  isOwner: false,
  teamLeadName: 'Василь Прохоренко',
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: { state },
  blocked: [],
  actions: [],
});

const HEAD_HR_CHIPS = [
  ['Ярина Олійник', 'NONE'],
  ['Богдан Савченко', 'DRAFT'],
  ['Назар Романюк', 'SENT'],
  ['Катерина Литвин', 'ACCEPTED'],
  ['Роман Поліщук', 'DECLINED'],
  ['Ангеліна Бойко', 'EXPIRED'],
] as const;
const RECRUITER_CHIPS = [
  ['Богдан Савченко', 'PREPARING'],
  ['Назар Романюк', 'SENT'],
  ['Катерина Литвин', 'ACCEPTED'],
  ['Роман Поліщук', 'DECLINED'],
  ['Ангеліна Бойко', 'EXPIRED'],
] as const;

async function boardChips(
  browser: Browser,
  info: TestInfo,
  user: E2EUser,
  role: string,
  series: string,
  chips: typeof HEAD_HR_CHIPS | typeof RECRUITER_CHIPS,
) {
  const context = await browser.newContext({
    storageState: sessionFile(user),
    viewport: info.project.use.viewport!,
  });
  const page = await context.newPage();
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const columns = [
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
    'PROBATION',
  ].map((stage) => {
    const items =
      stage === 'OFFER'
        ? chips.map(([name, state], index) =>
            boardCard(30 + index, name, state),
          )
        : [];
    return {
      stage,
      count: items.length,
      countCapped: false,
      items,
      nextCursor: null,
    };
  });
  await page.route(BOARD_API, (route) => route.fulfill({ json: { columns } }));
  const column = page.locator('[data-board-column="OFFER"]');
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, '/candidates/board?stage=OFFER');
    for (const [name, state] of chips) {
      await expect(column).toContainText(name);
      await expect(column).toContainText(t.board[state]);
    }
    await expectNoWallClock(page);
    await column.scrollIntoViewIfNeeded();
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `${series}-${role}-board-offer-chips-${viewportOf(info)}-${theme}.png`,
      'phase-3',
    );
  });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close();
}

test('captures the board chips of an offer [HIST-02, D264, SHOT-01..03]', async ({
  browser,
}, info) => {
  await boardChips(
    browser,
    info,
    'head.hr@demo',
    'head-hr',
    '446',
    HEAD_HR_CHIPS,
  );
  await boardChips(browser, info, OWNER, 'recruiter', '447', RECRUITER_CHIPS);
});

test.describe('Admin offer template capture [OFFER-02, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the template screen', async ({ page }, info) => {
    const s = messages.settings.offerTemplate;
    await installFixedClock(page, [], { wallClock: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/v1/settings/offer-template', (route) =>
      route.fulfill({
        json: {
          version: 1,
          body: DEFAULT_OFFER_BODY,
          companyName: '',
          signerTitle: DEFAULT_OFFER_SIGNER_TITLE,
        },
      }),
    );
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, '/settings/offer-template');
      await expect(
        page.getByRole('button', { name: s.insertField }),
      ).toBeEnabled();
      await expect(page.locator('#offer-template-body')).toContainText(
        'Пропозиція про роботу',
      );
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        `428-admin-settings-offer-template-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
    });
  });
});
