import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import { ForbiddenError } from '../../server/http/errors';
import {
  findEligibleSourcers,
  isEligibleSourcerRow,
} from '../../server/repositories/sourcer-eligibility';
import {
  getCandidateCreateOptions,
  getCandidateForEdit,
} from '../../server/services/candidate-form';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const VISIBLE = [
  { id: G, name: 'Гемблінг' },
  { id: C, name: 'Крипто' },
];
const context = candidateContextFactory(() => db.runtime);
const userId = (email: string) => demoId(`user:${email}`);

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await db.admin`update app.app_user set activated_at = created_at where is_active`;
}, 120_000);
afterAll(() => db.drop());

describe('the sourcer picker predicate [CAND-01, D140]', () => {
  it('answers in SQL exactly what the row predicate answers for create', async () => {
    const owner = drizzle(db.admin, { schema });
    const activatedAt = new Date('2026-12-01T00:00:00Z');
    const cases = (
      ['RECRUITER', 'HEAD_RECRUITER', 'HEAD_HR', 'HR', 'TEAM_LEAD'] as const
    ).flatMap((role) =>
      [true, false].flatMap((isActive) =>
        [activatedAt, null].map((activated) => ({
          id: randomUUID(),
          role,
          isActive,
          activatedAt: activated,
        })),
      ),
    );
    for (const item of cases) {
      await owner.insert(schema.appUser).values({
        id: item.id,
        email: `${item.id}@fixture.test`,
        fullName: `Тест ${item.id}`,
        isActive: item.isActive,
        activatedAt: item.activatedAt,
        deactivatedAt: item.isActive ? null : activatedAt,
      });
      await owner
        .insert(schema.userRole)
        .values({ userId: item.id, role: item.role, verticalId: G });
    }
    const ids = new Set(
      (
        await findEligibleSourcers(
          drizzle(db.runtime, { schema }),
          [G],
          randomUUID(),
        )
      ).map((row) => row.id),
    );
    for (const item of cases)
      expect(ids.has(item.id), JSON.stringify(item)).toBe(
        isEligibleSourcerRow(item, item),
      );
  });
});

describe('the create form options [CAND-01, D84]', () => {
  it.each([
    'recruiter1.gambling@demo',
    'head.recruiter.gambling@demo',
  ] as const)(
    'gives %s the own vertical and no sourcer picker',
    async (who) => {
      await expect(
        getCandidateCreateOptions(context(who), VISIBLE),
      ).resolves.toEqual({ verticals: [VISIBLE[0]], sourcers: null });
    },
  );

  it('gives an Admin every vertical with its sourcers, without the Admin', async () => {
    const options = await getCandidateCreateOptions(
      context('admin@demo'),
      VISIBLE,
    );
    expect(options.verticals).toEqual(VISIBLE);
    const gambling = options.sourcers![G]!.map((user) => user.id);
    expect(gambling).toContain(userId('recruiter1.gambling@demo'));
    expect(gambling).toContain(userId('head.recruiter.gambling@demo'));
    expect(gambling).not.toContain(userId('admin@demo'));
    expect(gambling).not.toContain(userId('recruiter.crypto@demo'));
    expect(options.sourcers![C]!.map((user) => user.id)).toContain(
      userId('recruiter.crypto@demo'),
    );
  });

  it.each([
    'head.hr@demo',
    'hr@demo',
    'vasyl.tl@demo',
    'finance@demo',
  ] as const)('refuses %s', async (who) => {
    await expect(
      getCandidateCreateOptions(context(who), VISIBLE),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('the edit read [CAND-01, D159]', () => {
  const own = demoCandidateId('ihor-bondarenko');

  it.each([
    'recruiter1.gambling@demo',
    'head.recruiter.gambling@demo',
    'admin@demo',
  ] as const)('gives %s the stored profile', async (who) => {
    await expect(getCandidateForEdit(context(who), own)).resolves.toMatchObject(
      {
        id: own,
        fullName: 'Ігор Бондаренко',
        verticalId: G,
        version: expect.any(Number),
        expectedSalary: { amountMinor: '300000', currency: 'USD' },
      },
    );
  });

  it.each([
    'recruiter2.gambling@demo',
    'recruiter.crypto@demo',
    'head.hr@demo',
    'hr@demo',
    'vasyl.tl@demo',
    'finance@demo',
  ] as const)('gives %s nothing', async (who) => {
    await expect(getCandidateForEdit(context(who), own)).resolves.toBeNull();
  });

  it('gives nothing for an unknown or malformed id', async () => {
    for (const id of [randomUUID(), 'not-a-uuid'])
      await expect(
        getCandidateForEdit(context('admin@demo'), id),
      ).resolves.toBeNull();
  });
});
