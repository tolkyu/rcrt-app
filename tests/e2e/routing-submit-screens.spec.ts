import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  freezeWallClockValues,
  viewportOf,
} from './screens';
import {
  as,
  bumpVersion,
  candidateName,
  cleanup,
  copy,
  seedApplication,
  status,
  VACANCY,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  openPoolPicker,
  POOL_CANDIDATE,
  showSeededPoolOnly,
} from './support/vacancy-pool';

const RECRUITER = 'recruiter1.gambling@demo';
const POSITION = 'Медіабаєр — Facebook';
const s = messages.applications.submitPosition;
const routing = messages.applications.routing;
const add = messages.applications.add;
const action = messages.candidates.actions;

const seeded: Seeded[] = [];

test.use({ storageState: sessionFile(RECRUITER) });
test.beforeEach(() => {
  test.setTimeout(300_000);
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.splice(0)) {
    const api = await as(RECRUITER);
    const card = (await (
      await api.get(`/api/v1/candidates/${item.candidateId}`)
    ).json()) as CandidateCard;
    await api.dispose();
    for (const application of card.applications)
      await cleanup({
        candidateId: item.candidateId,
        applicationId: application.id,
      }).catch((error: unknown) => {
        if (application === card.applications.at(-1)) throw error;
      });
  }
});

const freezeServerRender = (page: Page) =>
  page.route(
    (url) => url.pathname.startsWith('/candidates/'),
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: freezeWallClockValues(await response.text()),
      });
    },
  );

async function take(page: Page, info: TestInfo, file: string) {
  const theme = await page.evaluate(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  await expectNoWallClock(page);
  await captureScreen(
    page,
    info,
    `${file}-${viewportOf(info)}-${theme}.png`,
    'phase-3',
    { deviceViewport: true },
  );
}

async function openCard(page: Page, candidateId: string) {
  await freezeServerRender(page);
  await openHydrated(page, `/candidates/${candidateId}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectCvSettled(page);
}

const headerAction = async (page: Page, name: string, info: TestInfo) => {
  if (viewportOf(info) === 'mobile') {
    await page.getByRole('button', { name: action.more }).first().click();
    return page.getByRole('menuitem', { name });
  }
  return page.getByRole('button', { name, exact: true });
};

async function openSubmit(page: Page, info: TestInfo) {
  await (await headerAction(page, action.submitToPosition, info)).click();
  return page.getByRole('dialog', { name: s.title });
}

async function choosePosition(page: Page) {
  const dialog = page.getByRole('dialog', { name: s.title });
  await dialog.getByRole('combobox', { name: s.position }).click();
  await page.getByRole('option', { name: POSITION, exact: true }).click();
}

const refuse = (page: Page, code: string, details: object = {}) =>
  page.route(/\/api\/v1\/applications\/submit-to-position$/, (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code, errors: [], details }),
    }),
  );

async function seedCandidate(info: TestInfo, label: string) {
  await resetRateLimits();
  const item = await seedApplication(RECRUITER, candidateName(info, label));
  seeded.push(item);
  return item;
}

test('submits a candidate to a position [ROUTE-02, D216, SHOT-01..03]', async ({
  page,
}, info) => {
  const item = await seedCandidate(info, 'подати на посаду');
  await bumpVersion(RECRUITER, item.applicationId);
  await freezeGalleryClock(page, { wallClock: true });

  await forEachTheme(page, async () => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await openCard(page, item.candidateId);
    const entry = await headerAction(page, action.submitToPosition, info);
    await expect(entry).toBeVisible();
    await take(page, info, '362-recruiter-candidate-submit-entry');
    await entry.click();
    const dialog = page.getByRole('dialog', { name: s.title });
    await expect(
      dialog.getByRole('combobox', { name: s.position }),
    ).toBeFocused();
    await choosePosition(page);
    await expect(dialog.getByText('тімлід: Василь Мороз')).toBeVisible();
    await take(page, info, '363-recruiter-submit-preview');

    await refuse(page, 'TL_REJECTED_RECENTLY', {
      pending: 'TL_REJECTED_RECENTLY,ACTIVE_IN_OTHER_GROUP',
      rejectedOn: '2026-10-02',
    });
    const confirm = dialog.getByRole('button', { name: s.title });
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText(
      routing.activeElsewhere,
    );
    await take(page, info, '364-recruiter-submit-warnings');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await refuse(page, 'ROUTING_CHOICE_CHANGED');
    await confirm.click();
    await expect(dialog.getByText(routing.choiceChanged)).toBeVisible();
    await take(page, info, '366-recruiter-submit-choice-changed');

    await page.route(/\/applications\/routing-preview\?/, (route) =>
      route.fulfill({ json: { choice: null, warnings: [] } }),
    );
    await openCard(page, item.candidateId);
    await openSubmit(page, info);
    await choosePosition(page);
    await expect(dialog.getByText(routing.noVacancy)).toBeVisible();
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await take(page, info, '365-recruiter-submit-no-vacancy');
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openCard(page, item.candidateId);
  const dialog = await openSubmit(page, info);
  await choosePosition(page);
  await expect(dialog.getByText('тімлід: Василь Мороз')).toBeVisible();
  await dialog.getByRole('button', { name: s.title }).click();
  await expect(dialog).toHaveCount(0);
  await expect(status(page)).toContainText(copy.status.new);
  await expect(page.locator('[data-pipeline-status]')).toBeFocused();
});

test('asks to confirm work on another position in «Додати до вакансії» [D216, SHOT-01..03]', async ({
  page,
}, info) => {
  const item = await seedCandidate(info, 'в роботі на іншу');
  await freezeGalleryClock(page, { wallClock: true });
  const api = await as(RECRUITER);
  const list = (await (
    await api.get('/api/v1/vacancies?status=OPEN&limit=100')
  ).json()) as {
    items: { id: string; number: string; title: string }[];
  };
  await api.dispose();
  const other = list.items.find(
    (vacancy) => vacancy.id === demoVacancyId('recruiter-initiated-creative'),
  )!;
  const row = () =>
    page.getByRole('button', {
      name: add.addLabel
        .replace('{number}', other.number)
        .replace('{title}', other.title),
    });

  await forEachTheme(page, async () => {
    await openCard(page, item.candidateId);
    await (await headerAction(page, action.addToVacancy, info)).click();
    const dialog = page.getByRole('dialog', { name: add.title });
    await dialog.getByRole('searchbox').fill(other.number);
    await expect(
      dialog.getByRole('button', { name: add.addLabel.split('{number}')[0] }),
    ).toHaveCount(1);
    await row().click();
    await expect(dialog.getByRole('alert')).toContainText(
      routing.activeElsewhere,
    );
    await take(page, info, '367-recruiter-add-to-vacancy-warning');
  });
  await row().click();
  await expect(page.getByRole('dialog', { name: add.title })).toHaveCount(0);
});

test('shows the warning in «Запропонувати з резерву» [D216, SHOT-01..03]', async ({
  page,
}, info) => {
  await freezeGalleryClock(page, { wallClock: true });
  await showSeededPoolOnly(page);
  await page.route(/\/api\/v1\/applications$/, (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        code: 'TL_REJECTED_RECENTLY',
        errors: [],
        details: {
          pending: 'TL_REJECTED_RECENTLY',
          rejectedOn: '2026-10-02',
        },
      }),
    }),
  );
  await forEachTheme(page, async () => {
    await openHydrated(page, `/vacancies/${VACANCY}`);
    const dialog = await openPoolPicker(page);
    await dialog
      .getByRole('button', {
        name: messages.vacancies.pool.addLabel.replace(
          '{name}',
          POOL_CANDIDATE.name,
        ),
      })
      .click();
    await expect(dialog.getByRole('alert')).toContainText('02.10.2026');
    await take(page, info, '373-recruiter-vacancy-pool-warning');
  });
});
