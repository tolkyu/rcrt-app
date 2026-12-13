import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateListQuerySchema,
  type CandidatePage,
} from '../../lib/schemas/candidate';
import type { RequestContext } from '../../server/context/request-context';
import { NotFoundError } from '../../server/http/errors';
import {
  DEMO_CANDIDATES,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { demoId, seedDemo } from '../../server/db/seed/index';
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { createApplication } from '../../server/services/application-create';
import { listCandidatePage } from '../../server/services/candidate';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const context = candidateContextFactory(() => db.runtime);
const userId = (email: string) => demoId(`user:${email}`);
const keyOf = new Map(
  DEMO_CANDIDATES.map((c) => [demoCandidateId(c.key), c.key]),
);
const keys = (page: CandidatePage) =>
  page.items.map((item) => keyOf.get(item.id) ?? item.id).sort();
const list = (ctx: RequestContext, query: Record<string, unknown> = {}) =>
  listCandidatePage(ctx, candidateListQuerySchema.parse(query));
const pool = async (email: string) =>
  keys(await list(context(email), { poolOnly: true }));
const markedAsPool = async (email: string) => {
  const page = await list(context(email));
  return keys({
    ...page,
    items: page.items.filter((item) => item.status === 'POOL'),
  });
};
const rowOf = async (email: string, candidateId: string) =>
  (await list(context(email))).items.find((item) => item.id === candidateId);

const KATERYNA = demoCandidateId('pool-kateryna');
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await db.admin`update app.app_user set activated_at = now() where is_active`;
}, 120_000);
afterAll(() => db.drop());

describe('talent pool filter by role [CAND-03-2, ADR-021 decision 10]', () => {
  it.each(['admin@demo', HEAD, REC1, REC2, 'recruiter.crypto@demo'])(
    '%s: «Лише резерв» is exactly the candidates the list marks «Резерв»',
    async (email) => {
      const page = await list(context(email), { poolOnly: true });
      expect(keys(page)).toEqual(await markedAsPool(email));
      expect(page.items.length).toBeGreaterThan(0);
      for (const item of page.items) {
        expect(item.status).toBe('POOL');
        expect(item.applications).toEqual([]);
      }
    },
  );

  it('a Recruiter gets only the pool candidates he sources or owns, never another recruiter’s', async () => {
    const rec1 = await pool(REC1);
    const rec2 = await pool(REC2);
    expect(rec1).toContain('pool-kateryna');
    expect(rec1).not.toContain('pool-vladyslav');
    expect(rec2).toContain('pool-vladyslav');
    expect(rec2).not.toContain('pool-kateryna');
    expect(rec1.filter((key) => rec2.includes(key))).toEqual([]);
  });

  it('a Head Recruiter gets the pool of his vertical only; Admin gets every vertical', async () => {
    const head = await pool(HEAD);
    const admin = await pool('admin@demo');
    expect(head).toEqual(expect.arrayContaining(await pool(REC1)));
    expect(head).toEqual(expect.arrayContaining(await pool(REC2)));
    expect(head).not.toContain('crypto-pool');
    expect(admin).toEqual(expect.arrayContaining(head));
    expect(admin).toContain('crypto-pool');
  });

  it('a Recruiter of another vertical never reaches a Гемблінг pool candidate', async () => {
    const crypto = await pool('recruiter.crypto@demo');
    expect(crypto).toContain('crypto-pool');
    expect(crypto).not.toContain('pool-kateryna');
    expect(crypto).not.toContain('pool-vladyslav');
  });

  it.each([
    ['affiliate-withdrawn', 'WITHDRAWN'],
    ['rejected', 'REJECTED'],
    ['denys-hryhorenko', 'PROBATION_FAILED'],
  ])(
    'a candidate whose last application ended %s stays in the pool [D160]',
    async (key, stage) => {
      const [ended] =
        await db.admin`select stage from app.application where candidate_id = ${demoCandidateId(key)} and deleted_at is null order by created_at desc limit 1`;
      expect(ended?.stage).toBe(stage);
      expect(await pool('admin@demo')).toContain(key);
    },
  );

  it('a hired candidate with a passed probation is not reserve [D160]', async () => {
    const olha = demoCandidateId('olha-kovalchuk');
    const [ended] =
      await db.admin`select stage from app.application where candidate_id = ${olha} and deleted_at is null order by created_at desc limit 1`;
    expect(ended?.stage).toBe('PROBATION_PASSED');
    for (const email of ['admin@demo', HEAD, REC1]) {
      expect(await pool(email), email).not.toContain('olha-kovalchuk');
      expect(await markedAsPool(email), email).not.toContain('olha-kovalchuk');
    }
    expect((await rowOf(REC1, olha))?.status).toBe('ACTIVE');
  });

  it.each(['head.hr@demo', 'hr@demo', 'vasyl.tl@demo', 'taras.tl@demo'])(
    '%s: the filter is refused with the exact field error',
    async (email) => {
      await expect(
        list(context(email), { poolOnly: true }),
      ).rejects.toMatchObject({
        name: 'ValidationError',
        errors: [{ path: 'poolOnly', code: 'not_available' }],
      });
    },
  );

  it('Finance gets 404 for the list, with or without the filter', async () => {
    await expect(
      list(context('finance@demo'), { poolOnly: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(list(context('finance@demo'))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('talent pool follows applications [CAND-03-2, CAND-03-1, CAND-03-4]', () => {
  const vacancy = demoVacancyId('taras-facebook');
  const endOpenApplications = () =>
    db.admin`update app.application set stage = 'WITHDRAWN', closed_at = now() where candidate_id = ${KATERYNA} and deleted_at is null and closed_at is null`;
  const addKateryna = () =>
    createApplication(
      context(HEAD),
      { candidateId: KATERYNA, vacancyId: vacancy },
      randomUUID(),
    );

  it('adding the candidate to a vacancy removes her from the pool; ending the application returns her', async () => {
    const before = await pool(REC1);
    expect(before).toContain('pool-kateryna');
    const created = await addKateryna();
    try {
      expect(await pool(REC1)).not.toContain('pool-kateryna');
      expect(await pool('admin@demo')).not.toContain('pool-kateryna');
      expect((await rowOf(REC1, KATERYNA))?.status).toBe('ACTIVE');

      await db.admin`update app.application set stage = 'WITHDRAWN', closed_at = now(), version = version + 1 where id = ${created.id}`;
      expect(await pool(REC1)).toEqual(before);
      expect((await rowOf(REC1, KATERYNA))?.status).toBe('POOL');
    } finally {
      await endOpenApplications();
    }
  });

  it('only the latest application decides after a passed probation: a newer ended one returns the candidate to the pool, deleting it removes her again [D160]', async () => {
    const olha = demoCandidateId('olha-kovalchuk');
    const created = await createApplication(
      context(HEAD),
      { candidateId: olha, vacancyId: vacancy },
      randomUUID(),
    );
    try {
      expect(await pool(REC1)).not.toContain('olha-kovalchuk');
      expect((await rowOf(REC1, olha))?.status).toBe('ACTIVE');

      await db.admin`update app.application set stage = 'WITHDRAWN', closed_at = now(), version = version + 1 where id = ${created.id}`;
      expect(await pool(REC1)).toContain('olha-kovalchuk');
      expect((await rowOf(REC1, olha))?.status).toBe('POOL');

      await db.admin`update app.application set deleted_at = now(), deleted_by = ${userId(HEAD)}, delete_reason = 'Тест' where id = ${created.id}`;
      expect(await pool(REC1)).not.toContain('olha-kovalchuk');
      expect((await rowOf(REC1, olha))?.status).toBe('ACTIVE');
    } finally {
      await db.admin`update app.application set deleted_at = coalesce(deleted_at, now()), deleted_by = ${userId(HEAD)}, delete_reason = 'Тест' where id = ${created.id}`;
    }
  });

  it('a soft-deleted application no longer keeps a candidate out of the pool', async () => {
    const created = await addKateryna();
    try {
      expect(await pool(REC1)).not.toContain('pool-kateryna');
      await db.admin`update app.application set deleted_at = now(), deleted_by = ${userId(HEAD)}, delete_reason = 'Тест' where id = ${created.id}`;
      expect(await pool(REC1)).toContain('pool-kateryna');
    } finally {
      await endOpenApplications();
    }
  });
});

describe('talent pool and a deactivated owner [CAND-03-2, D142]', () => {
  const setActive = (active: boolean) =>
    db.admin`update app.app_user set is_active = ${active}, deactivated_at = ${active ? null : new Date()} where id = ${userId(REC2)}`;

  it('Head Recruiter and Admin still list the pool candidate, with an inactive owner', async () => {
    await setActive(false);
    try {
      for (const email of [HEAD, 'admin@demo']) {
        const page = await list(context(email), { poolOnly: true });
        const row = page.items.find(
          (item) => item.id === demoCandidateId('pool-vladyslav'),
        );
        expect(row?.owner, email).toMatchObject({
          id: userId(REC2),
          isActive: false,
        });
      }
      expect(await pool(REC1)).not.toContain('pool-vladyslav');
    } finally {
      await setActive(true);
    }
  });
});

describe('talent pool paging [CAND-03-2, CAND-04]', () => {
  const TIED = new Date('2026-11-14T09:00:00.000Z');
  let extra: string;
  const head = () =>
    context(HEAD, { roles: [{ role: 'HEAD_RECRUITER', verticalId: extra }] });

  beforeAll(async () => {
    const [created] =
      await db.admin`insert into app.vertical (name) values ('Резерв') returning id`;
    extra = created!.id as string;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      select ${extra}, 'Резервіст ' || n, 'резервіст ' || n, ${userId(REC1)}, ${userId(REC1)}, ${TIED},
        case when n <= 70 then ${TIED}::timestamptz else ${TIED}::timestamptz + (n - 70) * interval '1 second' end, 'OTHER'
      from generate_series(1, 120) as n`;
  });

  it('walks 120 pool rows in three pages with no duplicate and no gap', async () => {
    const expected =
      await db.admin`select id from app.candidate where vertical_id = ${extra} order by last_activity_at desc, id desc`;
    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await list(head(), {
        poolOnly: true,
        ...(cursor ? { cursor } : {}),
      });
      sizes.push(page.items.length);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(sizes).toEqual([50, 50, 20]);
    expect(seen).toEqual(expected.map((row) => row.id));
  });

  it('a pool cursor does not widen another Recruiter’s scope', async () => {
    const first = await list(head(), { poolOnly: true });
    const other = await list(context(REC2), {
      poolOnly: true,
      cursor: first.nextCursor!,
    });
    expect(other.items.map((item) => item.id)).toEqual(
      expect.not.arrayContaining(first.items.map((item) => item.id)),
    );
    expect(keys(other).some((key) => key.startsWith('Резервіст'))).toBe(false);
  });
});
