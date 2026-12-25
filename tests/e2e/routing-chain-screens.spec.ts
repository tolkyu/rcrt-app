import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import messages from '../../messages/uk.json' with { type: 'json' };
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  freezeWallClockValues,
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
  seedApplication,
  status,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const RECRUITER = 'recruiter1.gambling@demo';
const TARAS = 'taras.tl@demo';
const HANDOVER_WINDOW_MS = 6_000;
const NAMES = { from: 'Василь Мороз', to: 'Тарас Лисенко' };
const LONG_NAMES = {
  fromName: 'Олександра-Марія Вишневецька-Коваленко',
  toName: 'Костянтин Прохоренко-Задніпрянський',
};
const chainLine = (from: string, to: string) =>
  messages.applications.pipeline.chain
    .replace('{from}', from)
    .replace('{to}', to);

const seeded: Seeded[] = [];

test.beforeEach(() => {
  test.setTimeout(300_000);
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.splice(0)) await cleanup(item);
});

async function seedRouted(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  const first = await seedApplication(RECRUITER, name);
  seeded.push(first);
  await withOwner(
    (sql) => sql`
      update app.application set source_type = 'POSITION'
      where id = ${first.applicationId}`,
  );
  await advance(RECRUITER, first.applicationId, 'SUBMITTED_TO_TL');
  await declineAsTeamLead(first.applicationId);
  await new Promise((resolve) => setTimeout(resolve, HANDOVER_WINDOW_MS));
  const api = await as(RECRUITER);
  const handedOver = await api.post(
    `/api/v1/applications/${first.applicationId}/handover`,
    { headers: MUTATION_HEADERS, data: {} },
  );
  expect(handedOver.status(), await handedOver.text()).toBe(200);
  const card = (await (
    await api.get(`/api/v1/candidates/${first.candidateId}`)
  ).json()) as CandidateCard;
  await api.dispose();
  const next = card.applications.find((item) => item.chain);
  expect(next?.chain).toEqual({ fromName: NAMES.from, toName: NAMES.to });
  seeded.splice(seeded.indexOf(first), 1, {
    candidateId: first.candidateId,
    applicationId: next!.id,
  });
  return {
    name,
    candidateId: first.candidateId,
    oldId: first.applicationId,
    nextId: next!.id,
  };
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

test.describe('recruiter after a hand-over [ROUTE-03, D188]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('chain line on the new application and «передано» on the old one', async ({
    page,
  }, info) => {
    const item = await seedRouted(info, 'передана далі');
    await freezeGalleryClock(page, { wallClock: true });

    await take(
      page,
      info,
      '354-recruiter-candidate-passed-on',
      `/candidates/${item.candidateId}?app=${item.oldId}`,
      async () => {
        await expect(page.getByText(copy.status.passedOn)).toBeVisible();
        await expect(
          page
            .getByRole('combobox', {
              name: messages.candidates.card.application,
            })
            .locator(`option[value="${item.oldId}"]`),
        ).toContainText(messages.candidates.card.passedOn);
      },
    );

    await page.route(
      (url) => url.pathname === `/api/v1/candidates/${item.candidateId}`,
      async (route) => {
        const response = await route.fetch();
        const card = (await response.json()) as CandidateCard;
        await route.fulfill({
          response,
          body: freezeWallClockValues(
            JSON.stringify({
              ...card,
              applications: card.applications.map((application) =>
                application.chain
                  ? {
                      ...application,
                      chain: LONG_NAMES,
                      teamLeadName: LONG_NAMES.toName,
                    }
                  : application,
              ),
            }),
          ),
        });
      },
    );
    await take(
      page,
      info,
      '353-recruiter-candidate-chain',
      `/candidates/${item.candidateId}?app=${item.nextId}`,
      async () => {
        await expect(
          page.getByText(chainLine(LONG_NAMES.fromName, LONG_NAMES.toName)),
        ).toBeVisible();
        await expect(status(page)).toContainText(LONG_NAMES.toName);
      },
    );
  });
});

test.describe('next Team Lead after a hand-over [ROUTE-03, D188]', () => {
  test.use({ storageState: sessionFile(TARAS) });

  test('sees the two names and decides without the earlier reason', async ({
    page,
  }, info) => {
    const item = await seedRouted(info, 'наступному тімліду');
    await freezeGalleryClock(page, { wallClock: true });
    await take(
      page,
      info,
      '355-team-lead-candidate-chain',
      `/candidates/${item.candidateId}`,
      async () => {
        await expect(
          page.getByText(chainLine(NAMES.from, NAMES.to)),
        ).toBeVisible();
        await expect(button(page, copy.actions.accept)).toBeVisible();
        await expect(button(page, copy.actions.decline)).toBeVisible();
        await expect(page.getByText(copy.status.passedOn)).toHaveCount(0);
        await page
          .getByText(chainLine(NAMES.from, NAMES.to))
          .evaluate((node) => node.scrollIntoView({ block: 'center' }));
      },
      viewportOf(info) === 'mobile',
    );
  });
});
