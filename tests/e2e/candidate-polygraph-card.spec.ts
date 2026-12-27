import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { meSchema } from '../../lib/schemas/me';
import { polygraphReadSchema } from '../../lib/schemas/polygraph-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  candidateName,
  capture,
  cleanup,
  openCard,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const OWNER = 'recruiter1.gambling@demo';
const t = messages.applications.polygraph;
const panel = (page: Page) => page.getByRole('region', { name: t.title });
let seeded: Seeded | null = null;

test.beforeEach(() => {
  test.setTimeout(180_000);
});

test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function seedUnassigned(info: TestInfo) {
  const name = candidateName(info, 'картка поліграфа');
  seeded = await seedApplication(OWNER, name);
  await advance(OWNER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(seeded.applicationId, 'POLYGRAPH');
  await withOwner(
    (sql) => sql`
      insert into app.polygraph (application_id, attempt_no, status, created_at, updated_at)
      values (${seeded!.applicationId}, 1, 'UNASSIGNED',
        '2026-11-16T09:00:00.000Z', '2026-11-16T09:00:00.000Z')`,
  );
  return name;
}

async function readPolygraph(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph`,
  );
  expect(response.status()).toBe(200);
  return polygraphReadSchema.parse(await response.json());
}

async function captureUnassigned(
  page: Page,
  info: TestInfo,
  role: 'hr' | 'recruiter',
) {
  await capture(
    page,
    info,
    role,
    'polygraph-unassigned',
    seeded!,
    async () => {
      await expect(panel(page).getByRole('status')).toHaveText(
        t.states.UNASSIGNED,
      );
    },
    undefined,
    role === 'hr' ? '403' : '404',
  );
}

test.describe('HR polygraph card [POLY-01, POLY-04, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('reads and takes the unassigned attempt for scoped HR', async ({
    page,
  }, info) => {
    const name = await seedUnassigned(info);
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    const read = await readPolygraph(page);
    expect(read.latest).toMatchObject({
      state: 'UNASSIGNED',
      status: 'UNASSIGNED',
      attemptNo: 1,
    });
    expect(read.attempts).toHaveLength(1);
    expect(read.actions).toContain('TAKE');
    const identity = await page.request.get('/api/v1/me');
    expect(identity.status()).toBe(200);
    const { user } = meSchema.parse(await identity.json());
    await checkAccessibility(page, info);
    await captureUnassigned(page, info, 'hr');
    await openCard(page, seeded!, name);
    const take = panel(page)
      .getByRole('button', { name: t.take, exact: true })
      .filter({ visible: true });
    await expect(take).toBeEnabled();
    const assigned = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response
          .url()
          .endsWith(`/applications/${seeded!.applicationId}/polygraph/assign`),
    );
    await take.click();
    expect((await assigned).status()).toBe(200);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.ASSIGNED);
    const after = await readPolygraph(page);
    expect(after.latest?.status).toBe('ASSIGNED');
    expect(after.latest?.hrUserId).toBe(user.id);
    expect(after.latest?.hrName).toBe(user.fullName);
    expect(after.actions).not.toContain('TAKE');
    await expect(panel(page)).toContainText(user.fullName);
    await expect(
      panel(page).getByRole('button', { name: t.take, exact: true }),
    ).toHaveCount(0);
    await capture(
      page,
      info,
      'hr',
      'polygraph-assigned',
      seeded!,
      async () => {
        await expect(panel(page).getByRole('status')).toHaveText(
          t.states.ASSIGNED,
        );
        await expect(panel(page)).toContainText(user.fullName);
      },
      undefined,
      '403',
    );
  });
});

test.describe('Recruiter polygraph card [POLY-04, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(OWNER) });

  test('shows the neutral state without protected attempt fields', async ({
    page,
  }, info) => {
    const name = await seedUnassigned(info);
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    const read = await readPolygraph(page);
    expect(read.latest?.state).toBe('UNASSIGNED');
    expect(read.actions).toEqual([]);
    expect(read).not.toHaveProperty('attempts');
    for (const key of [
      'id',
      'attemptNo',
      'status',
      'hrUserId',
      'reviewComment',
      'noShowComment',
      'revisions',
      'result',
    ])
      expect(read.latest).not.toHaveProperty(key);
    await expect(panel(page).getByRole('button')).toHaveCount(0);
    await expect(panel(page).getByRole('link')).toHaveCount(0);
    await captureUnassigned(page, info, 'recruiter');
  });
});
