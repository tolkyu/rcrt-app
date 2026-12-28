import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { boardQuerySchema } from '../../lib/schemas/application-board';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import {
  insertOfferVersion,
  setOfferLetter,
  supersedeOffers,
} from '../../server/repositories/offer';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listApplicationBoard } from '../../server/services/application-board';
import { getApplication } from '../../server/services/application-read';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { createOfferVersion } from '../../server/services/offer-draft';
import { getApplicationOffer } from '../../server/services/offer-read';
import { listMyTasks } from '../../server/services/tasks';
import {
  addOffer,
  OFFER_SECRETS,
  offerTerms,
  type OfferState,
} from '../support/offer-exit-world';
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
let candidateId: string;
let users: Record<Actor, User>;
let auditedBefore = '0';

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
};

const restricted: readonly Actor[] = ['admin', 'headHr', 'hr'];
const neutral: readonly Actor[] = ['head', 'owner', 'sourcer', 'lead'];
const outside: readonly Actor[] = ['finance', 'foreignHeadHr'];

const FIRST_DRAFT = { amount: '111222333', terms: 'ПершаЧернетка' };
const NEXT_DRAFT = { amount: '444555666', terms: 'ДругаЧернетка' };
const FIRST_DATE = '2026-12-07';
const FORMED = {
  signer: 'Прихований Підписант',
  letterDate: '2027-03-03',
  validThrough: '2027-03-08',
};
const NEXT_DATE = '2026-12-09';
const START = Date.parse('2026-11-16T09:00:00Z');
let tick = 0;

const as = (actor: Actor, at?: string) => ({
  ...context('unused@demo', {
    as: users[actor].id,
    roles: users[actor].roles,
  }),
  clock: fixedClock(new Date(at ?? START + ++tick * 1000)),
});

const orm = () => drizzle(db.runtime, { schema });

const seed = (state: OfferState) =>
  addOffer(
    orm(),
    {
      applicationId: app.id,
      verticalId: app.verticalId,
      userId: users.headHr.id,
      now: new Date(START),
    },
    state,
  );

async function formUnsentLetter(offerId: string) {
  const [template] = await orm()
    .insert(schema.offerTemplate)
    .values({
      name: `Тестовий шаблон ${randomUUID()}`,
      body: { type: 'doc' },
      companyName: 'Тест',
      signerTitle: 'Керівник HR',
      isActive: false,
      createdBy: users.headHr.id,
      updatedBy: users.headHr.id,
    })
    .returning({ id: schema.offerTemplate.id });
  const fileId = randomUUID();
  await orm()
    .insert(schema.fileObject)
    .values({
      id: fileId,
      bucket: 'offer',
      storageKey: `${app.verticalId}/${fileId}`,
      verticalId: app.verticalId,
      ownerType: 'offer',
      ownerId: offerId,
      mimeType: 'application/pdf',
      sizeBytes: 1n,
      status: 'READY',
      completedAt: new Date(START),
    });
  await setOfferLetter(
    orm(),
    offerId,
    {
      letterFileId: fileId,
      templateId: template!.id,
      templateVersion: 1,
      signerId: users.headHr.id,
      signerName: FORMED.signer,
      preparedBy: users.headHr.id,
      preparedAt: new Date(START),
      letterDate: FORMED.letterDate,
      validityDays: 5,
      validThrough: FORMED.validThrough,
      validUntil: new Date('2027-03-08T22:00:00Z'),
    },
    new Date(START),
  );
}

async function seedHistory() {
  await createOfferVersion(
    as('headHr'),
    app.id,
    {
      expectedVersion: 1,
      terms: {
        amountMinor: FIRST_DRAFT.amount,
        currency: 'USD',
        grossNet: 'NET',
        period: 'MONTH',
        startDate: FIRST_DATE,
        probationDays: 60,
        additionalTerms: FIRST_DRAFT.terms,
      },
    },
    randomUUID(),
  );
  const [first] = await db.admin<{ id: string }[]>`select id from app.offer`;
  await formUnsentLetter(first!.id);
  await supersedeOffers(
    orm(),
    [first!.id],
    {
      cause: 'MOVED_BACK',
      by: users.headHr.id,
      comment: OFFER_SECRETS.closeComment,
    },
    new Date(START),
  );
  await seed('DECLINED');
  await insertOfferVersion(
    orm(),
    { applicationId: app.id, createdBy: users.hr.id, now: new Date(START) },
    {
      ...offerTerms,
      salaryAmountMinor: BigInt(NEXT_DRAFT.amount),
      additionalTerms: NEXT_DRAFT.terms,
      startDate: NEXT_DATE,
    },
  );
}

const attempt = async <T>(run: () => Promise<T>) => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof NotFoundError) return 'NOT_FOUND' as const;
    throw error;
  }
};

async function responses(actor: Actor) {
  const [offer, card, detail, board, history, tasks] = await Promise.all([
    attempt(() => getApplicationOffer(as(actor), app.id)),
    attempt(() => getCandidateCard(as(actor), candidateId)),
    attempt(() => getApplication(as(actor), app.id)),
    attempt(() =>
      listApplicationBoard(
        as(actor),
        boardQuerySchema.parse({ verticalId: app.verticalId }),
      ),
    ),
    attempt(() =>
      getCandidateHistory(as(actor), candidateId, { filter: 'all' }),
    ),
    attempt(() => listMyTasks(as(actor))),
  ]);
  return { offer, card, detail, board, history, tasks };
}

const boardState = (
  board: Awaited<ReturnType<typeof responses>>['board'],
): string | undefined =>
  board === 'NOT_FOUND'
    ? board
    : board.columns
        .flatMap((column) => column.items)
        .find((item) => item.id === app.id)?.offerState?.state;

const cardState = (card: Awaited<ReturnType<typeof responses>>['card']) =>
  card === 'NOT_FOUND'
    ? card
    : card.applications.find((item) => item.id === app.id)?.offerState?.state;

const viewAudits = () =>
  db.admin<{ actorId: string; details: { versionNo: number[] } }[]>`
    select actor_id as "actorId", details from app.audit_log
    where action = 'offer.salary_viewed' and id > ${auditedBefore} order by id`;

const secretsIn = async (value: unknown) => {
  const files = await db.admin<{ id: string; key: string }[]>`
    select id, storage_key as key from app.file_object where bucket = 'offer'`;
  const text = JSON.stringify(value);
  const secrets = {
    sentAmount: OFFER_SECRETS.amount.toString(),
    sentTerms: OFFER_SECRETS.terms,
    declineComment: OFFER_SECRETS.declineComment,
    closeComment: OFFER_SECRETS.closeComment,
    firstDraftAmount: FIRST_DRAFT.amount,
    firstDraftTerms: FIRST_DRAFT.terms,
    firstDraftDate: FIRST_DATE,
    nextDraftAmount: NEXT_DRAFT.amount,
    nextDraftTerms: NEXT_DRAFT.terms,
    nextDraftDate: NEXT_DATE,
    unsentSigner: FORMED.signer,
    unsentLetterDate: FORMED.letterDate,
    unsentValidThrough: FORMED.validThrough,
    file: files.flatMap((file) => [file.id, file.key]),
  };
  return Object.entries(secrets).flatMap(([name, secret]) =>
    [secret].flat().some((part) => text.includes(part)) ? [name] : [],
  );
};

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  pool = postgres(db.source.DATABASE_URL, { max: 4, prepare: false });
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  const [other] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor === 'foreignHeadHr'
          ? other!.id
          : app.verticalId;
    made[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  users = made;
  const [row] = await db.admin<{ candidateId: string }[]>`
    update app.application set owner_id = ${users.owner.id},
      sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id} returning candidate_id as "candidateId"`;
  candidateId = row!.candidateId;
  await db.admin`update app.vacancy set probation_days = 60, headcount = 1,
    salary_min_minor = 100000, salary_max_minor = 200000,
    salary_currency = 'USD' where id = ${app.vacancyId}`;
}, 300_000);
afterAll(async () => {
  await pool.end();
  await db.drop();
});
beforeEach(async () => {
  const [last] = await db.admin<{ id: string }[]>`
    select coalesce(max(id), 0)::text as id from app.audit_log`;
  auditedBefore = last!.id;
  await db.admin`delete from app.offer`;
  await db.admin`alter table app.entity_event disable trigger user`;
  await db.admin`delete from app.entity_event
    where application_id = ${app.id} and type like 'offer.%'`;
  await db.admin`alter table app.entity_event enable trigger user`;
  await db.admin`update app.vacancy set status = 'OPEN'
    where id = ${app.vacancyId}`;
  await db.admin`update app.application set stage = 'OFFER',
    max_stage_reached = 6, version = 1 where id = ${app.id}`;
  await recountStageCounts(orm());
});

describe('what each role reads of an offer [VIS-01, ADR-029 §9]', () => {
  beforeEach(seedHistory);

  it.each(restricted)('gives %s every version and the comment', async (who) => {
    const all = await responses(who);
    expect({
      offer: await secretsIn(all.offer),
      elsewhere: await secretsIn([
        all.card,
        all.detail,
        all.board,
        all.history,
        all.tasks,
      ]),
    }).toEqual({
      offer: [
        'sentAmount',
        'sentTerms',
        'declineComment',
        'firstDraftAmount',
        'firstDraftTerms',
        'firstDraftDate',
        'nextDraftAmount',
        'nextDraftTerms',
        'nextDraftDate',
        'unsentSigner',
        'unsentLetterDate',
        'unsentValidThrough',
      ],
      elsewhere: [],
    });
    expect(all.offer).toMatchObject({
      state: 'DRAFT',
      versions: [
        { versionNo: 3, state: 'DRAFT' },
        { versionNo: 2, state: 'DECLINED' },
        { versionNo: 1, state: 'SUPERSEDED', supersededCause: 'MOVED_BACK' },
      ],
      warnings: ['SALARY_OUTSIDE_RANGE'],
    });
    expect(cardState(all.card)).toBe('DRAFT');
    expect(all.detail).toMatchObject({ offerState: { state: 'DRAFT' } });
    expect(boardState(all.board)).toBe('DRAFT');
    expect(all.history).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          type: 'offer.drafted',
          data: { versionNo: 1, salaryOutsideRange: true },
        }),
      ]),
    });
  });

  it.each(neutral)('gives %s the sent version only', async (who) => {
    const all = await responses(who);
    expect({
      offer: await secretsIn(all.offer),
      elsewhere: await secretsIn([
        all.card,
        all.detail,
        all.board,
        all.history,
        all.tasks,
      ]),
    }).toEqual({ offer: ['sentAmount', 'sentTerms'], elsewhere: [] });
    expect(all.offer).toMatchObject({
      state: 'PREPARING',
      actions: [],
      warnings: [],
    });
    const view = all.offer === 'NOT_FOUND' ? null : all.offer;
    expect(view!.versions.map((v) => [v.versionNo, Object.keys(v)])).toEqual([
      [2, ['id', 'versionNo', 'state', 'terms', 'letter', 'sentAt', 'decline']],
      [1, ['id', 'versionNo', 'state', 'supersededCause']],
    ]);
    expect(view).not.toHaveProperty('defaults');
    expect(view).not.toHaveProperty('message');
    expect(cardState(all.card)).toBe('PREPARING');
    expect(all.detail).toMatchObject({ offerState: { state: 'PREPARING' } });
    expect(boardState(all.board)).toBe('PREPARING');
    expect(JSON.stringify(all.history)).not.toContain('salaryOutsideRange');
    expect(all.history).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          type: 'offer.drafted',
          data: { versionNo: 1 },
        }),
      ]),
    });
  });

  it.each(outside)('answers %s with nothing', async (who) => {
    const all = await responses(who);
    expect([all.offer, all.card, all.detail, all.history]).toEqual(
      Array(4).fill('NOT_FOUND'),
    );
    expect(await secretsIn(all)).toEqual([]);
    expect(await viewAudits()).toEqual([]);
  });

  it('keeps sent terms from a reader without the salary right', async () => {
    const ctx = as('lead');
    const grants = new Map(ctx.auth.grants);
    grants.delete('offer.salary.read');
    const view = await getApplicationOffer(
      { ...ctx, auth: { ...ctx.auth, grants } },
      app.id,
    );
    expect(await secretsIn(view)).toEqual([]);
    expect(view.versions.map((v) => [v.versionNo, Object.keys(v)])).toEqual([
      [2, ['id', 'versionNo', 'state', 'letter', 'sentAt', 'decline']],
      [1, ['id', 'versionNo', 'state', 'supersededCause']],
    ]);
    expect(await viewAudits()).toEqual([]);
  });

  it('audits the version numbers of each answer with a salary', async () => {
    await getApplicationOffer(as('hr'), app.id);
    await getApplicationOffer(as('lead'), app.id);
    expect(await viewAudits()).toMatchObject([
      { actorId: users.hr.id, details: { versionNo: [3, 2, 1] } },
      { actorId: users.lead.id, details: { versionNo: [2] } },
    ]);
  });
});

describe('view of one state [ADR-029 §10]', () => {
  const view = (who: Actor, at?: string) =>
    getApplicationOffer(as(who, at), app.id);

  it('offers the first draft with the vacancy probation length', async () => {
    expect(await view('hr')).toEqual({
      applicationVersion: 1,
      state: 'NONE',
      versions: [],
      actions: ['CREATE'],
      warnings: [],
      defaults: { probationDays: 60 },
    });
    expect((await view('lead')).state).toBe('NONE');
    expect(boardState((await responses('lead')).board)).toBe('PREPARING');
    const restrictedBoard = await responses('hr');
    expect(boardState(restrictedBoard.board)).toBe('NONE');
    expect(cardState(restrictedBoard.card)).toBe('NONE');
    expect(await viewAudits()).toEqual([]);
  });

  it('gives a live sent offer its message, cancellation and actions', async () => {
    await seed('SENT');
    expect(await view('headHr')).toMatchObject({
      state: 'SENT',
      actions: ['REPLACE_SENT', 'ACCEPT', 'DECLINE'],
      message: { validThrough: '2026-11-21' },
      cancellation: { letterDate: '2026-11-16' },
    });
    const hr = await view('hr');
    expect(hr.actions).toEqual(['ACCEPT', 'DECLINE']);
    expect(hr).not.toHaveProperty('message');
    const owner = await view('owner');
    expect(owner).toMatchObject({
      actions: [],
      cancellation: { letterDate: '2026-11-16' },
    });
    expect(owner).not.toHaveProperty('message');
    for (const who of ['sourcer', 'lead'] as const) {
      const read = await view(who);
      expect(read).not.toHaveProperty('cancellation');
      expect(read).not.toHaveProperty('message');
    }
  });

  it('shows a passed term as expired on every read before the job', async () => {
    await seed('SENT');
    const late = '2026-11-22T00:00:00Z';
    const read = await view('headHr', late);
    expect(read).toMatchObject({
      state: 'EXPIRED',
      versions: [{ state: 'EXPIRED' }],
      actions: ['NEW_VERSION'],
    });
    expect(read).not.toHaveProperty('message');
    expect(read).not.toHaveProperty('cancellation');
    const card = await getCandidateCard(as('lead', late), candidateId);
    expect(cardState(card)).toBe('EXPIRED');
    const board = await listApplicationBoard(
      as('lead', late),
      boardQuerySchema.parse({ verticalId: app.verticalId }),
    );
    expect(boardState(board)).toBe('EXPIRED');
  });

  it('gives a formed draft its message and warns of taken places', async () => {
    await seed('SENT');
    const [letter] = await orm()
      .select({
        letterFileId: schema.offer.letterFileId,
        templateId: schema.offer.templateId,
      })
      .from(schema.offer);
    await db.admin`delete from app.offer`;
    const id = await seed('DRAFT');
    const unformed = await view('headHr');
    expect(unformed.actions).toEqual(['EDIT', 'FORM_LETTER']);
    expect(unformed).not.toHaveProperty('message');
    await setOfferLetter(
      orm(),
      id,
      {
        letterFileId: letter!.letterFileId!,
        templateId: letter!.templateId!,
        templateVersion: 1,
        signerId: users.headHr.id,
        signerName: 'Олена Тестова',
        preparedBy: users.headHr.id,
        preparedAt: new Date(START),
        letterDate: '2026-11-16',
        validityDays: 5,
        validThrough: '2026-11-21',
        validUntil: new Date('2026-11-21T22:00:00Z'),
      },
      new Date(START),
    );
    expect(await view('headHr')).toMatchObject({
      actions: ['EDIT', 'FORM_LETTER', 'MARK_SENT'],
      message: { validThrough: '2026-11-21' },
    });
    await db.admin`delete from app.offer`;
    await seed('ACCEPTED');
    expect(await view('headHr')).toMatchObject({
      state: 'ACCEPTED',
      actions: ['REPLACE_ACCEPTED'],
      warnings: [],
    });
    const [other] = await db.admin<{ id: string }[]>`
      select id from app.application where vertical_id = ${app.verticalId}
        and id <> ${app.id} and stage = 'NEW' order by id limit 1`;
    await db.admin`update app.application set vacancy_id = ${app.vacancyId},
      stage = 'PROBATION', max_stage_reached = 7 where id = ${other!.id}`;
    await recountStageCounts(orm());
    await db.admin`delete from app.offer`;
    await seed('SENT');
    expect((await view('headHr')).warnings).toEqual([
      'SALARY_OUTSIDE_RANGE',
      'PLACES_TAKEN',
    ]);
    expect((await view('lead')).warnings).toEqual([]);
  });

  it('keeps a closed state code off an application without an offer', async () => {
    await db.admin`update app.application set stage = 'POLYGRAPH'
      where id = ${app.id}`;
    await recountStageCounts(orm());
    const card = await getCandidateCard(as('headHr'), candidateId);
    expect(cardState(card)).toBeUndefined();
  });
});

describe('why an offer action is missing [OFFER-02]', () => {
  const headsOfVertical = () => db.admin`
    select user_id from app.user_role
    where role = 'HEAD_HR' and vertical_id = ${app.verticalId}`;
  const setHeads = async (active: boolean) => {
    const ids = (await headsOfVertical()).map((row) => row.user_id as string);
    await db.admin`update app.app_user set is_active = ${active},
      deactivated_at = ${active ? null : new Date(START)}
      where id in ${db.admin(ids)}`;
  };
  const blockedFor = async (actor: Actor) =>
    (await getApplicationOffer(as(actor), app.id)).blocked;
  const setVacancy = (status: string) => db.admin`
    update app.vacancy set status = ${status} where id = ${app.vacancyId}`;

  afterEach(() => setHeads(true));

  it('tells a sender that the vertical has no Head HR', async () => {
    await seed('DRAFT');
    await setHeads(false);
    const view = await getApplicationOffer(as('admin'), app.id);
    expect(view.actions).not.toContain('FORM_LETTER');
    expect(view.blocked).toEqual([
      { action: 'FORM_LETTER', reason: 'NO_HEAD_HR' },
    ]);
  });

  it.each(['hr', 'owner', 'lead'] as const)(
    'does not tell %s, who may not send',
    async (actor) => {
      await seed('DRAFT');
      await setHeads(false);
      expect(await blockedFor(actor)).toBeUndefined();
    },
  );

  it('says nothing while the vertical has a Head HR', async () => {
    await seed('DRAFT');
    expect(await blockedFor('admin')).toBeUndefined();
  });

  it.each([
    ['DRAFT', 'headHr', ['FORM_LETTER']],
    ['SENT', 'headHr', ['ACCEPT']],
    ['SENT', 'hr', ['ACCEPT']],
  ] as const)(
    'says on a paused vacancy why a %s offer lacks actions for %s',
    async (state, actor, included) => {
      await seed(state);
      await setVacancy('ON_HOLD');
      const view = await getApplicationOffer(as(actor), app.id);
      const blocked = view.blocked ?? [];
      expect(blocked.every(({ reason }) => reason === 'VACANCY_NOT_OPEN')).toBe(
        true,
      );
      const actions = blocked.map(({ action }) => action);
      expect(actions).toContain(included[0]);
      for (const action of actions) expect(view.actions).not.toContain(action);
    },
  );

  it.each(neutral)('gives %s no reasons on a paused vacancy', async (actor) => {
    await seed('SENT');
    await setVacancy('ON_HOLD');
    expect(await blockedFor(actor)).toBeUndefined();
  });
});
