import { expect, test, type Locator, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { problemFulfill } from '../support/problem';
import {
  addDeleteCandidate,
  removeDeleteWorld,
  type DeleteWorld,
} from '../support/vacancy-delete-db';
import { addTeamFixture, removeTeamFixtures } from '../support/vacancy-team-db';
import {
  SEEDED,
  alertDialogNamed,
  apiAs,
  button,
  claimByApi,
  detailOf,
  dialogNamed,
  fill,
  listRow,
  openCard,
  openList,
  subheading,
  teamLeadLabel,
  teamSection,
  toastWith,
  tt,
  ts,
  tv,
  uniqueTitle,
  withVisitor,
} from './support/vacancy-team';

const HEAD = 'head.recruiter.gambling@demo';
const VERTICAL = 'Гемблінг';
const notFoundTitle = messages.errors.notFoundTitle;

test.beforeAll(removeTeamFixtures);
test.afterEach(removeTeamFixtures);
const candidateWorlds: DeleteWorld[] = [];
test.afterEach(async () => {
  for (const world of candidateWorlds.splice(0)) await removeDeleteWorld(world);
});

test.describe('a Recruiter takes a free vacancy [STORY-VAC-03-1, D130-2]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('from the card: confirm text, toast, the recruiter in «Рекрутери», focus on that subheading', async ({
    page,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('Вільна на картці'),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
    });
    await openCard(page, fixture);
    const team = teamSection(page);
    await expect(team.getByText(tt.noRecruiters)).toBeVisible();
    await expect(team.getByText(tt.freeHelper)).toBeVisible();
    await expect(button(team, tt.assign)).toHaveCount(0);

    await button(team, tt.claim).click();
    const dialog = alertDialogNamed(page, tt.claimDialog.title);
    await expect(dialog).toContainText(
      fill(tt.claimDialog.body, {
        title: fixture.title,
        number: fixture.number,
      }),
    );
    await button(dialog, tt.claimDialog.confirm).click();

    await expect(toastWith(page, tt.claimDialog.done)).toContainText(
      fill(tt.claimDialog.doneDescription, { number: fixture.number }),
    );
    await expect(button(team, tt.claim)).toHaveCount(0);
    await expect(
      team.getByText(SEEDED.recruiter1, { exact: true }),
    ).toBeVisible();
    await expect(subheading(page, tt.recruiters)).toBeFocused();
    const stored = await detailOf(page.request, fixture.id);
    expect(stored.recruiters.map((person) => person.fullName)).toEqual([
      SEEDED.recruiter1,
    ]);
    expect(stored.canSelfAssign).toBe(false);
  });

  test('from the list: the row button on desktop, the card button on a phone', async ({
    page,
    isMobile,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('Вільна у списку'),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
    });
    await openList(page, isMobile, fixture);
    const row = listRow(page, isMobile, fixture);
    const claim = isMobile
      ? button(row, tt.claim)
      : button(
          row,
          fill(tt.claimRowLabel, {
            number: fixture.number,
            title: fixture.title,
          }),
        );
    await expect(claim).toBeVisible();
    await claim.click();
    await button(
      alertDialogNamed(page, tt.claimDialog.title),
      tt.claimDialog.confirm,
    ).click();

    await expect(toastWith(page, tt.claimDialog.done)).toBeVisible();
    await expect(claim).toHaveCount(0);
    await expect(row).toBeVisible();
    if (!isMobile)
      await expect(row.getByRole('group', { name: tt.ownRow })).toBeVisible();
    const stored = await detailOf(page.request, fixture.id);
    expect(stored.recruiters.map((person) => person.fullName)).toEqual([
      SEEDED.recruiter1,
    ]);
  });

  for (const [name, outcome] of [
    [
      'a lost race (409 from the lock): warning toast, the dialog closes and the row leaves the list',
      'race',
    ],
    [
      'a claim after the other one committed (404, out of scope): the same conflict toast, the dialog closes and the row leaves the list [D132]',
      'late',
    ],
  ] as const)
    test(`another recruiter was first: ${name}`, async ({
      page,
      isMobile,
      playwright,
    }) => {
      const fixture = await addTeamFixture({
        title: uniqueTitle(`Гонка ${outcome}`),
        status: 'OPEN',
        teamLead: 'vasyl.tl@demo',
      });
      await openList(page, isMobile, fixture);
      const row = listRow(page, isMobile, fixture);
      await (
        isMobile
          ? button(row, tt.claim)
          : button(
              row,
              fill(tt.claimRowLabel, {
                number: fixture.number,
                title: fixture.title,
              }),
            )
      ).click();
      const dialog = alertDialogNamed(page, tt.claimDialog.title);
      await expect(dialog).toBeVisible();
      if (outcome === 'race')
        await page.route(
          new RegExp(`/api/v1/vacancies/${fixture.id}/recruiters/claim$`),
          async (route) =>
            route.fulfill(
              await problemFulfill(409, 'VACANCY_ALREADY_ASSIGNED'),
            ),
        );

      const rival = await apiAs(playwright, 'recruiter2.gambling@demo');
      await claimByApi(rival, fixture.id);
      await rival.dispose();
      await button(dialog, tt.claimDialog.confirm).click();

      await expect(toastWith(page, tt.claimDialog.lost)).toContainText(
        fill(tt.claimDialog.lostDescription, { number: fixture.number }),
      );
      await expect(toastWith(page, tt.toast.gone)).toHaveCount(0);
      await expect(dialog).toHaveCount(0);
      await expect(row).toHaveCount(0);
      expect(
        (await page.request.get(`/api/v1/vacancies/${fixture.id}`)).status(),
      ).toBe(404);
    });
});

test.describe('a lost claim on the card [STORY-VAC-03-1, D132]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('another recruiter was first: one reload into the not-found view warns once; «Вакансії» and F5 stay quiet', async ({
    page,
    playwright,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('Гонка на картці'),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
    });
    const description = fill(tt.claimDialog.lostDescription, {
      number: fixture.number,
    });
    // Each distinct warning element counts once per document, so a toast that stays on screen across a client navigation is one warning.
    await page.addInitScript(
      ({ title, text }) => {
        const seen = new WeakSet<Element>();
        Reflect.set(window, 'e2eLostWarnings', 0);
        new MutationObserver(() => {
          for (const toast of document.querySelectorAll(
            '[data-slot="toast"]',
          )) {
            const content = toast.textContent ?? '';
            if (
              seen.has(toast) ||
              !content.includes(title) ||
              !content.includes(text)
            )
              continue;
            seen.add(toast);
            Reflect.set(
              window,
              'e2eLostWarnings',
              Number(Reflect.get(window, 'e2eLostWarnings')) + 1,
            );
          }
        }).observe(document, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      },
      { title: tt.claimDialog.lost, text: description },
    );
    const warnings = () =>
      page.evaluate(() => Number(Reflect.get(window, 'e2eLostWarnings')));
    const settle = () =>
      page.evaluate(() => fetch('/api/health').then((answer) => answer.text()));
    const path = `/vacancies/${fixture.id}`;

    await openCard(page, fixture);
    await button(teamSection(page), tt.claim).click();
    const dialog = alertDialogNamed(page, tt.claimDialog.title);
    await expect(dialog).toBeVisible();
    const documents: string[] = [];
    page.on('request', (request) => {
      if (
        request.isNavigationRequest() &&
        request.frame() === page.mainFrame() &&
        new URL(request.url()).pathname === path
      )
        documents.push(request.url());
    });
    const rival = await apiAs(playwright, 'recruiter2.gambling@demo');
    await claimByApi(rival, fixture.id);
    await rival.dispose();
    await button(dialog, tt.claimDialog.confirm).click();

    await expect.poll(() => documents.length).toBe(1);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: notFoundTitle }),
    ).toBeVisible();
    await expect(toastWith(page, tt.claimDialog.lost)).toContainText(
      description,
    );
    await settle();
    expect(await warnings()).toBe(1);
    expect(documents).toHaveLength(1);

    await page
      .getByRole('link', { name: messages.nav.vacancies, exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/vacancies(\?|$)/);
    await expect(
      page.getByRole('heading', { level: 1, name: tv.title }),
    ).toBeVisible();
    await settle();
    expect(await warnings()).toBe(1);

    await page.reload();
    await expect(
      page.getByRole('heading', { level: 1, name: tv.title }),
    ).toBeVisible();
    await settle();
    expect(await warnings()).toBe(0);
    await expect(toastWith(page, tt.claimDialog.lost)).toHaveCount(0);
    expect(documents).toHaveLength(1);
  });

  test('the lost-claim reader never loads on «Нова вакансія» [PERF-04, D132]', async ({
    page,
  }) => {
    const carriers: string[] = [];
    const reads: Promise<void>[] = [];
    // Another route's page chunk arrives only through link prefetch (the list carries the notice itself); this page's own and shared chunks must not.
    const prefetchedRoute = (path: string) =>
      path.startsWith('/_next/static/chunks/app/') &&
      !path.includes('/vacancies/new/');
    page.on('response', (response) => {
      if (response.request().resourceType() !== 'script') return;
      if (prefetchedRoute(new URL(response.url()).pathname)) return;
      reads.push(
        response
          .text()
          .then((source) => {
            if (source.includes('vacancy-claim-lost'))
              carriers.push(new URL(response.url()).pathname);
          })
          .catch(() => undefined),
      );
    });
    await page.goto('/vacancies/new');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.vacancyForm.title,
      }),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    await Promise.all(reads);
    expect(carriers).toEqual([]);
  });
});

test.describe('a Head Recruiter shapes the team [STORY-VAC-03-1, STORY-VAC-03-2, D130, D131]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  for (const status of ['OPEN', 'ON_HOLD'] as const)
    test(`D189 changes and removes the Team Lead on ${status}`, async ({
      page,
    }) => {
      const fixture = await addTeamFixture({
        title: uniqueTitle('D189'),
        status,
        teamLead: 'vasyl.tl@demo',
      });
      await openCard(page, fixture);
      const team = teamSection(page);
      const change = button(
        team,
        teamLeadLabel(tt.changeTeamLeadLabel, fixture),
      );
      await change.click();
      const picker = dialogNamed(page, tt.teamLeadDialog.changeTitle);
      await expect(
        picker.getByRole('radio', { name: new RegExp(SEEDED.vasyl) }),
      ).toBeChecked();
      await expect(
        button(picker, tt.teamLeadDialog.changeConfirm),
      ).toHaveAttribute('aria-disabled', 'true');
      await picker.getByRole('radio', { name: /Тарас Лисенко/ }).check();
      await button(picker, tt.teamLeadDialog.changeConfirm).click();
      await expect(picker).toHaveCount(0);
      await expect(change).toBeFocused();
      expect(
        (await detailOf(page.request, fixture.id)).teamLead?.fullName,
      ).toBe('Тарас Лисенко');
      await button(
        team,
        teamLeadLabel(tt.removeTeamLeadLabel, fixture),
      ).click();
      const removal = page.getByRole('alertdialog');
      await button(removal, tt.remove).click();
      await expect(removal).toHaveCount(0);
      await expect(
        team.getByText(tt.noTeamLead, { exact: true }),
      ).toBeVisible();
      await expect(button(team, tt.setTeamLead)).toBeFocused();
      expect((await detailOf(page.request, fixture.id)).teamLead).toBeNull();
    });

  test('D189 refuses removal with a real active application and says how many', async ({
    page,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('D189 active'),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
    });
    const world: DeleteWorld = {
      vacancyId: fixture.id,
      title: fixture.title,
      candidateIds: [],
      applicationIds: [],
    };
    candidateWorlds.push(world);
    await openCard(page, fixture);
    const team = teamSection(page);
    await button(team, teamLeadLabel(tt.removeTeamLeadLabel, fixture)).click();
    const removal = page.getByRole('alertdialog');
    await expect(removal).toBeVisible();
    await addDeleteCandidate(world, {
      name: 'D189 active candidate',
      owner: 'recruiter1.gambling@demo',
    });
    await button(removal, tt.remove).click();
    const reason =
      'Не можна прибрати тімліда: у вакансії є 1 активна кандидатура. Спершу завершіть їх чи відмовте.';
    await expect(removal.getByRole('alert')).toContainText(reason);
    await expect(removal.getByRole('button')).toHaveText([
      messages.common.close,
    ]);
    await button(removal, messages.common.close).click();
    const remove = button(team, teamLeadLabel(tt.removeTeamLeadLabel, fixture));
    await expect(remove).toBeFocused();
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await expect(remove).toHaveAccessibleDescription(reason);
    await expect(
      button(team, teamLeadLabel(tt.changeTeamLeadLabel, fixture)),
    ).not.toHaveAttribute('aria-disabled', 'true');
    expect((await detailOf(page.request, fixture.id)).teamLead?.fullName).toBe(
      SEEDED.vasyl,
    );
  });

  test('assigns two recruiters, removes one, then the last: the vacancy returns to the pool', async ({
    page,
    playwright,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('Команда з нуля'),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
    });
    await openCard(page, fixture);
    const team = teamSection(page);
    await expect(button(team, tt.claim)).toHaveCount(0);

    await button(team, tt.assign).click();
    const picker = dialogNamed(page, tt.assignDialog.title);
    await expect(picker).toContainText(
      fill(tt.dialogHeader, {
        number: fixture.number,
        title: fixture.title,
        vertical: VERTICAL,
      }),
    );
    await expect(button(picker, tt.assignDialog.submit)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(picker.getByText(tt.assignDialog.condition)).toBeVisible();
    for (const name of [SEEDED.recruiter1, SEEDED.recruiter2])
      await picker.getByRole('checkbox', { name: new RegExp(name) }).check();
    await button(
      picker,
      fill(tt.assignDialog.submitCount, { count: '2' }),
    ).click();

    await expect(
      toastWith(page, fill(tt.assignDialog.doneMany, { count: '2' })),
    ).toBeVisible();
    await expect(picker).toHaveCount(0);
    for (const name of [SEEDED.recruiter1, SEEDED.recruiter2])
      await expect(team.getByText(name, { exact: true })).toBeVisible();
    await expect(subheading(page, tt.recruiters)).toBeFocused();

    await button(
      team,
      fill(tt.removeLabel, { name: SEEDED.recruiter2 }),
    ).click();
    const keepOthers = alertDialogNamed(page, tt.removeDialog.title);
    await expect(keepOthers).toContainText(tt.removeDialog.others);
    await button(keepOthers, tt.removeDialog.confirm).click();
    await expect(toastWith(page, tt.removeDialog.done)).toContainText(
      SEEDED.recruiter2,
    );
    await expect(
      team.getByText(SEEDED.recruiter2, { exact: true }),
    ).toHaveCount(0);

    await button(
      team,
      fill(tt.removeLabel, { name: SEEDED.recruiter1 }),
    ).click();
    const lastOne = alertDialogNamed(page, tt.removeDialog.title);
    await expect(lastOne).toContainText(
      fill(tt.removeDialog.lastOpen, { vertical: VERTICAL }),
    );
    await button(lastOne, tt.removeDialog.confirm).click();
    await expect(team.getByText(tt.noRecruiters)).toBeVisible();
    await expect(team.getByText(tt.freeHelper)).toBeVisible();

    const colleague = await apiAs(playwright, 'recruiter2.gambling@demo');
    const pooled = await detailOf(colleague, fixture.id);
    expect(pooled.recruiters).toEqual([]);
    expect(pooled.canSelfAssign).toBe(true);
    await colleague.dispose();
  });

  test('sets the first Team Lead of a recruiter-initiated vacancy; the Team Lead then sees it', async ({
    page,
    browser,
    isMobile,
    playwright,
  }) => {
    const fixture = await addTeamFixture({
      title: uniqueTitle('Без тімліда'),
      status: 'OPEN',
      teamLead: null,
      recruiters: ['recruiter2.gambling@demo'],
    });
    const vasyl = await apiAs(playwright, 'vasyl.tl@demo');
    expect((await vasyl.get(`/api/v1/vacancies/${fixture.id}`)).status()).toBe(
      404,
    );

    await openCard(page, fixture);
    const team = teamSection(page);
    await expect(team.getByText(tt.noTeamLead)).toBeVisible();
    await button(team, tt.setTeamLead).click();
    const picker = dialogNamed(page, tt.teamLeadDialog.title);
    await expect(picker).toContainText(tt.teamLeadDialog.noteChange);
    const choice = picker.getByRole('radio', {
      name: new RegExp(SEEDED.vasyl),
    });
    await expect(choice).not.toBeChecked();
    await expect(button(picker, tt.teamLeadDialog.submit)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await choice.check();
    await button(picker, tt.teamLeadDialog.submit).click();

    await expect(toastWith(page, tt.teamLeadDialog.done)).toContainText(
      SEEDED.vasyl,
    );
    await expect(team.getByText(SEEDED.vasyl, { exact: true })).toBeVisible();
    await expect(
      team.getByText(fill(tt.teamLeadCaption, { vertical: VERTICAL })),
    ).toBeVisible();
    await expect(button(team, tt.setTeamLead)).toHaveCount(0);
    await expect(
      button(team, teamLeadLabel(tt.changeTeamLeadLabel, fixture)),
    ).toBeFocused();
    const stored = await detailOf(page.request, fixture.id);
    expect(stored.teamLead?.fullName).toBe(SEEDED.vasyl);
    expect(stored.recruiterInitiated).toBe(true);
    expect(stored.canSetTeamLead).toBe(true);

    expect((await vasyl.get(`/api/v1/vacancies/${fixture.id}`)).status()).toBe(
      200,
    );
    await vasyl.dispose();
    await withVisitor(browser, 'vasyl.tl@demo', async (visitor) => {
      await openList(visitor, isMobile, fixture);
      await expect(listRow(visitor, isMobile, fixture)).toContainText(
        fixture.number,
      );
    });
  });
});

const noTeamControls = (scope: Page | Locator) => [
  ...[tt.assign, tt.claim, tt.setTeamLead, ts.reopen].map((name) =>
    expect(button(scope, name)).toHaveCount(0),
  ),
  expect(scope.getByRole('button', { name: /тімліда вакансії/ })).toHaveCount(
    0,
  ),
];

const READERS = [
  ['hr@demo', 'an HR manager'],
  ['head.hr@demo', 'the Head HR'],
] as const satisfies readonly (readonly [E2EUser, string])[];

test.describe('who gets no team controls [VAC-03-1, VAC-03-2, VAC-02-1, FIN-03]', () => {
  for (const [user, who] of READERS)
    test.describe(who, () => {
      test.use({ storageState: sessionFile(user) });

      test('reads a free and a staffed vacancy without one write control', async ({
        page,
      }) => {
        const free = await addTeamFixture({
          title: uniqueTitle('Вільна для читача'),
          status: 'OPEN',
          teamLead: 'vasyl.tl@demo',
        });
        const staffed = await addTeamFixture({
          title: uniqueTitle('Укомплектована для читача'),
          status: 'OPEN',
          teamLead: 'vasyl.tl@demo',
          recruiters: ['recruiter1.gambling@demo'],
        });
        await openCard(page, free);
        const team = teamSection(page);
        await expect(team.getByText(tt.noRecruiters)).toBeVisible();
        await expect(team.getByText(tt.freeHelper)).toHaveCount(0);
        await Promise.all(noTeamControls(page));
        await Promise.all(
          [ts.hold, ts.resume].map((name) =>
            expect(button(page, name)).toHaveCount(0),
          ),
        );

        await openCard(page, staffed);
        await expect(
          team.getByText(SEEDED.recruiter1, { exact: true }),
        ).toBeVisible();
        await expect(
          team.getByRole('button', { name: /^Прибрати рекрутера/ }),
        ).toHaveCount(0);
        await Promise.all(noTeamControls(page));
        await expect(
          page.getByRole('button', {
            name: fill(ts.menuLabel, { title: staffed.title }),
          }),
        ).toHaveCount(0);
        await expect(button(page, ts.moreActions)).toHaveCount(0);
      });
    });

  test.describe('a Recruiter already on the vacancy', () => {
    test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

    test('sees the team read-only: no remove, assign, claim or status control', async ({
      page,
    }) => {
      const staffed = await addTeamFixture({
        title: uniqueTitle('Моя вакансія'),
        status: 'OPEN',
        teamLead: 'vasyl.tl@demo',
        recruiters: ['recruiter1.gambling@demo'],
      });
      await openCard(page, staffed);
      const team = teamSection(page);
      await expect(
        team.getByText(SEEDED.recruiter1, { exact: true }),
      ).toBeVisible();
      await expect(
        team.getByRole('button', { name: /^Прибрати рекрутера/ }),
      ).toHaveCount(0);
      await Promise.all(noTeamControls(page));
      await Promise.all(
        [ts.hold, ts.resume].map((name) =>
          expect(button(page, name)).toHaveCount(0),
        ),
      );
    });
  });

  test.describe('the Team Lead of the vacancy', () => {
    test.use({ storageState: sessionFile('vasyl.tl@demo') });

    test('has no assign, claim or Team Lead control on his own free vacancy', async ({
      page,
    }) => {
      const free = await addTeamFixture({
        title: uniqueTitle('Вільна тімліда'),
        status: 'OPEN',
        teamLead: 'vasyl.tl@demo',
      });
      await openCard(page, free);
      await expect(teamSection(page).getByText(tt.noRecruiters)).toBeVisible();
      await expect(teamSection(page).getByText(tt.freeHelper)).toHaveCount(0);
      await Promise.all(noTeamControls(page));
    });
  });

  for (const [user, who] of [
    ['finance@demo', 'Finance'],
    ['taras.tl@demo', 'a Team Lead of another vacancy'],
  ] as const)
    test.describe(who, () => {
      test.use({ storageState: sessionFile(user) });

      test('gets the 404 page of an unknown id for the card, with no hint of the vacancy', async ({
        page,
      }) => {
        const free = await addTeamFixture({
          title: uniqueTitle('Чужа вакансія'),
          status: 'OPEN',
          teamLead: 'vasyl.tl@demo',
        });
        const response = await page.goto(`/vacancies/${free.id}`);
        expect(response?.status()).toBe(404);
        await expect(
          page.getByRole('heading', { level: 1, name: notFoundTitle }),
        ).toBeVisible();
        expect(await page.locator('body').innerText()).not.toContain(
          free.title,
        );
        await Promise.all(noTeamControls(page));
      });
    });

  test.describe('Finance', () => {
    test.use({ storageState: sessionFile('finance@demo') });

    test('has no «Вакансії» route at all', async ({ page }) => {
      const response = await page.goto('/vacancies');
      expect(response?.status()).toBe(404);
      await expect(
        page.getByRole('heading', { level: 1, name: notFoundTitle }),
      ).toBeVisible();
      await expect(
        page.getByRole('table', { name: tv.caption, exact: true }),
      ).toHaveCount(0);
    });
  });
});
