import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { RoutingOptions } from '../../lib/schemas/routing';
import messages from '../../messages/uk.json' with { type: 'json' };
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  viewportOf,
} from './screens';
import {
  advance,
  as,
  button,
  candidateName,
  cleanup,
  copy,
  declineAsTeamLead,
  dialogOf,
  seedApplication,
  status,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const HANDOVER_WINDOW_MS = 6_000;
const offerCopy = copy.offer;

type RoutingOptionItem = RoutingOptions['items'][number];

const seeded: Seeded[] = [];

test.beforeEach(() => {
  test.setTimeout(300_000);
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.splice(0)) await cleanup(item);
});

async function seedOffer(
  info: TestInfo,
  label: string,
  offer: 'SUGGEST' | 'PICK' | 'PICK_HEAD',
) {
  const name = candidateName(info, label);
  const item = await seedApplication(RECRUITER, name);
  seeded.push(item);
  await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
  await declineAsTeamLead(item.applicationId);
  await new Promise((resolve) => setTimeout(resolve, HANDOVER_WINDOW_MS));
  const api = await as(RECRUITER);
  const handedOver = await api.post(
    `/api/v1/applications/${item.applicationId}/handover`,
    { headers: MUTATION_HEADERS, data: {} },
  );
  expect(handedOver.status(), await handedOver.text()).toBe(200);
  await api.dispose();
  if (offer !== 'SUGGEST')
    await withOwner(
      (sql) => sql`
        update app.application set handover_offer = ${offer}
        where id = ${item.applicationId}`,
    );
  return { ...item, name };
}

const block = (page: Page) => page.locator('[data-routing-offer]');
const cardPath = (item: Seeded) => `/candidates/${item.candidateId}`;

const row = (
  n: number,
  teamLeadName: string,
  priority: number | null,
): RoutingOptionItem => ({
  vacancyId: `22222222-0000-4000-8000-${String(n).padStart(12, '0')}`,
  publicNo: n,
  title: 'Медіабаєр — Facebook',
  teamLeadName,
  priority,
  skip: null,
  rejectedOn: null,
});

async function serveOptions(
  page: Page,
  item: Seeded,
  offer: RoutingOptions['offer'],
  items: RoutingOptionItem[],
  owner: RoutingOptions['owner'] = null,
) {
  await page.route(
    `**/api/v1/applications/${item.applicationId}/routing-options`,
    (route) =>
      route.fulfill({
        json: { offer, version: 1, items, owner } satisfies RoutingOptions,
      }),
  );
}

async function take(
  page: Page,
  info: TestInfo,
  file: string,
  path: string,
  ready: () => Promise<void>,
  deviceViewport = false,
) {
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, path);
    await ready();
    await expectNoWallClock(page);
    await expectCvSettled(page);
    await captureScreen(
      page,
      info,
      `${file}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      { deviceViewport },
    );
  });
}

const centred = (page: Page) =>
  block(page).evaluate((node) => node.scrollIntoView({ block: 'center' }));

test.describe('recruiter [ROUTE-08, D215]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('sees the suggestion and sends the candidate on', async ({
    page,
  }, info) => {
    const item = await seedOffer(info, 'пропозиція', 'SUGGEST');
    await openHydrated(page, cardPath(item));
    await expect(block(page)).toContainText(offerCopy.suggest);
    await expect(block(page)).toContainText('Тарас Лисенко');
    const sent = page.waitForResponse((response) =>
      response.url().endsWith(`/${item.applicationId}/route-next`),
    );
    await block(page)
      .getByRole('button', { name: offerCopy.send, exact: true })
      .click();
    const response = await sent;
    expect(response.status(), await response.text()).toBe(200);
    const { id } = (await response.json()) as { id: string };
    seeded.splice(0, 1, { candidateId: item.candidateId, applicationId: id });
    await expect(block(page)).toHaveCount(0);
    await expect(status(page)).toContainText('Тарас Лисенко');
    await expect(page.locator('[data-pipeline-status]')).toBeFocused();
  });

  test('screens: suggestion and the switched-off pick', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    const suggested = await seedOffer(info, 'знімок пропозиції', 'SUGGEST');
    await serveOptions(page, suggested, 'SUGGEST', [
      row(12, 'Тарас Лисенко', 1),
    ]);
    await take(
      page,
      info,
      '356-recruiter-candidate-offer-suggest',
      cardPath(suggested),
      async () => {
        await expect(block(page)).toContainText('Тарас Лисенко');
        await centred(page);
      },
      viewportOf(info) === 'mobile',
    );
    const picked = await seedOffer(info, 'знімок вибору', 'PICK');
    await take(
      page,
      info,
      '357-recruiter-candidate-offer-pick',
      cardPath(picked),
      async () => {
        await expect(block(page)).toContainText(offerCopy.switchedOff);
        await centred(page);
      },
      viewportOf(info) === 'mobile',
    );
  });
});

test.describe('head recruiter [ROUTE-09, D217, D219]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  const open = async (page: Page) => {
    await block(page)
      .getByRole('button', { name: offerCopy.send, exact: true })
      .click();
    await expect(dialogOf(page)).toContainText(offerCopy.choose);
  };

  test('chooses the Team Lead in the dialog', async ({ page }, info) => {
    const item = await seedOffer(info, 'вибір керівника', 'PICK_HEAD');
    await openHydrated(page, cardPath(item));
    await expect(block(page)).not.toContainText(offerCopy.switchedOff);
    await open(page);
    const confirm = dialogOf(page).getByRole('button', {
      name: offerCopy.send,
      exact: true,
    });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(button(page, offerCopy.send)).toBeFocused();
    await open(page);
    await dialogOf(page)
      .getByRole('radio', { name: /Тарас Лисенко/ })
      .first()
      .click();
    const sent = page.waitForResponse((response) =>
      response.url().endsWith(`/${item.applicationId}/route-next`),
    );
    await confirm.click();
    const response = await sent;
    expect(response.status(), await response.text()).toBe(200);
    const { id } = (await response.json()) as { id: string };
    seeded.splice(0, 1, { candidateId: item.candidateId, applicationId: id });
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.locator('[data-pipeline-status]')).toBeFocused();
  });

  test('screens: pick dialog, owner step and empty', async ({ page }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    const item = await seedOffer(info, 'знімок діалогу', 'PICK_HEAD');
    const rows = [row(7, 'Василь Мороз', 0), row(12, 'Тарас Лисенко', null)];
    const dialogShot = (file: string, prepare: () => Promise<void>) =>
      take(
        page,
        info,
        file,
        cardPath(item),
        async () => {
          await open(page);
          await prepare();
        },
        true,
      );
    await serveOptions(page, item, 'PICK_HEAD', rows);
    await dialogShot('358-head-recruiter-candidate-pick', async () => {
      await expect(dialogOf(page)).toContainText(offerCopy.noPriority);
    });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await serveOptions(page, item, 'PICK_HEAD', rows, {
      defaultOwnerId: null,
      items: [
        {
          id: '33333333-0000-4000-8000-000000000001',
          fullName: 'Ірина Мельник',
        },
        {
          id: '33333333-0000-4000-8000-000000000002',
          fullName: 'Олена Коваль',
        },
      ],
    });
    await dialogShot('359-head-recruiter-candidate-pick-owner', async () => {
      await dialogOf(page)
        .getByRole('radio', { name: /Тарас Лисенко/ })
        .click();
      await dialogOf(page)
        .getByRole('button', { name: offerCopy.send, exact: true })
        .click();
      await expect(dialogOf(page)).toContainText('Ірина Мельник');
    });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await serveOptions(page, item, 'PICK_HEAD', []);
    await dialogShot('360-head-recruiter-candidate-pick-empty', async () => {
      await expect(dialogOf(page)).toContainText(
        messages.applications.routing.noVacancy,
      );
    });
  });
});
