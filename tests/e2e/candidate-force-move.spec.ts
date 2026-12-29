import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import { removeWorld } from './support/clone-suggestions';
import {
  ADMIN,
  addProvenPolygraph,
  AT_DAY,
  chooseStage,
  COMMENT,
  confirm,
  fillComment,
  fillInterview,
  force,
  forceByApi,
  forceWorld,
  HEAD,
  menuItem,
  moved,
  openDialog,
  RECRUITER,
  scheduleOpenPolygraph,
  seedFor,
  stages,
  stageSelect,
} from './support/force-move';
import {
  advance,
  as,
  copy,
  dialogOf,
  openCard,
  pickMenuItem,
  pipelineTrigger,
  placeLate,
  status,
  toast,
  write,
} from './support/pipeline';

const world = forceWorld();
const history = messages.candidates.history;
const forcedText = (from: keyof typeof stages, to: keyof typeof stages) =>
  history.events.forceMoved
    .replace('{from}', stages[from])
    .replace('{to}', stages[to]);

test.beforeEach(() => test.setTimeout(240_000));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeWorld(world);
});

async function openHistory(page: Page, isMobile: boolean) {
  if (isMobile)
    await page
      .getByRole('radio', {
        name: messages.candidates.card.tabs.history,
        exact: true,
      })
      .click();
}

const forcedRow = (page: Page) =>
  page.locator('[data-event-type="application.force_moved"]');

const notice = (page: Page) =>
  page.getByRole('region', { name: copy.cancellation.title });

test.describe('Admin force move [PIPE-02, PIPE-03, D297, D299]', () => {
  test.use({ storageState: sessionFile(ADMIN) });

  test('moves a new application to the Team Lead interview by keyboard and shows it in both histories', async ({
    page,
    isMobile,
  }, info) => {
    const seeded = await seedFor(world, info, 'клавіатура');
    await openCard(page, seeded, seeded.name);
    await openDialog(page);
    await expect(stageSelect(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(pipelineTrigger(page)).toBeFocused();

    await openDialog(page);
    await expect(confirm(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(dialogOf(page)).toContainText(force.needStage);
    await page.mouse.move(0, 0);
    await stageSelect(page).press('Enter');
    await expect(page.getByRole('option')).toHaveText([
      stages.SUBMITTED_TO_TL,
      stages.TL_INTERVIEW,
      stages.POLYGRAPH,
    ]);
    const option = (stage: string) =>
      page.getByRole('option', { name: stage, exact: true });
    await expect(option(stages.SUBMITTED_TO_TL)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(option(stages.TL_INTERVIEW)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(stageSelect(page)).toHaveText(stages.TL_INTERVIEW);
    await expect(dialogOf(page)).toContainText(
      force.consequenceSkipped.replace(
        '{stages}',
        [stages.IN_WORK, stages.SUBMITTED_TO_TL].join(', '),
      ),
    );
    await expect(dialogOf(page)).toContainText(force.consequenceMark);
    await expect(dialogOf(page)).toContainText(force.consequenceAccept);
    await expect(dialogOf(page)).toContainText('Василь');
    await fillInterview(page);
    await expect(dialogOf(page)).toContainText(copy.decline.needComment);
    await fillComment(page);
    await expect(confirm(page)).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await confirm(page).focus();
    await page.keyboard.press('Enter');

    await expect(dialogOf(page)).toHaveCount(0);
    await expect(toast(page, moved('TL_INTERVIEW'))).toBeVisible();
    await expect(status(page).first()).toContainText('14:30');
    await expect(page.locator('[aria-current="step"]').first()).toContainText(
      stages.TL_INTERVIEW,
    );
    await openHistory(page, isMobile);
    await expect(forcedRow(page)).toContainText(
      forcedText('NEW', 'TL_INTERVIEW'),
    );
    await expect(forcedRow(page)).toContainText(COMMENT);
    await expect(
      page.locator('[data-event-type="application.stage_changed"]'),
    ).toHaveCount(0);

    await openHydrated(page, `/vacancies/${seeded.vacancyId}`);
    const vacancyHistory = page.getByRole('region', {
      name: messages.vacancies.history.title,
    });
    await expect(vacancyHistory).toContainText(
      messages.vacancies.history.events.forceMoved
        .replace('{from}', stages.NEW)
        .replace('{to}', stages.TL_INTERVIEW),
    );
    await expect(vacancyHistory).toContainText(seeded.name);
    await expect(page.getByText(COMMENT)).toHaveCount(0);
  });

  test('refuses a stale card and a vacancy put on hold, then refreshes the card', async ({
    page,
  }, info) => {
    const stale = await seedFor(world, info, 'застаріла картка');
    await openCard(page, stale, stale.name);
    await openDialog(page);
    await chooseStage(page, 'POLYGRAPH');
    await fillComment(page);
    await advance(RECRUITER, stale.applicationId, 'IN_WORK');
    if ((await confirm(page).getAttribute('aria-disabled')) !== 'true')
      await confirm(page).click();
    await expect(page.getByText(copy.error.stale).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(status(page).first()).toContainText('В роботі');

    const held = await seedFor(world, info, 'вакансія на паузі');
    await openCard(page, held, held.name);
    await openDialog(page);
    await chooseStage(page, 'POLYGRAPH');
    await fillComment(page);
    await withOwner(
      (sql) =>
        sql`update app.vacancy set status = 'ON_HOLD', version = version + 1 where id = ${held.vacancyId}`,
    );
    await confirm(page).click();
    await expect(page.getByText(copy.error.onHold).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(pipelineTrigger(page)).toHaveCount(0);
  });

  test('refuses the offer when the polygraph proof is gone', async ({
    page,
  }, info) => {
    const seeded = await seedFor(world, info, 'без висновку');
    await addProvenPolygraph(seeded.applicationId);
    await openCard(page, seeded, seeded.name);
    await openDialog(page);
    await chooseStage(page, 'OFFER');
    await fillComment(page);
    await withOwner(
      (sql) => sql`
        update app.file_object set storage_deleted_at = now()
        where owner_id in (select id from app.polygraph
          where application_id = ${seeded.applicationId})`,
    );
    await confirm(page).click();
    await expect(
      page.getByText(copy.error.polygraphRequired).first(),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(status(page).first()).toContainText(copy.status.new);
    await pipelineTrigger(page).click();
    await page
      .getByRole('menuitem', { name: menuItem })
      .or(page.getByRole('dialog').getByRole('button', { name: menuItem }))
      .click();
    await stageSelect(page).click();
    await expect(
      page.getByRole('option', { name: stages.OFFER, exact: true }),
    ).toHaveCount(0);
  });

  test('cancels the open interview on the way to the offer and gives the ready message', async ({
    page,
  }, info) => {
    const seeded = await seedFor(world, info, 'офер замість співбесіди');
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(seeded.applicationId, 'TL_INTERVIEW');
    await addProvenPolygraph(seeded.applicationId);
    await openCard(page, seeded, seeded.name);
    await openDialog(page);
    await chooseStage(page, 'OFFER');
    await expect(dialogOf(page)).toContainText(
      copy.moveBack.consequenceInterview,
    );
    await fillComment(page);
    await checkAccessibility(page, info);
    await confirm(page).click();
    await expect(toast(page, moved('OFFER'))).toBeVisible();
    await expect(notice(page)).toContainText('Добрий день! Співбесіду');
  });

  test('cancels the new polygraph session after a return from the offer and gives the ready message', async ({
    page,
  }, info) => {
    const seeded = await seedFor(world, info, 'повторний поліграф');
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(seeded.applicationId, 'OFFER');
    await addProvenPolygraph(seeded.applicationId);
    await openCard(page, seeded, seeded.name);
    const back = copy.menu.moveBackTo.replace('{stage}', stages.POLYGRAPH);
    await pickMenuItem(page, back);
    await dialogOf(page).getByRole('textbox').fill('Офер оформлено помилково');
    await dialogOf(page).getByRole('button', { name: back }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await scheduleOpenPolygraph(seeded.applicationId);

    await openCard(page, seeded, seeded.name);
    await openDialog(page);
    await chooseStage(page, 'OFFER');
    await expect(dialogOf(page)).toContainText(
      messages.applications.polygraph.cancelConsequence,
    );
    await fillComment(page);
    await confirm(page).click();
    await expect(toast(page, moved('OFFER'))).toBeVisible();
    await expect(
      page.getByText(
        'Добрий день! Поліграф 01.03.2030 о 14:30 (за Києвом) скасовано.',
      ),
    ).toBeVisible();
  });

  test('keeps the dialog and the phone sheet inside the screen', async ({
    page,
    isMobile,
  }, info) => {
    const seeded = await seedFor(world, info, 'геометрія вікна');
    const sizes = isMobile
      ? [
          { width: 390, height: 844 },
          { width: 320, height: 568 },
        ]
      : [{ width: 1440, height: 900 }];
    for (const size of sizes) {
      await page.setViewportSize(size);
      await openCard(page, seeded, seeded.name);
      await pipelineTrigger(page).click();
      const item = page
        .getByRole('menuitem', { name: menuItem })
        .or(page.getByRole('dialog').getByRole('button', { name: menuItem }));
      await expect(item).toBeInViewport({ ratio: 1 });
      if (isMobile) {
        expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await checkAccessibility(page, info);
      }
      await item.click();
      await chooseStage(page, 'TL_INTERVIEW');
      await fillInterview(page);
      await fillComment(page, 'Довгий-коментар-без-пробілів'.repeat(6));
      const dialog = dialogOf(page);
      await expect(confirm(page)).toBeInViewport({ ratio: 1 });
      const cancel = dialog.getByRole('button', {
        name: messages.common.cancel,
        exact: true,
      });
      await expect(cancel).toBeInViewport({ ratio: 1 });
      const [frame, first, second] = await Promise.all(
        [dialog, confirm(page), cancel].map((part) => part.boundingBox()),
      );
      expect(frame!.x).toBeGreaterThanOrEqual(0);
      expect(frame!.y).toBeGreaterThanOrEqual(0);
      expect(frame!.x + frame!.width).toBeLessThanOrEqual(size.width);
      expect(frame!.y + frame!.height).toBeLessThanOrEqual(size.height);
      expect(
        first!.x + first!.width <= second!.x ||
          second!.x + second!.width <= first!.x ||
          first!.y + first!.height <= second!.y ||
          second!.y + second!.height <= first!.y,
      ).toBe(true);
      if (isMobile)
        for (const box of [first!, second!])
          expect(box.height).toBeGreaterThanOrEqual(44);
      expect(
        await dialog.evaluate((root) =>
          [...root.querySelectorAll('*')]
            .filter((node) => {
              const box = node.getBoundingClientRect();
              const outer = root.getBoundingClientRect();
              return (
                box.width > 1 &&
                (box.left < outer.left - 1 || box.right > outer.right + 1)
              );
            })
            .map((node) => node.outerHTML.slice(0, 80)),
        ),
      ).toEqual([]);
      await checkAccessibility(page, info);
      for (let step = 0; step < 14; step += 1) {
        await page.keyboard.press('Tab');
        expect(
          await dialog.evaluate((root) =>
            root.contains(document.activeElement),
          ),
        ).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(pipelineTrigger(page)).toBeFocused();
    }
  });

  for (const target of [
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
  ] as const)
    test(`shows later screens of an application forced to ${target} without errors or false text`, async ({
      page,
      browser,
      isMobile,
    }, info) => {
      const seeded = await seedFor(world, info, `наступні екрани ${target}`);
      if (target === 'OFFER') await addProvenPolygraph(seeded.applicationId);
      const result = await forceByApi(seeded.applicationId, target);
      expect(result.status, result.body).toBe(200);
      const viewers: readonly (readonly [E2EUser, boolean])[] = [
        [ADMIN, true],
        [RECRUITER, true],
        ['vasyl.tl@demo', true],
        ['head.hr@demo', target === 'POLYGRAPH' || target === 'OFFER'],
        ['hr@demo', false],
      ];
      for (const [user, readsCard] of viewers) {
        const context = await browser.newContext({
          storageState: sessionFile(user),
          viewport: page.viewportSize()!,
          isMobile,
          hasTouch: isMobile,
        });
        const view = await context.newPage();
        const problems: string[] = [];
        view.on('pageerror', (error) => problems.push(error.message));
        view.on('response', (response) => {
          if (response.status() >= 500)
            problems.push(`${response.status()} ${response.url()}`);
        });
        const clean = async (where: string) => {
          await expect(view.locator('[data-slot="skeleton"]')).toHaveCount(0);
          const text = await view.locator('main').innerText();
          expect(text, where).not.toMatch(
            /\bundefined\b|\bnull\b|\bNaN\b|Invalid Date|\[object/,
          );
          expect(text, where).not.toContain(copy.status.interviewPassed);
        };
        const paths = [
          '/home',
          '/candidates',
          `/candidates/board?vacancy=${seeded.vacancyId}`,
          `/vacancies/${seeded.vacancyId}`,
          `/calendar?view=list&date=${AT_DAY}`,
        ];
        if (readsCard) {
          await openCard(view, seeded, seeded.name);
          await expect(
            view.locator('[aria-current="step"]').first(),
          ).toContainText(stages[target]);
          await clean(`${user} card`);
          if (target === 'OFFER' && user === 'head.hr@demo')
            await expect(view.getByRole('main')).toContainText(
              messages.applications.offer.states.NONE,
            );
        }
        for (const path of paths) {
          const response = await view.goto(path);
          if (response!.status() === 404) continue;
          await expect(view.getByRole('heading', { level: 1 })).toBeVisible();
          await view.waitForLoadState('networkidle');
          await clean(`${user} ${path}`);
        }
        expect(problems, user).toEqual([]);
        await context.close();
      }
    });
});

test.describe('force move is for the Admin only [PIPE-02, PRD §2.3]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('hides the action from other roles and refuses their requests', async ({
    page,
    browser,
  }, info) => {
    const seeded = await seedFor(world, info, 'чужі ролі');
    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    for (const user of [HEAD, RECRUITER, 'vasyl.tl@demo'] as const) {
      const context = await browser.newContext({
        storageState: sessionFile(user),
        viewport: page.viewportSize()!,
      });
      const view = await context.newPage();
      await openCard(view, seeded, seeded.name);
      await expect(status(view).first()).toBeVisible();
      if (await pipelineTrigger(view).count()) {
        await pipelineTrigger(view).click();
        await expect(
          view.getByRole('menu').or(view.getByRole('dialog')),
        ).toBeVisible();
      }
      await expect(view.getByText(menuItem, { exact: true })).toHaveCount(0);
      const card = await view.request.get(
        `/api/v1/candidates/${seeded.candidateId}`,
      );
      expect(await card.text()).not.toContain('forceTargets');
      await context.close();
    }
    for (const [user, expected] of [
      [HEAD, 403],
      [RECRUITER, 403],
      ['recruiter.crypto@demo', 403],
      ['vasyl.tl@demo', 403],
      ['head.hr@demo', 403],
      ['hr@demo', 403],
      ['finance@demo', 404],
    ] as const) {
      const api = await as(user);
      const response = await write(
        api,
        `/applications/${seeded.applicationId}/force-move`,
        { expectedVersion: 3, targetStage: 'POLYGRAPH', comment: COMMENT },
      );
      expect(response.status(), user).toBe(expected);
      await api.dispose();
    }
    const stored = await withOwner(
      (sql) => sql<{ stage: string }[]>`
        select stage from app.application where id = ${seeded.applicationId}`,
    );
    expect(stored[0]!.stage).toBe('SUBMITTED_TO_TL');
  });
});
