import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { addTeamFixture, type TeamFixture } from '../support/vacancy-team-db';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  viewportOf,
} from './screens';
import {
  advance,
  as,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  declineAsTeamLead,
  dialogOf,
  MEET,
  openCard,
  pickMenuItem,
  seedApplication,
  status,
  VACANCY,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';
import { write } from './support/vacancy-edit';

const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const SOURCER = 'recruiter2.gambling@demo';
const VASYL = 'vasyl.tl@demo';
const NOTES =
  'Три роки у Facebook Ads, працював із білим і сірим трафіком. Англійська — B2. Готовий вийти за два тижні.';
const SUMMARY = 'Сильний профіль, готовий до співбесіди';

const seeded: Seeded[] = [];
const vacancies: TeamFixture[] = [];

test.beforeEach(() => {
  test.setTimeout(300_000);
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.splice(0)) await cleanup(item);
  for (const vacancy of vacancies.splice(0))
    await withOwner(
      (sql) => sql`
        update app.vacancy
        set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
        where id = ${vacancy.id}`,
    );
});

async function seed(
  info: TestInfo,
  label: string,
  owner: E2EUser = RECRUITER,
  vacancyId?: string,
) {
  const name = candidateName(info, label);
  const item = await seedApplication(owner, name, vacancyId);
  seeded.push(item);
  return { ...item, name };
}

async function seedOn(
  info: TestInfo,
  label: string,
  teamLead: 'vasyl.tl@demo' | null,
) {
  const vacancy = await addTeamFixture({
    title: `Медіабаєр — ${label}`,
    status: 'OPEN',
    teamLead,
    recruiters: [RECRUITER],
  });
  vacancies.push(vacancy);
  const item = await seed(info, label, RECRUITER, vacancy.id);
  return { ...item, vacancy };
}

const setVacancyStatus = (id: string, to: 'ON_HOLD' | 'FILLED') =>
  withOwner(
    (sql) => sql`
      update app.vacancy
      set status = ${to}, closed_at = ${to === 'FILLED' ? sql`now()` : null}
      where id = ${id}`,
  );

async function card(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  item: Seeded,
  prepare: () => Promise<void> = async () => undefined,
  deviceViewport = false,
) {
  await capture(page, info, role, state, item, prepare, { deviceViewport });
}

async function expandScreening(page: Page) {
  const details = page.locator('[data-card-screening]');
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open', '');
}

async function refusal(
  page: Page,
  answer: { status: number; code: string } | 'offline',
) {
  await page.route('**/start-screening', (route) =>
    answer === 'offline'
      ? route.abort('internetdisconnected')
      : route.fulfill({
          status: answer.status,
          contentType: 'application/json',
          body: JSON.stringify({ code: answer.code }),
        }),
  );
}

test.describe('recruiter card states [PIPE-02, PIPE-07, PIPE-10]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('start dialog: field errors and every refusal', async ({
    page,
  }, info) => {
    const item = await seed(info, 'помилки старту');
    await freezeGalleryClock(page, { wallClock: true });
    const open = async () => {
      await button(page, copy.actions.start).click();
      await expect(dialogOf(page)).toBeVisible();
    };
    await card(
      page,
      info,
      'recruiter',
      'start-dialog-errors',
      item,
      async () => {
        await open();
        const dialog = dialogOf(page);
        await dialog.getByLabel(new RegExp(copy.start.scheduledAt)).fill('');
        await dialog
          .getByLabel(new RegExp(copy.start.meetUrl))
          .fill('https://example.com/zustrich');
        await dialog
          .getByRole('button', { name: copy.start.confirm })
          .click({ force: true });
        await expect(dialog.getByText(copy.start.needTime)).toBeVisible();
      },
    );
    for (const [state, answer, text] of [
      ['stale', { status: 409, code: 'STALE_STATE' }, copy.error.stale],
      [
        'rate-limited',
        { status: 429, code: 'RATE_LIMITED' },
        copy.error.rateLimited,
      ],
      ['mfa', { status: 401, code: 'MFA_REQUIRED' }, copy.error.mfaRequired],
      ['offline', 'offline', copy.error.network],
    ] as const) {
      await refusal(page, answer);
      await card(
        page,
        info,
        'recruiter',
        `start-dialog-${state}`,
        item,
        async () => {
          await open();
          await dialogOf(page)
            .getByRole('button', { name: copy.start.confirm })
            .click();
          await expect(dialogOf(page).getByText(text)).toBeVisible();
        },
      );
      await page.unroute('**/start-screening');
    }
  });

  test('submit dialog: blocked empty form and a wrong Meet link', async ({
    page,
  }, info) => {
    const item = await seed(info, 'помилки передачі');
    const api = await as(RECRUITER);
    const started = await api.post(
      `/api/v1/applications/${item.applicationId}/start-screening`,
      {
        headers: write(),
        data: { expectedVersion: 1, scheduledAt: '2026-11-16T09:00:00.000Z' },
      },
    );
    expect(started.status(), await started.text()).toBe(200);
    await api.dispose();
    await freezeGalleryClock(page, { wallClock: true });
    const open = async () => {
      await button(page, copy.actions.submit).click();
      await expect(dialogOf(page)).toBeVisible();
    };
    await card(page, info, 'recruiter', 'submit-dialog-empty', item, open);
    await card(
      page,
      info,
      'recruiter',
      'submit-dialog-meet-error',
      item,
      async () => {
        await open();
        const dialog = dialogOf(page);
        await dialog
          .getByLabel(new RegExp(copy.submit.meetUrl))
          .fill('https://example.com/zustrich');
        await dialog.getByLabel(new RegExp(copy.submit.notes)).fill(NOTES);
        await expect(dialog.getByText(copy.meet.invalid).first()).toBeVisible();
      },
    );
  });

  test('shows the stored Meet link state and a window that failed to load', async ({
    page,
  }, info) => {
    const item = await seed(info, 'з посиланням');
    await advance(RECRUITER, item.applicationId, 'IN_WORK');
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'recruiter', 'pipeline-in-work-meet', item);

    const fresh = await seed(info, 'вікно не відкрилось');
    const chunks = '**/_next/static/chunks/**';
    await forEachTheme(page, async (theme) => {
      await page.unroute(chunks);
      await openCard(page, fresh, fresh.name);
      await page.route(chunks, async (route) => {
        const response = await route.fetch();
        if ((await response.text()).includes('pastHint'))
          await route.abort('failed');
        else await route.fulfill({ response });
      });
      await button(page, copy.actions.start).click();
      await expect(page.getByText(copy.error.loadFailed)).toBeVisible();
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `311-recruiter-candidate-window-failed-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true },
      );
    });
  });

  test('shows the ready screening message [D211]', async ({ page }, info) => {
    const item = await seed(info, 'повідомлення');
    const handle = `candidate_${viewportOf(info)}`;
    await withOwner(
      (sql) => sql`
        update app.candidate
        set telegram = ${`@${handle}`}, telegram_normalized = ${handle}
        where id = ${item.candidateId}`,
    );
    const api = await as(RECRUITER);
    const started = await api.post(
      `/api/v1/applications/${item.applicationId}/start-screening`,
      {
        headers: write(),
        data: {
          expectedVersion: 1,
          scheduledAt: '2030-01-15T13:00:00.000Z',
          meetUrl: MEET,
        },
      },
    );
    expect(started.status(), await started.text()).toBe(200);
    await api.dispose();
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'recruiter', 'screening-message', item, async () => {
      await button(page, copy.message.title).click();
      await expect(
        page.getByRole('button', { name: copy.message.copy }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: copy.message.openTelegram }),
      ).toBeVisible();
    });
  });

  test('records a decline for the Team Lead and rejects at the Team Lead stage', async ({
    page,
  }, info) => {
    const item = await seed(info, 'за тімліда');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await card(
      page,
      info,
      'recruiter',
      'on-behalf-decline-dialog',
      item,
      async () => {
        await pickMenuItem(page, copy.menu.onBehalfDecline);
        await expect(
          dialogOf(page).getByTestId('on-behalf-banner'),
        ).toBeVisible();
        await expect(dialogOf(page).getByRole('combobox')).toContainText(
          'Профіль не підійшов тімліду',
        );
      },
    );
    await card(
      page,
      info,
      'recruiter',
      'reject-at-tl-dialog',
      item,
      async () => {
        await button(page, messages.candidates.close.reject).click();
        await expect(dialogOf(page)).toContainText(
          messages.candidates.close.consequenceDecision,
        );
      },
    );
  });

  test('explains a blocked forward action', async ({ page }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    for (const [state, to, reason] of [
      ['blocked-on-hold', 'ON_HOLD', copy.error.onHold],
      ['blocked-closed', 'FILLED', copy.error.notOpen],
    ] as const) {
      const item = await seedOn(info, state, VASYL);
      await setVacancyStatus(item.vacancy.id, to);
      await card(page, info, 'recruiter', state, item, async () => {
        await expect(page.getByText(reason).first()).toBeAttached();
        if (viewportOf(info) === 'desktop')
          await button(page, copy.actions.start).hover();
      });
    }
  });
});

test.describe('head recruiter card states [PIPE-05, PIPE-07, HIST-01]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('explains a vacancy without a Team Lead and links to it', async ({
    page,
  }, info) => {
    const item = await seedOn(info, 'без тімліда', null);
    await advance(RECRUITER, item.applicationId, 'IN_WORK');
    await freezeGalleryClock(page, { wallClock: true });
    await card(
      page,
      info,
      'head-recruiter',
      'blocked-no-team-lead',
      item,
      async () => {
        await expect(
          page.getByRole('link', { name: copy.blocked.toVacancy }),
        ).toBeVisible();
      },
    );
  });

  test('shows a rejection inside and after the seven days', async ({
    page,
  }, info) => {
    const item = await seed(info, 'сім днів картка');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await declineAsTeamLead(item.applicationId);
    await page.waitForTimeout(8_000);
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'head-recruiter', 'rejected', item, async () => {
      await expect(button(page, copy.undo.action)).toBeVisible();
    });
    await withOwner(
      (sql) => sql`
        update app.application
        set closed_at = '2026-11-02T09:00:00Z',
            tl_rejected_at = '2026-11-02T09:00:00Z',
            handover_due_at = '2026-11-02T09:00:00Z'
        where id = ${item.applicationId}`,
    );
    await card(
      page,
      info,
      'head-recruiter',
      'rejected-expired',
      item,
      async () => {
        const undo = button(page, copy.undo.action);
        await expect(undo).toHaveAttribute('aria-disabled', 'true');
        await expect(undo).toHaveAccessibleDescription(
          'Скасувати відмову можна протягом 7 днів. Цей строк минув 09.11.2026.',
        );
      },
    );
  });

  test('keeps the whole walk in the history, with the changed Team Lead', async ({
    page,
  }, info) => {
    const item = await seedOn(info, 'історія', VASYL);
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    const api = await as(HEAD);
    const version = async (path: string) => {
      const response = await api.get(`/api/v1${path}`);
      return ((await response.json()) as { version: number }).version;
    };
    const post = async (action: string, data: object) => {
      const response = await api.post(
        `/api/v1/applications/${item.applicationId}/${action}`,
        {
          headers: write(),
          data: {
            expectedVersion: await version(
              `/applications/${item.applicationId}`,
            ),
            ...data,
          },
        },
      );
      expect(response.status(), await response.text()).toBe(200);
    };
    await post('tl-accept', {});
    await post('move-back', { comment: 'Уточнити досвід' });
    const users = await withOwner(
      (sql) => sql<{ id: string }[]>`
        select id from app.app_user where email = 'taras.tl@demo'`,
    );
    const changed = await api.put(
      `/api/v1/vacancies/${item.vacancy.id}/team-lead`,
      {
        headers: write(),
        data: {
          teamLeadId: users[0]!.id,
          expectedVersion: await version(`/vacancies/${item.vacancy.id}`),
        },
      },
    );
    expect(changed.status(), await changed.text()).toBe(200);
    await api.dispose();
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'head-recruiter', 'history', item, async () => {
      if (viewportOf(info) === 'mobile')
        await page
          .getByRole('radio', { name: messages.candidates.card.tabs.history })
          .click();
      await page.addStyleTag({
        content: '*{content-visibility:visible !important}',
      });
      await expect(page.getByText(/Тімліда змінено/).first()).toBeVisible();
    });
  });

  test('explains a blocked Team Lead change and removal, and a late refusal', async ({
    page,
  }, info) => {
    const busy = await seedOn(info, 'команда', VASYL);
    await advance(RECRUITER, busy.applicationId, 'SUBMITTED_TO_TL');
    const early = await seedOn(info, 'нові кандидатури', VASYL);
    const raced = await seedOn(info, 'пізня відмова', VASYL);
    await freezeGalleryClock(page, { wallClock: true });
    const team = messages.vacancies.team;
    const dialogText = team.teamLeadDialog;
    const teamButton = (template: string, { number }: { number: string }) =>
      button(page, template.replace('{number}', number));
    const shot = async (state: string, theme: string) => {
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `119-head-recruiter-vacancy-team-${state}-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true },
      );
    };
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/vacancies/${busy.vacancy.id}`);
      const change = teamButton(team.changeTeamLeadLabel, busy.vacancy);
      await expect(change).toHaveAttribute('aria-disabled', 'true');
      await change.scrollIntoViewIfNeeded();
      await expect(
        page.getByRole('link', { name: team.showApplications }),
      ).toBeVisible();
      await shot('change-blocked', theme);
    });
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, `/vacancies/${early.vacancy.id}`);
      const remove = teamButton(team.removeTeamLeadLabel, early.vacancy);
      await expect(remove).toHaveAttribute('aria-disabled', 'true');
      await remove.scrollIntoViewIfNeeded();
      await shot('remove-blocked', theme);
      await teamButton(team.changeTeamLeadLabel, early.vacancy).click();
      await expect(
        dialogOf(page).getByRole('radio', { name: /Тарас/ }),
      ).toBeVisible();
      await shot('change-dialog-moving', theme);
      await page.keyboard.press('Escape');
    });
    await openHydrated(page, `/vacancies/${raced.vacancy.id}`);
    await teamButton(team.changeTeamLeadLabel, raced.vacancy).click();
    await dialogOf(page).getByRole('radio', { name: /Тарас/ }).click();
    await advance(RECRUITER, raced.applicationId, 'SUBMITTED_TO_TL');
    await dialogOf(page)
      .getByRole('button', { name: dialogText.changeConfirm })
      .click();
    await expect(dialogOf(page).getByRole('alert')).toContainText(
      '1 кандидатуру передано',
    );
    await forEachTheme(page, async (theme) => shot('change-refused', theme));
  });
});

test.describe('sourcer who is not the owner [VIS-02, D198]', () => {
  test.use({ storageState: sessionFile(SOURCER) });

  test('reads the status and learns who owns the application', async ({
    page,
  }, info) => {
    const owned = async (label: string) => {
      const item = await seed(info, label, SOURCER);
      await withOwner(
        (sql) => sql`
          update app.application
          set owner_id = (select id from app.app_user where email = ${RECRUITER})
          where id = ${item.applicationId}`,
      );
      return item;
    };
    const fresh = await owned('чужа нова');
    const pending = await owned('чужа передана');
    await advance(RECRUITER, pending.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'sourcer', 'other-owner', fresh, async () => {
      await expect(
        page.getByText(copy.blocked.otherOwner.split('{owner}')[0]!.trim(), {
          exact: false,
        }),
      ).toBeVisible();
    });
    await card(page, info, 'sourcer', 'pipeline-pending', pending, async () => {
      await expect(status(page)).toContainText('Василь Мороз');
    });
  });
});

test.describe('Team Lead card states [PIPE-07, PIPE-09, D178]', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('overdue decision, opened summary, accept and «Інше» dialogs', async ({
    page,
  }, info) => {
    const item = await seed(info, 'прострочена');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await withOwner(
      (sql) => sql`
        update app.application set tl_remind_on = current_date - 1
        where id = ${item.applicationId}`,
    );
    await freezeGalleryClock(page, { wallClock: true });
    await card(page, info, 'team-lead', 'overdue', item, async () => {
      await expect(page.getByText(copy.status.overdue)).toBeVisible();
    });
    await card(page, info, 'team-lead', 'screening-open', item, async () => {
      await expandScreening(page);
    });
    await card(page, info, 'team-lead', 'accept-dialog', item, async () => {
      await button(page, copy.actions.accept).click();
      await expect(dialogOf(page)).toBeVisible();
    });
    await card(page, info, 'team-lead', 'decline-other', item, async () => {
      await button(page, copy.actions.decline).click();
      const dialog = dialogOf(page);
      await dialog.getByRole('combobox').click();
      await page.getByRole('option', { name: /^Інше/ }).click();
      await expect(dialog.getByText(copy.decline.needComment)).toBeVisible();
    });
  });
});

test.describe('home tasks states [UI-01]', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('a capped badge and a failed load', async ({ page }, info) => {
    await freezeGalleryClock(page);
    const tasks = messages.dashboard.tasks;
    const items = Array.from({ length: 99 }, (_, index) => ({
      kind: 'TL_DECISION',
      applicationId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      candidateId: `11111111-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      candidateName: 'Катерина Бойко',
      vacancyId: '22222222-0000-4000-8000-000000000001',
      vacancyTitle: 'Медіабаєр — Facebook',
      source: 'SYSTEM',
      at: '2026-11-13T10:00:00.000Z',
      overdue: index < 3,
      recruiterName: 'Марія Шевченко',
      recruiterSummary: SUMMARY,
    }));
    for (const [state, respond, ready] of [
      ['capped', { json: { items, total: 99 } }, page.getByText('99+').first()],
      [
        'error',
        { status: 500, json: { code: 'INTERNAL' } },
        page.getByText(tasks.failedTitle),
      ],
    ] as const) {
      await page.unroute('**/api/v1/me/tasks');
      await page.route('**/api/v1/me/tasks', (route) => route.fulfill(respond));
      await forEachTheme(page, async (theme) => {
        await page.goto('/home');
        await expect(ready).toBeVisible({ timeout: 30_000 });
        await captureScreen(
          page,
          info,
          `301-team-lead-home-tasks-${state}-${viewportOf(info)}-${theme}.png`,
          'phase-3',
        );
      });
    }
  });
});

test.describe('board for a recruiter [UI-07, D194]', () => {
  test.use({ storageState: sessionFile(SOURCER) });

  test('filtered to own cards, with a read-only sourced card and the phone filter sheet', async ({
    page,
  }, info) => {
    const item = await seed(info, 'чужа на дошці', SOURCER);
    await withOwner(
      (sql) => sql`
        update app.application
        set owner_id = (select id from app.app_user where email = ${RECRUITER})
        where id = ${item.applicationId}`,
    );
    await freezeGalleryClock(page, { wallClock: true });
    const path = `/candidates/board?vacancy=${VACANCY}&mine=true`;
    const open = async () => {
      await openHydrated(page, path);
      await expect(
        page.locator(`[data-board-card="${item.applicationId}"]`),
      ).toBeVisible();
    };
    const take = async (state: string, prepare: () => Promise<void>) =>
      forEachTheme(page, async (theme) => {
        await prepare();
        await expectNoWallClock(page);
        await captureScreen(
          page,
          info,
          `312-sourcer-board-${state}-${viewportOf(info)}-${theme}.png`,
          'phase-3',
          { deviceViewport: true },
        );
      });
    await take('filtered', open);
    if (viewportOf(info) === 'mobile')
      await take('filters-sheet', async () => {
        await open();
        await page
          .getByRole('button', {
            name: new RegExp(`^${messages.candidates.list.filtersButton}`),
          })
          .click();
        await expect(page.getByRole('dialog')).toBeVisible();
      });
  });
});
