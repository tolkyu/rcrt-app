import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { RoutingGroup } from '../../lib/schemas/routing-group';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import {
  addButton,
  addRejected,
  assignRecruiter,
  assignTeamLead,
  block,
  blockHeading,
  cloneByApi,
  createSource,
  emptyWorld,
  publishByApi,
  putOnHold,
  removeWorld,
  s,
  suggestions,
  type World,
} from './support/clone-suggestions';
import { requireOwnerChoice } from './support/vacancy-pool';

const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const TITLE = 'Медіабаєр — Facebook (друга команда)';
const PEOPLE = [
  {
    name: 'Андрій Коваленко',
    title: 'Медіабаєр Facebook',
    reason: 'TL_INTERVIEW_FAILED',
    closedAt: '2026-11-12T09:00:00.000Z',
  },
  {
    name: 'Соломія Вишневецька-Григоренко',
    title: 'Старший медіабаєр напрямку Facebook та Instagram',
    reason: 'SALARY_MISMATCH',
    closedAt: '2026-11-09T09:00:00.000Z',
    formerEmployee: true,
  },
  {
    name: 'Богдан Мельник',
    title: null,
    reason: 'OFFER_DECLINED_BY_CANDIDATE',
    closedAt: '2026-11-03T09:00:00.000Z',
  },
] as const;

const world: World = emptyWorld();

test.beforeEach(() => test.setTimeout(420_000));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeWorld(world);
});

async function people(sourceId: string, owner: typeof HEAD | typeof RECRUITER) {
  for (const person of PEOPLE)
    await addRejected(world, sourceId, { ...person, owner });
}

const settleDates = (ids: readonly string[]) =>
  withOwner(
    (sql) => sql`
      update app.vacancy
      set created_at = '2026-11-02T09:00:00.000Z',
        updated_at = '2026-11-02T09:00:00.000Z'
      where id in ${sql(ids as string[])}`,
  );

async function freeze(
  page: Page,
  vacancies: readonly { id: string; number: string }[],
) {
  const fixed = new Map(vacancies.map(({ id }, index) => [id, 910 + index]));
  await installFixedClock(
    page,
    vacancies.map(
      ({ id, number }) => [number, `V-0${fixed.get(id)!}`] as const,
    ),
    { wallClock: true },
  );
  await page.route(/\/routing-group$/, async (route) => {
    const response = await route.fetch();
    const group = (await response.json()) as RoutingGroup;
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    await route.fulfill({
      response,
      json: {
        ...group,
        items: group.items
          .filter((item) => item.vacancyId === id)
          .map((item) => ({ ...item, publicNo: fixed.get(id)! })),
      },
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function shoot(
  page: Page,
  info: TestInfo,
  series: number,
  role: string,
  state: string,
  id: string,
  prepare: () => Promise<void>,
) {
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, `/vacancies/${id}`);
    await expect(blockHeading(page)).toBeVisible();
    await prepare();
    await page.addStyleTag({
      content: '*{content-visibility:visible !important}',
    });
    if (!state.endsWith('draft'))
      await expect(page.getByText(/^Показано \d/)).toBeVisible();
    await expectNoWallClock(page);
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `${series}-${role}-vacancy-clone-suggestions-${state}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
    );
  });
}

const listed = (page: Page, count: number) => () =>
  expect(suggestions(page)).toHaveCount(count);
const emptied = (page: Page) => () =>
  expect(block(page).getByText(s.empty)).toBeVisible();

test.describe('Head Recruiter clone suggestion captures [VAC-05, D296, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('captures the draft, open, on hold and empty states', async ({
    page,
  }, info) => {
    const source = await createSource(world, TITLE);
    const bare = await createSource(world, TITLE);
    await people(source.id, HEAD);
    const draft = await cloneByApi(world, source.id);
    const open = await cloneByApi(world, source.id);
    const held = await cloneByApi(world, source.id);
    const empty = await cloneByApi(world, bare.id);
    for (const clone of [open, held, empty]) await publishByApi(clone.id);
    await putOnHold(held.id);
    await settleDates(world.vacancies);
    await freeze(page, [source, bare, draft, open, held, empty]);
    const role = 'head-recruiter';
    await shoot(page, info, 470, role, 'draft', draft.id, listed(page, 3));
    await shoot(page, info, 471, role, 'open', open.id, listed(page, 3));
    await shoot(page, info, 472, role, 'on-hold', held.id, listed(page, 3));
    await shoot(page, info, 473, role, 'empty', empty.id, emptied(page));
  });

  test('captures the owner choice and the 180-day warning', async ({
    page,
  }, info) => {
    const source = await createSource(world, TITLE);
    await people(source.id, HEAD);
    const owner = await cloneByApi(world, source.id);
    await publishByApi(owner.id);
    const warned = await cloneByApi(world, source.id);
    await publishByApi(warned.id);
    await assignTeamLead(warned.id, 'vasyl.tl@demo');
    await settleDates(world.vacancies);
    await freeze(page, [source, owner, warned]);
    const name = PEOPLE[0].name;
    await requireOwnerChoice(page);
    await shoot(
      page,
      info,
      474,
      'head-recruiter',
      'owner-choice',
      owner.id,
      async () => {
        await addButton(page, name).click();
        await expect(
          block(page).getByRole('radio', { name: 'Олена Мельник' }),
        ).toBeVisible();
      },
    );
    await page.unroute(/\/api\/v1\/applications$/);
    await page.route(/\/api\/v1\/applications$/, (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          status: 409,
          code: 'TL_REJECTED_RECENTLY',
          details: {
            pending: 'TL_REJECTED_RECENTLY',
            rejectedOn: '2026-11-12',
          },
        }),
      }),
    );
    await shoot(
      page,
      info,
      475,
      'head-recruiter',
      'warning',
      warned.id,
      async () => {
        await addButton(page, name).click();
        await expect(block(page).getByRole('alert')).toBeVisible();
      },
    );
  });
});

test.describe('Recruiter clone suggestion captures [VAC-05, D296, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('captures the draft, open, on hold and empty states', async ({
    page,
  }, info) => {
    const source = await createSource(world, TITLE, [RECRUITER]);
    const bare = await createSource(world, TITLE, [RECRUITER]);
    await people(source.id, RECRUITER);
    const draft = await cloneByApi(world, source.id, RECRUITER);
    const open = await cloneByApi(world, source.id);
    const held = await cloneByApi(world, source.id);
    const empty = await cloneByApi(world, bare.id);
    for (const clone of [open, held, empty]) {
      await publishByApi(clone.id);
      await assignRecruiter(clone.id, RECRUITER);
    }
    await putOnHold(held.id);
    await settleDates(world.vacancies);
    await freeze(page, [source, bare, draft, open, held, empty]);
    const role = 'recruiter';
    await shoot(page, info, 476, role, 'draft', draft.id, listed(page, 3));
    await shoot(page, info, 477, role, 'open', open.id, listed(page, 3));
    await shoot(page, info, 478, role, 'on-hold', held.id, listed(page, 3));
    await shoot(page, info, 479, role, 'empty', empty.id, emptied(page));
  });
});
