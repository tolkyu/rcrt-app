import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  expect,
  test as base,
  type Locator,
  type Page,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { removeSeededDraft, seedDraft } from '../support/vacancy-draft-db';
import { withOwner } from '../support/vacancy-request-db';
import { addTeamFixture, type TeamFixture } from '../support/vacancy-team-db';
import { chooseOption } from '../support/select';
import { textDoc } from './support/vacancy-content';
import { detailOf, header } from './support/vacancy-team';

const AUTHOR = 'recruiter2.gambling@demo';
const test = base.extend<{
  draft: Pick<TeamFixture, 'id' | 'title'>;
  published: TeamFixture;
}>({
  draft: async ({ page }, run) => {
    const title = `E2E-HYDRATION-${randomUUID()}`;
    const id = await seedDraft({ author: AUTHOR, title });
    try {
      await withOwner(
        (sql) => sql`
        update app.vacancy
        set description_doc = ${sql.json(textDoc('Збережений опис'))}
        where id = ${id} and title = ${title}`,
      );
      await run({ id, title });
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await removeSeededDraft(id, title);
    }
  },
  published: async ({ page }, run) => {
    const fixture = await addTeamFixture({
      title: `E2E-HYDRATION-${randomUUID()}`,
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
      recruiters: [AUTHOR],
    });
    try {
      await run(fixture);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await removeSeededDraft(fixture.id, fixture.title);
    }
  },
});
test.use({ storageState: sessionFile(AUTHOR) });

const markers = {
  conditions: ['vacancy-form-salary-hint'],
  urgency: ['urgency:', 'toast.failedDescription', 'vacancies.urgency'],
  draft: [
    'draftErrors.positionRequired',
    'draft.actions.publish',
    'publishRef',
  ],
  status: ['h-11 max-md:basis-full', 'vacancies.statusMenu'],
  content: ['captureReadiness:', 'requirementsDoc:!1'],
  candidates: ['tabWithCount', 'emptyClosedDescription'],
};

async function holdChunk(page: Page, keys: string[]) {
  const directory = join(process.cwd(), '.next/static/chunks');
  const names = (await readdir(directory)).filter((name) =>
    name.endsWith('.js'),
  );
  const matches = (
    await Promise.all(
      names.map(async (name) => ({
        name,
        source: await readFile(join(directory, name), 'utf8'),
      })),
    )
  ).filter(({ source }) => keys.every((key) => source.includes(key)));
  expect(matches, 'exactly one built runtime chunk must match').toHaveLength(1);
  const chunk = matches[0];
  if (!chunk) throw new Error('Missing hydration test runtime chunk');
  let held = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/_next/static/chunks/${chunk.name}`, async (route) => {
    const response = await route.fetch();
    held = true;
    await gate;
    await route.fulfill({ response });
  });
  return { release, waiting: () => expect.poll(() => held).toBe(true) };
}

async function stableBox(region: Locator) {
  const box = await region.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error('Missing hydration test region');
  return box;
}

function countWrites(page: Page, method: 'POST' | 'PUT', path: string) {
  let count = 0;
  page.on('request', (request) => {
    if (request.method() === method && request.url().endsWith(path)) count += 1;
  });
  return () => count;
}

for (const route of ['create', 'draft'] as const) {
  test(`${route} conditions have no dead inputs while their chunk is held`, async ({
    page,
    draft,
  }) => {
    const held = await holdChunk(page, markers.conditions);
    try {
      await page.goto(
        route === 'create' ? '/vacancies/new' : `/vacancies/${draft.id}/edit`,
        { waitUntil: 'commit' },
      );
      await held.waiting();
      const group = page.getByRole('region', {
        name: messages.vacancyForm.conditions,
        exact: true,
      });
      await expect(group).toBeVisible();
      await expect(group.locator('input,button,select')).toHaveCount(0);
      const before = await stableBox(group);
      held.release();
      const location = page.locator('#vacancy-form-location');
      await location.fill('Львів');
      const select = page.locator('#vacancy-form-seniority');
      await chooseOption(page, select, 'Мідл');
      await expect(location).toHaveValue('Львів');
      await expect(select).toContainText('Мідл');
      expect(
        Math.abs((await stableBox(group)).height - before.height),
      ).toBeLessThanOrEqual(1);
      await location.focus();
      await page.keyboard.press('Tab');
      await expect(page.locator('#vacancy-form-salary-min')).toBeFocused();
    } finally {
      held.release();
    }
  });
}

test('draft header exposes Publish only when a single press can publish', async ({
  page,
  draft,
}) => {
  const held = await holdChunk(page, markers.draft);
  try {
    await page.goto(`/vacancies/${draft.id}`, { waitUntil: 'commit' });
    await held.waiting();
    await expect(
      page.getByRole('heading', { level: 1, name: draft.title }),
    ).toBeVisible();
    const publish = header(page).getByRole('button', {
      name: messages.vacancies.draft.actions.publish,
      exact: true,
    });
    await expect(publish).toHaveCount(0);
    held.release();
    const writes = countWrites(
      page,
      'POST',
      `/api/v1/vacancies/${draft.id}/publish`,
    );
    const response = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/api/v1/vacancies/${draft.id}/publish`),
    );
    await publish.click();
    expect((await response).status()).toBe(200);
    expect((await detailOf(page.request, draft.id)).status).toBe('OPEN');
    expect(writes()).toBe(1);
  } finally {
    held.release();
  }
});

test('nonempty draft has no dead Clear button while outer content is held', async ({
  page,
  draft,
}) => {
  const held = await holdChunk(page, markers.content);
  try {
    await page.goto(`/vacancies/${draft.id}/edit`, { waitUntil: 'commit' });
    await held.waiting();
    const group = page.getByRole('region', {
      name: messages.vacancyForm.content,
      exact: true,
    });
    await expect(group).toBeVisible();
    await expect(
      group.getByRole('button', {
        name: messages.vacancies.contentEdit.clear,
        exact: true,
      }),
    ).toHaveCount(0);
    held.release();
    const field = group
      .locator('[data-slot="form-field"]')
      .filter({ has: page.locator('#vacancy-content-description') })
      .locator('..');
    await expect(page.locator('#vacancy-content-description')).toHaveAttribute(
      'contenteditable',
      'true',
    );
    await field
      .getByRole('button', {
        name: messages.vacancies.contentEdit.clear,
        exact: true,
      })
      .click();
    await expect(page.locator('#vacancy-content-description')).toBeHidden();
    await field
      .getByRole('button', {
        name: messages.vacancies.contentEdit.undoClear,
        exact: true,
      })
      .click();
    await expect(page.locator('#vacancy-content-description')).toHaveText(
      'Збережений опис',
    );
  } finally {
    held.release();
  }
});

test.describe('published vacancy', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });
  test('urgency cannot display an unsaved change while its chunk is held', async ({
    page,
    published,
  }) => {
    const held = await holdChunk(page, markers.urgency);
    try {
      await page.goto(`/vacancies/${published.id}`, { waitUntil: 'commit' });
      await held.waiting();
      const section = page.getByRole('region', {
        name: messages.vacancies.urgency.title,
        exact: true,
      });
      await expect(section).toBeVisible();
      await expect(section.getByRole('radio')).toHaveCount(0);
      const before = await stableBox(section);
      held.release();
      const urgent = section.getByRole('radio', {
        name: messages.vacancies.urgency.URGENT,
        exact: true,
      });
      const writes = countWrites(
        page,
        'PUT',
        `/api/v1/vacancies/${published.id}/urgency`,
      );
      const response = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().endsWith(`/api/v1/vacancies/${published.id}/urgency`),
      );
      await section
        .getByText(messages.vacancies.urgency.URGENT, { exact: true })
        .click();
      expect((await response).status()).toBe(200);
      await expect(urgent).toBeChecked();
      expect((await detailOf(page.request, published.id)).priority).toBe(
        'URGENT',
      );
      expect(writes()).toBe(1);
      expect(
        Math.abs((await stableBox(section)).height - before.height),
      ).toBeLessThanOrEqual(1);
    } finally {
      held.release();
    }
  });

  test('status header exposes Hold only when one press can save it', async ({
    page,
    published,
  }) => {
    const held = await holdChunk(page, markers.status);
    try {
      await page.goto(`/vacancies/${published.id}`, { waitUntil: 'commit' });
      await held.waiting();
      await expect(
        page.getByRole('heading', { level: 1, name: published.title }),
      ).toBeVisible();
      const hold = header(page).getByRole('button', {
        name: messages.vacancies.statusMenu.hold,
        exact: true,
      });
      await expect(hold).toHaveCount(0);
      held.release();
      const writes = countWrites(
        page,
        'PUT',
        `/api/v1/vacancies/${published.id}/status`,
      );
      const response = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().endsWith(`/api/v1/vacancies/${published.id}/status`),
      );
      await hold.click();
      expect((await response).status()).toBe(200);
      expect((await detailOf(page.request, published.id)).status).toBe(
        'ON_HOLD',
      );
      expect(writes()).toBe(1);
    } finally {
      held.release();
    }
  });

  test('candidate controls stay disabled until their section can act on a press', async ({
    page,
    published,
  }) => {
    const held = await holdChunk(page, markers.candidates);
    try {
      await page.goto(`/vacancies/${published.id}`, { waitUntil: 'commit' });
      await held.waiting();
      const section = page.getByRole('region', {
        name: messages.vacancies.candidates.title,
        exact: true,
      });
      const closed = section.getByRole('radio', {
        name: new RegExp(`^${messages.vacancies.candidates.tabClosed}`),
      });
      const propose = section.getByRole('button', {
        name: messages.vacancies.actions.proposeFromPool,
        exact: true,
      });
      await expect(
        page.locator('fieldset[data-hydration-gate]').first(),
      ).toHaveJSProperty('disabled', false);
      await expect(closed).toBeDisabled();
      await expect(propose).toBeDisabled();
      held.release();
      await closed.click();
      await expect(page).toHaveURL(/applications=closed/);
      await propose.click();
      await expect(
        page.getByRole('dialog', {
          name: messages.vacancies.pool.title,
          exact: true,
        }),
      ).toBeVisible();
    } finally {
      held.release();
    }
  });
});
