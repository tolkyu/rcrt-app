import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  globalSearchBodySchema,
  type GlobalSearchResult,
} from '../../lib/schemas/global-search';
import type { RequestContext } from '../../server/context/request-context';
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
import { searchEverywhere } from '../../server/services/global-search';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const context = candidateContextFactory(() => db.runtime);
const userId = (email: string) => demoId(`user:${email}`);
const keyOf = new Map(
  DEMO_CANDIDATES.map((c) => [demoCandidateId(c.key), c.key]),
);
const find = (ctx: RequestContext, q: string) =>
  searchEverywhere(ctx, globalSearchBodySchema.parse({ q }));
const candidateKeys = (result: GlobalSearchResult) =>
  result.candidates.map(({ id }) => keyOf.get(id) ?? id);
const vacancyIds = (result: GlobalSearchResult) =>
  result.vacancies.map(({ id }) => id);

const ADMIN = 'admin@demo';
const HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const TL = 'vasyl.tl@demo';

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

describe('Ctrl+K candidates [STORY-UI-03-1, D143]', () => {
  it('finds a candidate by a name fragment with only the fields the palette shows', async () => {
    const result = await find(context(ADMIN), 'бондар');
    expect(candidateKeys(result)).toEqual(['ihor-bondarenko']);
    expect(Object.keys(result.candidates[0]!).sort()).toEqual([
      'currentCompany',
      'currentTitle',
      'fullName',
      'id',
    ]);
    expect(result.vacancies).toEqual([]);
  });

  it('matches an apostrophe and letter case the way the list does', async () => {
    expect(candidateKeys(await find(context(ADMIN), 'МАР’ЯНА'))).toContain(
      'transferred',
    );
    expect(candidateKeys(await find(context(ADMIN), "мар'яна"))).toContain(
      'transferred',
    );
  });

  it('keeps every answer inside the viewer’s scope', async () => {
    expect(candidateKeys(await find(context(REC1), 'гончар'))).toEqual([]);
    expect(candidateKeys(await find(context(REC2), 'гончар'))).toEqual([
      'pool-vladyslav',
    ]);
    expect(candidateKeys(await find(context(HEAD), 'гончар'))).toEqual([
      'pool-vladyslav',
    ]);
    expect(
      candidateKeys(await find(context('recruiter.crypto@demo'), 'гончар')),
    ).toEqual([]);
  });

  it('never returns a deleted candidate', async () => {
    expect(candidateKeys(await find(context(ADMIN), 'коваль'))).not.toContain(
      'deleted',
    );
    const [row] =
      await db.admin`select deleted_at from app.candidate where id = ${demoCandidateId('deleted')}`;
    expect(row?.deleted_at).not.toBeNull();
  });

  it('shows a Team Lead only the candidates submitted to him', async () => {
    expect(candidateKeys(await find(context(TL), 'бондар'))).toEqual([
      'ihor-bondarenko',
    ]);
    expect(candidateKeys(await find(context(TL), 'мельник'))).toEqual([]);
  });
});

describe('Ctrl+K contact fields [D20, D143]', () => {
  let phone = '';
  let emailLocal = '';
  beforeAll(async () => {
    const [row] =
      await db.admin`select phone_e164, email_normalized from app.candidate where id = ${demoCandidateId('ihor-bondarenko')}`;
    phone = String(row!.phone_e164);
    emailLocal = String(row!.email_normalized).split('@')[0]!;
  });

  it('finds a candidate by phone and by email only with the contacts right', async () => {
    for (const email of [ADMIN, HEAD, 'hr@demo'])
      expect(candidateKeys(await find(context(email), phone)), email).toContain(
        'ihor-bondarenko',
      );
    expect(candidateKeys(await find(context(ADMIN), emailLocal))).toContain(
      'ihor-bondarenko',
    );
  });

  it('a phone typed by a Team Lead is an empty 200, with no error', async () => {
    expect(await find(context(TL), phone)).toEqual({
      candidates: [],
      vacancies: [],
    });
    expect(candidateKeys(await find(context(TL), emailLocal))).toEqual([]);
  });

  it('HR matches a phone only inside his own scope', async () => {
    const [outside] =
      await db.admin`select phone_e164 from app.candidate where id = ${demoCandidateId('pool-vladyslav')}`;
    const hr = context('hr@demo');
    expect(candidateKeys(await find(hr, phone))).toContain('ihor-bondarenko');
    expect(candidateKeys(await find(hr, String(outside!.phone_e164)))).toEqual(
      [],
    );
    expect(
      candidateKeys(await find(context(HEAD), String(outside!.phone_e164))),
    ).toEqual(['pool-vladyslav']);
  });
});

describe('Ctrl+K minimums and denial [D143, D41]', () => {
  it.each(['', 'аб', '  ab ', '1234', '+38 (0'])(
    'refuses %j as too short with the exact code',
    async (q) => {
      await expect(find(context(ADMIN), q)).rejects.toMatchObject({
        name: 'ValidationError',
        code: 'SEARCH_QUERY_TOO_SHORT',
      });
    },
  );

  it('accepts three letters and five phone digits', async () => {
    await expect(find(context(ADMIN), 'абв')).resolves.toBeDefined();
    await expect(find(context(ADMIN), '12345')).resolves.toBeDefined();
  });

  it('Finance gets 404 and Admin without TOTP gets MFA_REQUIRED', async () => {
    await expect(find(context('finance@demo'), 'бондар')).rejects.toMatchObject(
      { name: 'NotFoundError' },
    );
    await expect(
      find(context(ADMIN, { aal: 'aal1' }), 'бондар'),
    ).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
  });

  it('rejects a NUL byte and an over-long text at the schema', () => {
    expect(globalSearchBodySchema.safeParse({ q: 'аб\u0000в' }).success).toBe(
      false,
    );
    expect(
      globalSearchBodySchema.safeParse({ q: 'а'.repeat(101) }).success,
    ).toBe(false);
    expect(
      globalSearchBodySchema.safeParse({ q: 'абв', mode: 'LIST' }).success,
    ).toBe(false);
  });

  it('counts every search against the per-user limit of 120 a minute, then answers 429', async () => {
    const ctx = context('hr@demo');
    for (let i = 0; i < 120; i += 1) await find(ctx, 'Ігор');
    await expect(find(ctx, 'Ігор')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  }, 120_000);
});

describe('Ctrl+K vacancies [D81]', () => {
  it('finds a vacancy by title and by its V-number inside the scope', async () => {
    const byTitle = await find(context(ADMIN), 'медіабаєр');
    expect(vacancyIds(byTitle)).toContain(
      demoVacancyId('vasyl-facebook-senior'),
    );
    const [row] =
      await db.admin`select public_no::text as no from app.vacancy where id = ${demoVacancyId('vasyl-facebook-senior')}`;
    const number = `V-${String(row!.no).padStart(4, '0')}`;
    const byNumber = await find(context(ADMIN), number);
    expect(byNumber.vacancies[0]).toMatchObject({
      id: demoVacancyId('vasyl-facebook-senior'),
      number,
      status: 'OPEN',
    });
    expect(byNumber.candidates).toEqual([]);
  });

  it('shows a Team Lead only his vacancies', async () => {
    const result = await find(context(TL), 'медіабаєр');
    expect(vacancyIds(result)).toContain(
      demoVacancyId('vasyl-facebook-senior'),
    );
    expect(vacancyIds(result)).not.toContain(demoVacancyId('taras-facebook'));
  });

  it('never shows a vacancy of another vertical to a Recruiter of this one', async () => {
    const result = await find(context('recruiter.crypto@demo'), 'трейдер');
    expect(vacancyIds(result)).toContain(demoVacancyId('crypto-trader-open'));
    expect(
      vacancyIds(await find(context('recruiter.crypto@demo'), 'медіабаєр')),
    ).toEqual([]);
  });

  it('does not match a phone-like query against vacancy titles', async () => {
    expect((await find(context(ADMIN), '12345')).vacancies).toEqual([]);
  });
});

describe('Ctrl+K bounds and order [ADR-021 decision 14]', () => {
  const TIED = new Date('2026-11-14T09:00:00.000Z');
  let extra: string;
  const scoped = () =>
    context(HEAD, { roles: [{ role: 'HEAD_RECRUITER', verticalId: extra }] });

  beforeAll(async () => {
    const [created] =
      await db.admin`insert into app.vertical (name) values ('Пошук') returning id`;
    extra = created!.id as string;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      select ${extra}, 'Тестовий ' || n, 'тестовий ' || n, ${userId(REC1)}, ${userId(REC1)}, ${TIED}, ${TIED}, 'OTHER'
      from generate_series(1, 25) as n`;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      values (${extra}, 'Зорян Лисенко-Парубій Старший', 'зорян лисенко-парубій старший', ${userId(REC1)}, ${userId(REC1)}, ${TIED}, ${TIED}::timestamptz + interval '1 day', 'OTHER'),
        (${extra}, 'Зорян Лисенко', 'зорян лисенко', ${userId(REC1)}, ${userId(REC1)}, ${TIED}, ${TIED}, 'OTHER')`;
    const [position] =
      await db.admin`insert into app.position (vertical_id, name, name_key, created_by) values (${extra}, 'Пошукова посада', 'пошукова посада', ${userId(ADMIN)}) returning id`;
    await db.admin`insert into app.vacancy (vertical_id, position_id, title, status, created_by, opened_at, recruiter_initiated)
      select ${extra}, ${position!.id as string}, 'Пошукова вакансія ' || n, 'OPEN', ${userId(ADMIN)}, now(), true
      from generate_series(1, 14) as n`;
  });

  it('returns at most ten candidates and ten vacancies, without a total', async () => {
    const result = await find(scoped(), 'тестовий');
    expect(result.candidates).toHaveLength(10);
    expect(Object.keys(result).sort()).toEqual(['candidates', 'vacancies']);
    const vacancies = await find(scoped(), 'пошукова');
    expect(vacancies.vacancies).toHaveLength(10);
  });

  it('orders candidates by name similarity, not by recency', async () => {
    const result = await find(scoped(), 'зорян лисенко');
    expect(result.candidates.map(({ fullName }) => fullName)).toEqual([
      'Зорян Лисенко',
      'Зорян Лисенко-Парубій Старший',
    ]);
  });

  it('keeps a Recruiter of another vertical out of the extra vertical', async () => {
    expect((await find(context(REC2), 'зорян')).candidates).toEqual([]);
  });
});
