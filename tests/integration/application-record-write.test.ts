import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { ForbiddenError, NotFoundError } from '../../server/http/errors';
import {
  writeApplicationRecord,
  type ApplicationRecordChange,
  type ApplicationRecordStep,
} from '../../server/services/shared/application-record-write';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let app: App;
let owner: User;
let colleague: User;
let foreigner: User;
let headHr: User;

const keepStage = vi.fn(
  async ({
    locked,
  }: ApplicationRecordStep): Promise<ApplicationRecordChange> => ({
    to: locked.stage,
    columns: {},
    changeKind: 'record_changed',
    record: async () => {},
  }),
);

const run = (
  user: User,
  {
    expectedVersion = 1,
    key = randomUUID(),
    write = keepStage,
  }: {
    expectedVersion?: number;
    key?: string;
    write?: (step: ApplicationRecordStep) => Promise<ApplicationRecordChange>;
  } = {},
) =>
  writeApplicationRecord(
    context('unused@demo', { as: user.id, roles: user.roles }),
    app.id,
    key,
    {
      operation: 'test.record',
      permissions: ['application.withdraw'],
      body: { expectedVersion },
      write,
    },
  );

const stored = async () =>
  (
    await db.admin`select stage, version,
      (select count(*)::int from app.change_feed
        where entity_id = a.id and kind = 'record_changed') as changes,
      (select count(*)::int from app.idempotency_key
        where operation = 'test.record') as claims
      from app.application a where id = ${app.id}`
  )[0]!;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'IN_WORK');
  const [other] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  owner = await addUser(db, 'RECRUITER', app.verticalId);
  colleague = await addUser(db, 'RECRUITER', app.verticalId);
  foreigner = await addUser(db, 'RECRUITER', other!.id);
  headHr = await addUser(db, 'HEAD_HR', app.verticalId);
  await db.admin`update app.application set owner_id = ${owner.id},
    sourcer_id = ${owner.id} where id = ${app.id}`;
}, 300_000);
afterAll(() => db.drop());
beforeEach(async () => {
  keepStage.mockClear();
  await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
  await db.admin`delete from app.idempotency_key where operation = 'test.record'`;
  await db.admin`update app.application set version = 1 where id = ${app.id}`;
});

describe('application record write shell [OFFER-01]', () => {
  it('bumps the version, keeps the stage and publishes one change', async () => {
    const record = vi.fn(async () => {});
    await expect(
      run(owner, {
        write: async (step) => ({ ...(await keepStage(step)), record }),
      }),
    ).resolves.toMatchObject({ stage: 'IN_WORK', version: 2 });
    expect(record).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ version: 2 }),
    );
    expect(await stored()).toMatchObject({
      stage: 'IN_WORK',
      version: 2,
      changes: 1,
      claims: 1,
    });
  });

  it('replays a key without writing and refuses a changed body', async () => {
    const key = randomUUID();
    await run(owner, { key });
    await expect(run(owner, { key })).resolves.toMatchObject({ version: 2 });
    await expect(run(owner, { key, expectedVersion: 2 })).rejects.toMatchObject(
      { code: 'IDEMPOTENCY_KEY_REUSED' },
    );
    expect(keepStage).toHaveBeenCalledOnce();
  });

  it('refuses a stale version before the write runs', async () => {
    await expect(run(owner, { expectedVersion: 2 })).rejects.toMatchObject({
      code: 'STALE_STATE',
    });
    expect(keepStage).not.toHaveBeenCalled();
  });

  it('rolls back the claim and the version when the record fails', async () => {
    const failure = new Error('record failed');
    await expect(
      run(owner, {
        write: async (step) => ({
          ...(await keepStage(step)),
          record: async () => {
            throw failure;
          },
        }),
      }),
    ).rejects.toBe(failure);
    expect(await stored()).toMatchObject({
      version: 1,
      changes: 0,
      claims: 0,
    });
  });

  it('denies before the write runs', async () => {
    await expect(run(colleague)).rejects.toBeInstanceOf(NotFoundError);
    await expect(run(headHr)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(run(foreigner)).rejects.toBeInstanceOf(NotFoundError);
    expect(keepStage).not.toHaveBeenCalled();
  });
});
