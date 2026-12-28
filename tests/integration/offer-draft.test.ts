import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OfferTermsInput } from '../../lib/schemas/offer';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { supersedeOffers } from '../../server/repositories/offer';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  createOfferVersion,
  editOfferDraft,
} from '../../server/services/offer-draft';
import { addOffer, type OfferState } from '../support/offer-exit-world';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let pool: postgres.Sql;
let context: ReturnType<typeof candidateContextFactory>;
let app: App;
let otherVertical: string;
let users: Record<Actor, User>;

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'hr',
  'finance',
  'foreignHeadHr',
  'foreignHr',
] as const;
type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
};

const writers: readonly Actor[] = ['admin', 'headHr', 'hr'];
const forbidden: readonly Actor[] = ['head', 'owner', 'sourcer', 'lead'];
const hidden: readonly Actor[] = ['finance', 'foreignHeadHr', 'foreignHr'];

const START = Date.parse('2026-11-16T09:00:00Z');
let tick = 0;
const as = (user: User) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(new Date(START + ++tick * 120_000)),
});

const AMOUNT = '987654321';
const SECRET_TERMS = 'СекретніУмови';

const input = (over: Partial<OfferTermsInput> = {}): OfferTermsInput => ({
  amountMinor: AMOUNT,
  currency: 'USD',
  grossNet: 'NET',
  period: 'MONTH',
  startDate: '2026-12-01',
  probationDays: 60,
  additionalTerms: SECRET_TERMS,
  ...over,
});

const create = (
  user: User,
  terms: OfferTermsInput | undefined = input(),
  expectedVersion = 1,
  key: string = randomUUID(),
) =>
  createOfferVersion(
    as(user),
    app.id,
    { expectedVersion, ...(terms ? { terms } : {}) },
    key,
  );

const copy = (user: User) =>
  createOfferVersion(as(user), app.id, { expectedVersion: 1 }, randomUUID());

const edit = (
  user: User,
  offerId: string,
  terms: OfferTermsInput = input({ amountMinor: '111000' }),
  expectedVersion = 1,
  key: string = randomUUID(),
) => editOfferDraft(as(user), app.id, { expectedVersion, offerId, terms }, key);

const offers = () =>
  db.admin<
    {
      id: string;
      versionNo: number;
      status: string;
      amount: string;
      probationDays: number;
      startDate: string;
      terms: string | null;
    }[]
  >`select id, version_no as "versionNo", status,
    salary_amount_minor::text as amount, probation_days as "probationDays",
    start_date::text as "startDate", additional_terms as terms
    from app.offer where application_id = ${app.id} order by version_no`;

const events = () =>
  db.admin<
    {
      type: string;
      actorKind: string;
      payload: Record<string, unknown>;
    }[]
  >`select type, actor_kind as "actorKind", payload from app.entity_event
    where application_id = ${app.id} and type like 'offer.%' order by id`;

const seedOffer = (state: OfferState) =>
  addOffer(
    drizzle(db.runtime, { schema }),
    {
      applicationId: app.id,
      verticalId: app.verticalId,
      userId: users.headHr.id,
      now: new Date(START),
    },
    state,
  );

const seedSuperseded = async () => {
  const id = await seedOffer('DECLINED');
  await supersedeOffers(
    drizzle(db.runtime, { schema }),
    [id],
    { cause: 'MOVED_BACK', by: users.headHr.id, comment: null },
    new Date(START),
  );
  return id;
};

const setVacancy = (status: string) => {
  const closed = ['FILLED', 'CANCELLED'].includes(status)
    ? new Date(START)
    : null;
  const cancelled = status === 'CANCELLED' ? closed : null;
  return db.admin`update app.vacancy set status = ${status},
    closed_at = ${closed}, cancelled_at = ${cancelled}
    where id = ${app.vacancyId}`;
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  pool = postgres(db.source.DATABASE_URL, { max: 4, prepare: false });
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? otherVertical
          : app.verticalId;
    made[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  users = made;
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id}`;
  await db.admin`update app.vacancy set probation_days = 60,
    salary_min_minor = 100000, salary_max_minor = 200000,
    salary_currency = 'USD' where id = ${app.vacancyId}`;
}, 300_000);
afterAll(async () => {
  await pool.end();
  await db.drop();
});
beforeEach(async () => {
  await db.admin`delete from app.offer`;
  await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
  await db.admin`alter table app.entity_event disable trigger user`;
  await db.admin`delete from app.entity_event
    where application_id = ${app.id} and type like 'offer.%'`;
  await db.admin`alter table app.entity_event enable trigger user`;
  await setVacancy('OPEN');
  await db.admin`update app.application set stage = 'OFFER',
    max_stage_reached = 6, version = 1 where id = ${app.id}`;
  await recountStageCounts(drizzle(db.runtime, { schema }));
});

describe('first draft [OFFER-01, D263]', () => {
  it.each(writers)('is allowed for %s', async (actor) => {
    const result = await create(users[actor]);
    expect(result).toMatchObject({ stage: 'OFFER', version: 2 });
    expect(await offers()).toMatchObject([
      { versionNo: 1, status: 'DRAFT', amount: AMOUNT, terms: SECRET_TERMS },
    ]);
  });

  it.each(forbidden)('is forbidden for %s', async (actor) => {
    await expect(create(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
    expect(await offers()).toEqual([]);
  });

  it.each(hidden)('is not found for %s', async (actor) => {
    await expect(create(users[actor])).rejects.toBeInstanceOf(NotFoundError);
    expect(await offers()).toEqual([]);
  });

  it('keeps salary and terms out of the response, trail and replay store', async () => {
    const key = randomUUID();
    const first = await create(users.hr, input(), 1, key);
    const again = await create(users.hr, input(), 1, key);
    expect(again).toEqual(first);
    expect(await offers()).toHaveLength(1);
    const audit = await db.admin`select action, before, after, details
      from app.audit_log where entity_type = 'offer'`;
    const stored = await db.admin`select * from app.idempotency_key
      where key = ${key}`;
    const feed = await db.admin`select * from app.change_feed
      where entity_id = ${app.id}`;
    const trail = await events();
    const text = JSON.stringify([first, audit, stored, feed, trail]);
    expect(text).not.toContain(AMOUNT);
    expect(text).not.toContain(SECRET_TERMS);
    expect(feed).toMatchObject([{ kind: 'offer_changed' }]);
    expect(trail).toMatchObject([
      {
        type: 'offer.drafted',
        actorKind: 'USER',
        payload: { versionNo: 1, salaryOutsideRange: true },
      },
    ]);
    expect(trail[0]!.payload.recipientUserIds).toContain(users.headHr.id);
    await expect(
      create(users.hr, input({ amountMinor: '1000' }), 1, key),
    ).rejects.toEqual(new ConflictError('IDEMPOTENCY_KEY_REUSED'));
  });

  it('flags a salary inside the range as inside', async () => {
    await create(users.headHr, input({ amountMinor: '150000' }));
    expect((await events())[0]!.payload.salaryOutsideRange).toBe(false);
  });

  it('needs terms', async () => {
    await expect(copy(users.headHr)).rejects.toEqual(
      new ValidationError([{ path: 'body.terms', code: 'required' }]),
    );
  });

  it.each([
    [{ amountMinor: '0' }, 'amountMinor', 'positive'],
    [{ probationDays: 29 }, 'probationDays', 'probation_range'],
    [{ probationDays: 91 }, 'probationDays', 'probation_range'],
    [{ startDate: '2026-11-15' }, 'startDate', 'date_in_past'],
    [
      { additionalTerms: Array(41).fill('а').join('\n') },
      'additionalTerms',
      'too_many_lines',
    ],
    [{ additionalTerms: 'Бонус 🎉' }, 'additionalTerms', 'unsupported_char'],
  ] as const)('refuses %j', async (over, field, code) => {
    await expect(create(users.headHr, input(over))).rejects.toEqual(
      new ValidationError([{ path: `body.terms.${field}`, code }]),
    );
    expect(await offers()).toEqual([]);
  });

  it('accepts 40 lines and stores empty terms as none', async () => {
    await create(
      users.headHr,
      input({ additionalTerms: Array(40).fill('а').join('\n') }),
    );
    await db.admin`delete from app.offer`;
    await create(users.headHr, input({ additionalTerms: '' }), 2);
    expect((await offers())[0]!.terms).toBeNull();
  });

  it('lets only Admin and Head HR change the probation length [D190]', async () => {
    await expect(
      create(users.hr, input({ probationDays: 75 })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await create(users.headHr, input({ probationDays: 75 }));
    expect((await offers())[0]!.probationDays).toBe(75);
  });

  it('refuses a stale version and another stage', async () => {
    await expect(create(users.headHr, input(), 7)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await db.admin`update app.application set stage = 'POLYGRAPH'
      where id = ${app.id}`;
    await expect(create(users.headHr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it('lets one of two racing first drafts win', async () => {
    const run = (user: User) =>
      createOfferVersion(
        { ...as(user), db: drizzle(pool, { schema }) },
        app.id,
        { expectedVersion: 1, terms: input() },
        randomUUID(),
      );
    const settled = await Promise.allSettled([
      run(users.headHr),
      run(users.hr),
    ]);
    expect(settled.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      settled.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: new ConflictError('STALE_STATE') });
    expect(await offers()).toHaveLength(1);
    expect(await events()).toHaveLength(1);
  });
});

describe('new version [OFFER-04]', () => {
  const ended = [
    ['declined', () => seedOffer('DECLINED')],
    ['expired', () => seedOffer('EXPIRED')],
    ['superseded', seedSuperseded],
  ] as const;

  it.each(ended)('copies the %s version', async (_name, seed) => {
    await seed();
    await copy(users.hr);
    const [first, second] = await offers();
    expect(second).toMatchObject({
      versionNo: 2,
      status: 'DRAFT',
      amount: first!.amount,
      terms: first!.terms,
      probationDays: first!.probationDays,
      startDate: first!.startDate,
    });
    expect((await events()).map((event) => event.type)).toEqual([
      'offer.drafted',
    ]);
  });

  it('takes new terms and keeps the previous probation length for HR', async () => {
    await seedOffer('DECLINED');
    await expect(
      create(users.hr, input({ probationDays: 60 })),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await create(users.hr, input({ probationDays: 90 }));
    expect(await offers()).toHaveLength(2);
  });

  it('records the lapse of a sent version before the new draft', async () => {
    await seedOffer('LAPSED');
    await copy(users.hr);
    expect((await offers()).map((row) => row.status)).toEqual([
      'EXPIRED',
      'DRAFT',
    ]);
    expect(await events()).toMatchObject([
      { type: 'offer.expired', actorKind: 'SYSTEM' },
      { type: 'offer.drafted', actorKind: 'USER' },
    ]);
  });

  it('refuses while a draft exists', async () => {
    await seedOffer('DRAFT');
    await expect(create(users.headHr)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it.each(forbidden)('is forbidden for %s', async (actor) => {
    await seedOffer('DECLINED');
    await expect(copy(users[actor])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(hidden)('is not found for %s', async (actor) => {
    await seedOffer('DECLINED');
    await expect(copy(users[actor])).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('edit draft [OFFER-01]', () => {
  it('keeps its probation length after the vacancy changes [D190]', async () => {
    await create(users.hr, input({ probationDays: 60 }));
    const [draft] = await offers();
    await db.admin`update app.vacancy set probation_days = 30
      where id = ${app.vacancyId}`;
    try {
      await edit(
        users.hr,
        draft!.id,
        input({ probationDays: 60, amountMinor: '111000' }),
        2,
      );
      expect((await offers())[0]!.probationDays).toBe(60);
    } finally {
      await db.admin`update app.vacancy set probation_days = 60
        where id = ${app.vacancyId}`;
    }
  });

  it.each(writers)('is allowed for %s', async (actor) => {
    const id = await seedOffer('DRAFT');
    await db.admin`update app.offer set probation_days = 60 where id = ${id}`;
    await expect(edit(users[actor], id)).resolves.toMatchObject({
      version: 2,
    });
    expect((await offers())[0]!.amount).toBe('111000');
    expect(await events()).toMatchObject([
      { type: 'offer.updated', payload: { salaryOutsideRange: false } },
    ]);
  });

  it.each(forbidden)('is forbidden for %s', async (actor) => {
    const id = await seedOffer('DRAFT');
    await expect(edit(users[actor], id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(hidden)('is not found for %s', async (actor) => {
    const id = await seedOffer('DRAFT');
    await expect(edit(users[actor], id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each(['SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'LAPSED'] as const)(
    'refuses a %s version',
    async (state) => {
      const id = await seedOffer(state);
      await expect(
        edit(users.headHr, id, input({ probationDays: 90 })),
      ).rejects.toBeInstanceOf(InvalidTransitionError);
      expect(await events()).toEqual([]);
    },
  );

  it('removes the formed letter and replays without a second write', async () => {
    const offerId = await seedOffer('DRAFT');
    await db.admin`update app.offer set letter_date = '2026-11-16',
      validity_days = 5, valid_through = '2026-11-21',
      valid_until = '2026-11-21T22:00:00Z' where id = ${offerId}`;
    const key = randomUUID();
    const terms = input({ amountMinor: '111000', probationDays: 90 });
    const first = await edit(users.headHr, offerId, terms, 1, key);
    expect(await edit(users.headHr, offerId, terms, 1, key)).toEqual(first);
    const [row] = await db.admin`select letter_date from app.offer
      where id = ${offerId}`;
    expect(row!.letter_date).toBeNull();
    expect(await events()).toHaveLength(1);
    expect(JSON.stringify(first)).not.toContain('111000');
  });

  it('refuses unchanged terms, another offer id and a stale version', async () => {
    await create(users.headHr);
    const id = (await offers())[0]!.id;
    await expect(edit(users.headHr, id, input(), 2)).rejects.toEqual(
      new ValidationError([{ path: 'body.terms', code: 'nothing_changed' }]),
    );
    await expect(edit(users.headHr, randomUUID(), input(), 2)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await expect(edit(users.headHr, id)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await expect(
      edit(users.hr, id, input({ probationDays: 75 }), 2),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('vacancy status [D270]', () => {
  it.each(['OPEN', 'ON_HOLD', 'FILLED'])('allows drafting on %s', async (s) => {
    await setVacancy(s);
    await create(users.headHr);
    const id = (await offers())[0]!.id;
    await expect(
      edit(users.headHr, id, input({ amountMinor: '1000' }), 2),
    ).resolves.toBeDefined();
  });

  it('refuses drafting on a cancelled vacancy', async () => {
    const id = await seedOffer('DRAFT');
    await setVacancy('CANCELLED');
    const refused = new ConflictError('VACANCY_NOT_OPEN');
    await expect(
      edit(users.headHr, id, input({ probationDays: 90 })),
    ).rejects.toEqual(refused);
    await db.admin`delete from app.offer`;
    await expect(create(users.headHr)).rejects.toEqual(refused);
  });
});
