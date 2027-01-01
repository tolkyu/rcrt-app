import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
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
  openCardOf,
  publishByApi,
  putOnHold,
  removeWorld,
  s,
  suggestions,
} from './support/clone-suggestions';
import { settleRendering } from './screens';
import { candidateName } from './support/pipeline';
import { openPoolPicker } from './support/vacancy-pool';

const stages = messages.candidates.stages;
const candidatesCopy = messages.vacancies.candidates;
const pool = messages.vacancies.pool;
const world = emptyWorld();

test.beforeEach(() => test.setTimeout(240_000));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await removeWorld(world);
});

const titleOf = (info: TestInfo, label: string) =>
  `Пропозиції ${label} ${info.project.name}`;

const newRow = (page: Page, name: string) =>
  page
    .getByRole('list', { name: candidatesCopy.listLabel })
    .getByRole('listitem')
    .filter({ hasText: name });

async function expectFits(page: Page, width: number, name: string) {
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width, height: viewport.height });
  await expect(addButton(page, name)).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  const button = (await addButton(page, name).boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(button.x).toBeGreaterThanOrEqual(0);
  expect(button.x + button.width).toBeLessThanOrEqual(width);
  await page.setViewportSize(viewport);
}

test.describe('clone suggestions: Head Recruiter [STORY-VAC-05-1, 05-3, 05-4, VAC-05, D296]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('clones, previews the draft, publishes, adds from the row and from the pool, then shows the empty state', async ({
    page,
    isMobile,
  }, info) => {
    const source = await createSource(world, titleOf(info, 'повний шлях'));
    const first = await addRejected(world, source.id, {
      name: candidateName(info, 'перша пропозиція'),
      closedAt: '2026-11-10T22:30:00.000Z',
    });
    const second = await addRejected(world, source.id, {
      name: `${candidateName(info, 'друга пропозиція')} Христофоровський-Задніпрянський`,
      formerEmployee: true,
      title: 'Старший медіабаєр напрямку Facebook та Instagram',
      closedAt: '2026-11-05T09:00:00.000Z',
    });

    await openCardOf(page, source.id);
    await expect(blockHeading(page)).toHaveCount(0);
    await page
      .getByRole('button', {
        name: messages.vacancies.clone.action,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname.startsWith('/vacancies/') &&
        !url.pathname.endsWith(source.id),
    );
    const cloneId = new URL(page.url()).pathname.split('/').at(-1)!;
    world.vacancies.push(cloneId);

    await expect(blockHeading(page)).toBeVisible();
    await expect(block(page)).toContainText(
      s.description.replace('{number}', source.number),
    );
    await expect(suggestions(page)).toHaveCount(2);
    await expect(suggestions(page).nth(0)).toContainText(first.name);
    await expect(suggestions(page).nth(0)).toContainText(
      s.rejectedOn.replace('{date}', '11.11.2026'),
    );
    await expect(suggestions(page).nth(1)).toContainText(
      messages.candidates.card.formerEmployee,
    );
    await expect(block(page).getByRole('checkbox')).toHaveCount(0);

    let posted = 0;
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        request.url().endsWith('/api/v1/applications')
      )
        posted += 1;
    });
    const off = addButton(page, first.name);
    await expect(off).toHaveAttribute('aria-disabled', 'true');
    await expect(off).toHaveAccessibleDescription(s.draft);
    await off.focus();
    await page.keyboard.press('Enter');
    await off.click({ force: true });
    if (isMobile)
      await expect(
        suggestions(page).nth(0).getByText(s.draft, { exact: true }),
      ).toBeVisible();
    else {
      await off.hover();
      await expect(page.getByRole('tooltip')).toHaveText(s.draft);
    }
    expect(posted).toBe(0);
    await checkAccessibility(page, info);
    await expectFits(page, 390, second.name);
    await expectFits(page, 320, second.name);

    await page
      .getByRole('button', {
        name: messages.vacancies.draft.actions.publish,
        exact: true,
      })
      .click();
    await expect(addButton(page, first.name)).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expectFits(page, 320, second.name);
    await expect(
      page
        .locator('[data-slot="toast"]')
        .filter({ hasText: messages.vacancies.draft.actions.toast.published }),
    ).toBeVisible();
    await settleRendering(page);
    await checkAccessibility(page, info);

    await addButton(page, first.name).click();
    await expect(
      page
        .locator('[data-slot="toast"]')
        .filter({ hasText: s.added.replace('{name}', first.name) }),
    ).toBeVisible();
    await expect(suggestions(page)).toHaveCount(1);
    await expect(suggestions(page).filter({ hasText: first.name })).toHaveCount(
      0,
    );
    await expect(blockHeading(page)).toBeFocused();
    expect(posted).toBe(1);
    await expect(newRow(page, first.name)).toContainText(stages.NEW);
    await expect(
      page
        .getByRole('list', { name: candidatesCopy.funnelLabel })
        .getByRole('listitem')
        .first(),
    ).toContainText('1');

    const dialog = await openPoolPicker(page);
    await dialog
      .getByRole('searchbox', { name: pool.searchLabel })
      .fill(second.name);
    await dialog
      .getByRole('button', {
        name: pool.addLabel.replace('{name}', second.name),
      })
      .click();
    await expect(
      dialog.getByRole('button', {
        name: pool.addLabel.replace('{name}', second.name),
      }),
    ).toHaveCount(0);
    await expect(
      dialog
        .locator('[data-slot="dialog-footer"]')
        .getByRole('button', { name: messages.common.close, exact: true }),
    ).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(newRow(page, second.name)).toContainText(stages.NEW);
    await expect(suggestions(page)).toHaveCount(0);
    await expect(block(page).getByText(s.empty)).toBeVisible();
    await settleRendering(page);
    await checkAccessibility(page, info);

    await page.reload();
    await expect(block(page).getByText(s.empty)).toBeVisible();
    await expect(newRow(page, first.name)).toContainText(stages.NEW);
  });

  test('keeps the list and turns «Додати» off with the reason on hold', async ({
    page,
  }, info) => {
    const source = await createSource(world, titleOf(info, 'пауза'));
    const person = await addRejected(world, source.id, {
      name: candidateName(info, 'пауза'),
    });
    const clone = await cloneByApi(world, source.id);
    await publishByApi(clone.id);
    await putOnHold(clone.id);
    await openCardOf(page, clone.id);
    await expect(addButton(page, person.name)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(addButton(page, person.name)).toHaveAccessibleDescription(
      s.onHold,
    );
    await checkAccessibility(page, info);
  });
});

test.describe('clone suggestions: Recruiter [STORY-VAC-05-1, 05-3, §2.3]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('sees and adds own candidates only', async ({ page }, info) => {
    const source = await createSource(world, titleOf(info, 'рекрутер'), [
      'recruiter1.gambling@demo',
      'recruiter2.gambling@demo',
    ]);
    const own = await addRejected(world, source.id, {
      name: candidateName(info, 'свій кандидат'),
      owner: 'recruiter1.gambling@demo',
    });
    const foreign = await addRejected(world, source.id, {
      name: candidateName(info, 'чужий кандидат'),
      owner: 'recruiter2.gambling@demo',
    });
    const clone = await cloneByApi(world, source.id);
    await publishByApi(clone.id);
    await assignRecruiter(clone.id, 'recruiter1.gambling@demo');

    await openCardOf(page, clone.id);
    await expect(suggestions(page)).toHaveCount(1);
    await expect(suggestions(page)).toContainText(own.name);
    await expect(page.getByText(foreign.name)).toHaveCount(0);
    const list = await page.request.get(
      `/api/v1/vacancies/${clone.id}/clone-suggestions`,
    );
    expect(list.status()).toBe(200);
    expect(await list.text()).not.toContain(foreign.id);
    await checkAccessibility(page, info);
    await addButton(page, own.name).click();
    await expect(block(page).getByText(s.empty)).toBeVisible();
    await expect(blockHeading(page)).toBeFocused();
    await expect(newRow(page, own.name)).toContainText(stages.NEW);
  });
});

test.describe('clone suggestions: Team Lead [STORY-VAC-05-1, §2.3]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('has no block on the own clone and the API refuses', async ({
    page,
  }, info) => {
    const source = await createSource(world, titleOf(info, 'тімлід'));
    const person = await addRejected(world, source.id, {
      name: candidateName(info, 'тімлід'),
    });
    const clone = await cloneByApi(world, source.id);
    await publishByApi(clone.id);
    await assignTeamLead(clone.id, 'vasyl.tl@demo');

    await openCardOf(page, clone.id);
    await expect(
      page.getByRole('heading', { level: 2, name: candidatesCopy.title }),
    ).toBeVisible();
    await expect(blockHeading(page)).toHaveCount(0);
    await expect(page.getByText(person.name)).toHaveCount(0);
    const list = await page.request.get(
      `/api/v1/vacancies/${clone.id}/clone-suggestions`,
    );
    expect(list.status()).toBe(403);
  });
});
