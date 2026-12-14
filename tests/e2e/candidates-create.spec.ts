import { randomUUID } from 'node:crypto';
import {
  expect,
  request as apiRequests,
  test,
  type Locator,
  type Page,
  type Request,
  type TestInfo,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { removeCandidates } from '../support/candidate-db';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
} from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { problemFulfill } from '../support/problem';
import { chooseOption } from '../support/select';
import { toastWith } from '../support/toast';
import { captureScreen, viewportOf } from './screens';

const t = messages.candidates;
const f = t.form;
const NEW_PAGE = '/candidates/new';
const CREATE_API = /\/api\/v1\/candidates$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,64}$/;
const domain = () => `e2e-${viewportOf(test.info())}.example`;
const address = (local: string) => `${local}@${domain()}`;

const field = (page: Page, label: string) =>
  page.getByRole('textbox', { name: new RegExp(`^${label}`) });
const nameBox = (page: Page) => field(page, f.fullName);
const submit = (page: Page) =>
  page.getByRole('button', { name: t.create.submit, exact: true });
const createdStep = (page: Page) =>
  page.getByRole('heading', { level: 1, name: t.create.created });

const posts = (page: Page) => {
  const seen: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && CREATE_API.test(request.url()))
      seen.push(request);
  });
  return seen;
};

const open = async (page: Page) => {
  await openHydrated(page, NEW_PAGE);
  await expect(
    page.getByRole('heading', { level: 1, name: t.create.title }),
  ).toBeVisible();
};

const shot = (page: Page, testInfo: TestInfo, name: string, theme = 'light') =>
  captureScreen(
    page,
    testInfo,
    `${name}-${viewportOf(testInfo)}-${theme}.png`,
    'phase-2',
  );

const shotBothThemes = async (page: Page, testInfo: TestInfo, name: string) => {
  await shot(page, testInfo, name);
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkAccessibility(page, testInfo);
  await shot(page, testInfo, name, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
};

const expectTouchTarget = async (testInfo: TestInfo, link: Locator) => {
  if (viewportOf(testInfo) !== 'mobile') return;
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
};

async function createByApi(body: {
  fullName: string;
  email: string;
  currentTitle?: string;
  currentCompany?: string;
}) {
  const api = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('recruiter1.gambling@demo'),
  });
  try {
    const me = await api.get('/api/v1/me');
    const { grants } = (await me.json()) as {
      grants: { permission: string; verticalIds: string[] }[];
    };
    const verticalId = grants.find(
      (grant) => grant.permission === 'candidate.create',
    )!.verticalIds[0];
    const response = await api.post('/api/v1/candidates', {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: { verticalId, ...body },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  } finally {
    await api.dispose();
  }
}

test.beforeEach(async () => {
  await removeCandidates(domain());
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeCandidates(domain());
});

test.describe('recruiter1 adds a candidate [STORY-CAND-01-1]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('from the list: required fields first, then one create and the card', async ({
    page,
  }, testInfo) => {
    const sent = posts(page);
    await openHydrated(page, '/candidates');
    await page.getByRole('link', { name: t.actions.create }).click();
    await expect(page).toHaveURL(NEW_PAGE);
    await expect(
      page.getByRole('combobox', { name: new RegExp(`^${f.vertical}`) }),
    ).toBeDisabled();
    await expect(page.getByText(f.sourcer)).toHaveCount(0);
    await expect(
      page.getByRole('combobox', { name: new RegExp(`^${f.vertical}`) }),
    ).toHaveAccessibleDescription(f.verticalSingle);
    await expect(submit(page)).toBeVisible();
    await checkAccessibility(page, testInfo);
    await shot(page, testInfo, '97-recruiter-candidate-create-empty');
    if (viewportOf(testInfo) === 'desktop') {
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot(page, testInfo, '97-recruiter-candidate-create-empty', 'dark');
      await page.emulateMedia({ colorScheme: 'light' });
    }

    await submit(page).click();
    await expect(nameBox(page)).toBeFocused();
    await expect(nameBox(page)).toHaveAttribute('aria-invalid', 'true');
    await field(page, f.email).fill('не-пошта');
    await field(page, f.phone).fill('12');
    await submit(page).click();
    await expect(page.getByText(f.errors.invalidEmail).first()).toBeVisible();
    await expect(page.getByText(f.errors.invalidPhone).first()).toBeVisible();
    expect(sent).toHaveLength(0);
    await checkAccessibility(page, testInfo);
    for (const name of [f.fullName, f.email, f.phone])
      await expectTouchTarget(
        testInfo,
        page.getByRole('link', { name, exact: true }),
      );
    await shotBothThemes(
      page,
      testInfo,
      '98-recruiter-candidate-create-errors',
    );

    const fullName = 'Олена Тимошенко';
    await nameBox(page).fill(fullName);
    await field(page, f.email).fill(address('olena'));
    await field(page, f.phone).fill('');
    await field(page, f.tags).fill('Facebook, iGaming');
    await page.getByRole('checkbox', { name: f.consent }).check();
    await field(page, f.portfolio).press('Enter');
    await field(page, f.location).press('Enter');
    expect(sent).toHaveLength(0);
    await field(page, f.location).press('Control+Enter');
    await field(page, f.location).press('Control+Enter');
    await expect(createdStep(page)).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: fullName }),
    ).toBeFocused();
    await expect(page.getByText(t.create.subtitle)).toHaveCount(0);
    await expect(toastWith(page, t.create.created)).toHaveCount(0);
    expect(sent).toHaveLength(1);
    expect(await sent[0]!.headerValue('idempotency-key')).toMatch(
      IDEMPOTENCY_KEY,
    );
    await checkAccessibility(page, testInfo);
    await shotBothThemes(page, testInfo, '99-recruiter-candidate-created');

    await page.getByRole('link', { name: t.create.keepInPool }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: fullName }),
    ).toBeVisible();
  });

  test('leaving a changed form asks first and keeps the input on «stay»', async ({
    page,
  }) => {
    await open(page);
    await nameBox(page).fill('Чернетка Кандидата');
    await page.getByRole('link', { name: f.leave }).click();
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText(messages.common.leaveTitle);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(nameBox(page)).toHaveValue('Чернетка Кандидата');
    await page.getByRole('link', { name: f.leave }).click();
    await question
      .getByRole('button', { name: messages.common.leaveConfirm })
      .click();
    await expect(page).toHaveURL('/candidates');
  });

  test('an exact duplicate the caller can read is named with a link [STORY-CAND-02-1]', async ({
    page,
  }, testInfo) => {
    const email = address('visible');
    const id = await createByApi({ fullName: 'Ірина Савченко', email });
    const sent = posts(page);
    await open(page);
    await nameBox(page).fill('Зовсім Інша Людина');
    await field(page, f.email).fill(email.toUpperCase());
    await submit(page).click();
    const alert = page.getByRole('alert').filter({ hasText: t.dedupe.visible });
    await expect(alert).toBeVisible();
    await expect(
      alert.getByRole('link', { name: t.dedupe.open }),
    ).toHaveAttribute('href', `/candidates/${id}`);
    await expectTouchTarget(
      testInfo,
      alert.getByRole('link', { name: t.dedupe.open }),
    );
    await checkAccessibility(page, testInfo);
    await shotBothThemes(
      page,
      testInfo,
      '105-recruiter-candidate-create-visible-duplicate',
    );
    await expect(createdStep(page)).toHaveCount(0);
    expect(sent).toHaveLength(1);
    await expect(field(page, f.email)).toHaveValue(email.toUpperCase());
  });

  test('a possible duplicate asks, and «anyway» creates one [STORY-CAND-02-2]', async ({
    page,
  }, testInfo) => {
    const fullName = 'Марія Тимошенко';
    await createByApi({
      fullName,
      email: address('mariia'),
      currentTitle: 'Медіабаєр',
      currentCompany: 'Traffic Lab',
    });
    const sent = posts(page);
    await open(page);
    await nameBox(page).fill(fullName);
    await field(page, f.email).fill(`mariia@second.${domain()}`);
    await submit(page).click();
    const panel = page.getByRole('region', { name: t.dedupe.possible });
    await expect(panel).toBeFocused();
    await expect(panel.getByText(fullName)).toBeVisible();
    expect(sent).toHaveLength(0);
    await checkAccessibility(page, testInfo);
    await expectTouchTarget(testInfo, panel.getByRole('link'));
    await shotBothThemes(
      page,
      testInfo,
      '100-recruiter-candidate-create-possible',
    );
    await panel.getByRole('button', { name: t.dedupe.createAnyway }).click();
    await expect(createdStep(page)).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('shows the submitting state and confirms after the user left', async ({
    page,
  }, testInfo) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(CREATE_API, async (route) => {
      await held;
      await route.fallback();
    });
    await open(page);
    await nameBox(page).fill('Андрій Коваль');
    await field(page, f.email).fill(address('andrii'));
    await submit(page).click();
    await expect(submit(page)).toHaveAttribute('aria-busy', 'true');
    await expect(submit(page).locator('svg')).toBeVisible();
    await shot(page, testInfo, '106-recruiter-candidate-create-submitting');
    await page.getByRole('link', { name: f.leave }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: messages.common.leaveConfirm })
      .click();
    await expect(page).toHaveURL('/candidates');
    answer();
    await expect(toastWith(page, t.create.created)).toBeVisible();
    await expect(toastWith(page, t.create.created)).toContainText(
      'Андрій Коваль',
    );
    await expect(page).toHaveURL('/candidates');
  });

  test('refusals keep the input; a lost network retries with the same key', async ({
    page,
  }) => {
    const sent = posts(page);
    const answers = [
      () => problemFulfill(429, 'RATE_LIMITED'),
      () => problemFulfill(500, 'INTERNAL'),
      () =>
        problemFulfill(400, 'VALIDATION_FAILED', [
          { path: 'body.location', code: 'invalid_chars' },
        ]),
      null,
    ];
    await page.route(CREATE_API, async (route) => {
      const answer = answers.shift();
      if (answer === undefined) await route.fallback();
      else if (answer === null) await route.abort('connectionfailed');
      else await route.fulfill(await answer());
    });
    await open(page);
    const fullName = 'Наталія Бойко';
    await nameBox(page).fill(fullName);
    await field(page, f.email).fill(address('network'));
    await field(page, f.location).fill('Київ');

    await submit(page).click();
    await expect(toastWith(page, f.toast.rateLimited)).toBeVisible();
    await submit(page).click();
    await expect(toastWith(page, f.toast.failed)).toBeVisible();
    await submit(page).click();
    await expect(field(page, f.location)).toBeFocused();
    await expect(page.getByText(f.errors.invalidChars).first()).toBeVisible();
    await expect(nameBox(page)).toHaveValue(fullName);
    await field(page, f.location).fill('Львів');
    await submit(page).click();
    const offline = toastWith(page, f.toast.noConnection);
    await expect(offline).toBeVisible();
    await offline.getByRole('button', { name: f.toast.retry }).click();
    await expect(createdStep(page)).toBeVisible();
    expect(sent).toHaveLength(5);
    const keys = await Promise.all(
      sent.map((request) => request.headerValue('idempotency-key')),
    );
    expect(keys[4]).toBe(keys[3]);
    expect(keys[3]).not.toBe(keys[2]);
  });

  test('a chunk that cannot load sends nothing and keeps the input', async ({
    page,
  }) => {
    const sent = posts(page);
    await open(page);
    await page.waitForLoadState('networkidle');
    const chunks = '**/_next/static/chunks/**';
    await page.route(chunks, (route) => route.abort('connectionfailed'));
    await nameBox(page).fill('Оксана Мороз');
    await field(page, f.email).fill(address('chunk'));
    await submit(page).click();
    const offline = toastWith(page, f.toast.noConnection);
    const fallback = page.getByText(f.toast.noConnection);
    await expect(offline.or(fallback).first()).toBeVisible();
    expect(sent).toHaveLength(0);
    await expect(nameBox(page)).toHaveValue('Оксана Мороз');
    await page.unroute(chunks);
    await submit(page).click();
    await expect(createdStep(page)).toBeVisible();
    expect(sent).toHaveLength(1);
  });
});

test.describe('recruiter2 meets another owner’s candidate [STORY-CAND-02-1]', () => {
  test.use({ storageState: sessionFile('recruiter2.gambling@demo') });

  test('gets the neutral refusal with no name, link or field', async ({
    page,
  }, testInfo) => {
    const email = address('hidden');
    await createByApi({ fullName: 'Прихований Кандидат', email });
    await open(page);
    await nameBox(page).fill('Нова Людина');
    await field(page, f.email).fill(email);
    await submit(page).click();
    const alert = page.getByRole('alert').filter({ hasText: t.dedupe.hidden });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('link')).toHaveCount(0);
    await expect(page.getByText('Прихований Кандидат')).toHaveCount(0);
    await checkAccessibility(page, testInfo);
    await shotBothThemes(
      page,
      testInfo,
      '101-recruiter-candidate-create-hidden-duplicate',
    );
  });
});

test.describe('admin picks who found the candidate [D140, D51]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('the sourcer is required and the create succeeds with it', async ({
    page,
  }, testInfo) => {
    await open(page);
    await nameBox(page).fill('Андрій Поліщук');
    await field(page, f.email).fill(address('admin-picks'));
    const vertical = page.getByRole('combobox', {
      name: new RegExp(`^${f.vertical}`),
    });
    await chooseOption(page, vertical, 'Гемблінг');
    await submit(page).click();
    const sourcer = page.getByRole('combobox', {
      name: new RegExp(`^${f.sourcer}`),
    });
    await expect(sourcer).toBeFocused();
    await expect(page.getByText(f.errors.sourcerRequired)).toBeVisible();
    await shot(page, testInfo, '102-admin-candidate-create-sourcer');
    await sourcer.click();
    await page.getByRole('option').first().click();
    await submit(page).click();
    await expect(createdStep(page)).toBeVisible();
  });
});

for (const user of ['vasyl.tl@demo', 'head.hr@demo', 'hr@demo'] as const) {
  test.describe(`${user} may not create [STORY-CAND-01-1]`, () => {
    test.use({ storageState: sessionFile(user) });

    test('sees no entry and gets 404 on the route', async ({ page }) => {
      await openHydrated(page, '/candidates');
      await expect(
        page.getByRole('heading', { level: 1, name: t.list.title }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: t.actions.create }),
      ).toHaveCount(0);
      const response = await page.goto(NEW_PAGE);
      expect(response?.status()).toBe(404);
    });
  });
}

test.describe('finance@demo may not create', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('gets 404 on the route', async ({ page }) => {
    const response = await page.goto(NEW_PAGE);
    expect(response?.status()).toBe(404);
  });
});
