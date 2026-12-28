import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { RoutingGroup } from '../../lib/schemas/routing-group';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import { removeWorld } from './support/clone-suggestions';
import {
  ADMIN,
  addProvenPolygraph,
  chooseStage,
  confirm,
  fillComment,
  fillInterview,
  forceByApi,
  forceWorld,
  menuItem,
  moved,
  openDialog,
  ownVacancy,
  RECRUITER,
  scheduleOpenPolygraph,
  seedFor,
  stages,
} from './support/force-move';
import {
  advance,
  copy,
  dialogOf,
  openCard,
  pickMenuItem,
  pipelineTrigger,
  placeLate,
  toast,
} from './support/pipeline';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const TITLE = 'Медіабаєр — Facebook (примусові переміщення)';
const world = forceWorld();
type Seed = Awaited<ReturnType<typeof seedFor>>;

test.beforeEach(() => test.setTimeout(420_000));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeWorld(world);
});

const seed = (info: TestInfo, label: string) =>
  seedFor(world, info, label, TITLE);

async function freeze(page: Page) {
  const vacancy = await ownVacancy(world, TITLE);
  await withOwner(
    (sql) => sql`
      update app.vacancy
      set created_at = '2026-11-02T09:00:00.000Z',
        updated_at = '2026-11-02T09:00:00.000Z'
      where id = ${vacancy.id}`,
  );
  await installFixedClock(page, [[vacancy.number, 'V-0920']], {
    wallClock: true,
  });
  await page.route(/\/routing-group$/, async (route) => {
    const response = await route.fetch();
    const group = (await response.json()) as RoutingGroup;
    await route.fulfill({
      response,
      json: {
        ...group,
        items: group.items
          .filter((item) => item.vacancyId === vacancy.id)
          .map((item) => ({ ...item, publicNo: 920 })),
      },
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return vacancy;
}

async function shoot(
  page: Page,
  info: TestInfo,
  series: number,
  role: string,
  state: string,
  prepare: () => Promise<void>,
  deviceViewport = false,
) {
  await forEachTheme(page, async (theme) => {
    await prepare();
    await page.addStyleTag({
      content: '*{content-visibility:visible !important}',
    });
    await expectNoWallClock(page);
    await captureScreen(
      page,
      info,
      `${series}-${role}-candidate-force-move-${state}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      deviceViewport ? { deviceViewport: true } : undefined,
    );
  });
}

const card = async (page: Page, seeded: Seed) => {
  await openCard(page, seeded, seeded.name);
  await expectCvSettled(page);
};

const historyTab = async (page: Page, isMobile: boolean) => {
  if (isMobile)
    await page
      .getByRole('radio', {
        name: messages.candidates.card.tabs.history,
        exact: true,
      })
      .click();
  await expect(
    page.locator('[data-event-type="application.force_moved"]'),
  ).toBeVisible();
};

const notice = (page: Page) =>
  page.getByRole('region', { name: copy.cancellation.title });

const offerLoaded = (page: Page) =>
  expect(page.getByText(messages.applications.offer.states.NONE)).toBeVisible();

const forced = async (seeded: Seed, target: string) => {
  const result = await forceByApi(seeded.applicationId, target);
  expect(result.status, result.body).toBe(200);
};

test.describe('Admin force move captures [PIPE-02, D297, D299, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(ADMIN) });

  test('captures the menu and the dialog', async ({ page }, info) => {
    await freeze(page);
    const fresh = await seed(info, 'меню та вікно');
    await shoot(
      page,
      info,
      480,
      'admin',
      'menu',
      async () => {
        await card(page, fresh);
        await pipelineTrigger(page).click();
        await expect(
          page
            .getByRole('menuitem', { name: menuItem })
            .or(
              page.getByRole('dialog').getByRole('button', { name: menuItem }),
            ),
        ).toBeVisible();
      },
      true,
    );
    await shoot(
      page,
      info,
      481,
      'admin',
      'dialog-empty',
      async () => {
        await card(page, fresh);
        await openDialog(page);
        await checkAccessibility(page, info);
      },
      true,
    );
    await shoot(
      page,
      info,
      482,
      'admin',
      'dialog-interview',
      async () => {
        await card(page, fresh);
        await openDialog(page);
        await chooseStage(page, 'TL_INTERVIEW');
        await fillInterview(page);
        await fillComment(page);
        await expect(confirm(page)).not.toHaveAttribute(
          'aria-disabled',
          'true',
        );
      },
      true,
    );
  });

  test('captures the warning, the cancellation message and the history', async ({
    page,
    isMobile,
  }, info) => {
    await freeze(page);
    const seeded = await seed(info, 'співбесіда до офера');
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(seeded.applicationId, 'TL_INTERVIEW');
    await addProvenPolygraph(seeded.applicationId);
    await shoot(
      page,
      info,
      483,
      'admin',
      'dialog-offer-warning',
      async () => {
        await card(page, seeded);
        await openDialog(page);
        await chooseStage(page, 'OFFER');
        await fillComment(page);
        await expect(dialogOf(page)).toContainText(
          copy.moveBack.consequenceInterview,
        );
      },
      true,
    );
    await forced(seeded, 'OFFER');
    await shoot(
      page,
      info,
      486,
      'admin',
      'cancellation-interview',
      async () => {
        await card(page, seeded);
        await expect(notice(page)).toContainText('Добрий день! Співбесіду');
        await offerLoaded(page);
      },
    );
    await shoot(page, info, 485, 'admin', 'history', async () => {
      await card(page, seeded);
      await historyTab(page, isMobile);
    });
    const vacancy = world.vacancy!;
    await shoot(page, info, 491, 'admin', 'vacancy-history', async () => {
      await openHydrated(page, `/vacancies/${vacancy.id}`);
      await expect(
        page.getByRole('region', { name: messages.vacancies.history.title }),
      ).toContainText(
        messages.vacancies.history.events.forceMoved
          .replace('{from}', stages.TL_INTERVIEW)
          .replace('{to}', stages.OFFER),
      );
    });
  });

  test('captures the polygraph cancellation message and a stale refusal', async ({
    page,
  }, info) => {
    await freeze(page);
    await forEachTheme(page, async (theme) => {
      const seeded = await seed(info, 'поліграф після повернення');
      await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
      await placeLate(seeded.applicationId, 'OFFER');
      await addProvenPolygraph(seeded.applicationId);
      await card(page, seeded);
      const back = copy.menu.moveBackTo.replace('{stage}', stages.POLYGRAPH);
      await pickMenuItem(page, back);
      await dialogOf(page)
        .getByRole('textbox')
        .fill('Офер оформлено помилково');
      await dialogOf(page).getByRole('button', { name: back }).click();
      await expect(dialogOf(page)).toHaveCount(0);
      await scheduleOpenPolygraph(seeded.applicationId);
      await card(page, seeded);
      await openDialog(page);
      await chooseStage(page, 'OFFER');
      await fillComment(page);
      await confirm(page).click();
      await expect(toast(page, moved('OFFER'))).toBeVisible();
      await expect(
        page.getByText(/^Добрий день! Поліграф 01\.03\.2030/),
      ).toBeVisible();
      await offerLoaded(page);
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `487-admin-candidate-force-move-cancellation-polygraph-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
      await removeWorld({
        vacancies: [],
        candidates: world.candidates.splice(0),
      });
    });
    await forEachTheme(page, async (theme) => {
      const seeded = await seed(info, 'застаріла картка');
      await card(page, seeded);
      await openDialog(page);
      await chooseStage(page, 'POLYGRAPH');
      await fillComment(page);
      await advance(RECRUITER, seeded.applicationId, 'IN_WORK');
      await confirm(page).click();
      await expect(page.getByText(copy.error.stale).first()).toBeVisible();
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `490-admin-candidate-force-move-stale-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true },
      );
      await removeWorld({
        vacancies: [],
        candidates: world.candidates.splice(0),
      });
    });
  });
});

const readers = [
  [484, 'hr', 'hr@demo', 'POLYGRAPH', 'forced-polygraph'],
  [488, 'team-lead', 'vasyl.tl@demo', 'SUBMITTED_TO_TL', 'forced-submitted'],
  [489, 'head-hr', 'head.hr@demo', 'OFFER', 'forced-offer'],
] as const satisfies readonly (readonly [
  number,
  string,
  E2EUser,
  string,
  string,
])[];

for (const [series, role, user, target, state] of readers)
  test.describe(`forced application for ${role} [PIPE-02, SHOT-01..03]`, () => {
    test.use({ storageState: sessionFile(user) });

    test(`captures the card forced to ${target}`, async ({ page }, info) => {
      await freeze(page);
      const seeded = await seed(info, `картка ${target}`);
      if (target === 'OFFER') await addProvenPolygraph(seeded.applicationId);
      await forced(seeded, target);
      await shoot(page, info, series, role, state, async () => {
        await card(page, seeded);
        await expect(
          page.locator('[aria-current="step"]').first(),
        ).toContainText(stages[target]);
        await expect(page.locator('main [data-slot="skeleton"]')).toHaveCount(
          0,
        );
        if (target === 'OFFER') await offerLoaded(page);
      });
    });
  });
