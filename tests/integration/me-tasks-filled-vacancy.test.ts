import { applicationTasks } from '../support/application-tasks';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myTasksSchema, type TaskKind } from '../../lib/schemas/tasks';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { failProbation } from '../../server/services/probation-close';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { undoProbation } from '../../server/services/probation-undo';
import { listMyTasks } from '../../server/services/tasks';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { addOffer } from '../support/offer-exit-world';
import { candidateContextFactory } from './candidate-context';
import { addUser, type App, type User } from './comment-fixtures';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import { START, type Actor } from './offer-write-world';

const HIRED = Date.parse('2026-12-03T09:00:00Z');
const FAILED = Date.parse('2026-12-10T09:00:00Z');
const NEXT_DAY = Date.parse('2026-12-11T09:00:00Z');

let w: FirstDayWorld;
let second: App;
let foreignHead: User;

beforeAll(async () => {
  w = await firstDayWorld();
  const [other] = await w.db.admin<App[]>`
    select a.id, a.vacancy_id as "vacancyId", a.vertical_id as "verticalId",
      a.candidate_id as "candidateId" from app.application a
    join app.candidate c on c.id = a.candidate_id and c.deleted_at is null
    where a.vertical_id = ${w.app.verticalId} and a.deleted_at is null
      and a.candidate_id <> ${w.app.candidateId}
      and not exists (select 1 from app.probation p where p.application_id = a.id)
      and not exists (select 1 from app.application b
        where b.candidate_id = a.candidate_id
          and b.vacancy_id = ${w.app.vacancyId})
    order by a.id limit 1`;
  await w.db.admin`update app.application set vacancy_id = ${w.app.vacancyId}
    where id = ${other!.id}`;
  second = { ...other!, vacancyId: w.app.vacancyId };
  foreignHead = await addUser(
    w.db,
    'HEAD_RECRUITER',
    w.users.foreignHr.roles[0]!.verticalId,
  );
}, 300_000);
afterAll(() => w.close());

beforeEach(async () => {
  await w.db.admin`delete from app.rate_limit_bucket`;
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.probation where application_id = ${second.id}`;
  });
  await w.reset();
  await w.db.admin`update app.candidate set deleted_at = null,
    deleted_by = null, delete_reason = null where id = ${second.candidateId}`;
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update app.vacancy set team_lead_id = ${w.users.lead.id},
      deleted_at = null, deleted_by = null, delete_reason = null,
      headcount = 50 where id = ${w.app.vacancyId}`;
    await tx`update app.application set stage = 'OFFER', max_stage_reached = 6,
      version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
      closed_reason_code = null, team_lead_id = ${w.users.lead.id},
      owner_id = ${w.users.owner.id}, sourcer_id = ${w.users.sourcer.id}
      where id = ${second.id}`;
  });
  await recountStageCounts(drizzle(w.db.runtime, { schema }));
});

const places = async (free: number) => {
  const counters = await w.counters();
  await w.db.admin`update app.vacancy
    set headcount = ${counters('PROBATION') + counters('PROBATION_PASSED') + free}
    where id = ${w.app.vacancyId}`;
};

const acceptFor = (app: App) =>
  addOffer(
    drizzle(w.db.runtime, { schema }),
    {
      applicationId: app.id,
      verticalId: app.verticalId,
      userId: w.users.headHr.id,
      now: new Date(START),
    },
    'ACCEPTED',
  );

const hire = async (app: App, at = HIRED) => {
  await acceptFor(app);
  await confirmFirstDay(
    w.as('hr', at),
    app.id,
    { expectedVersion: 1, startDate: '2026-12-02' },
    randomUUID(),
  );
};

const fail = (app: App, at = FAILED) =>
  failProbation(
    w.as('lead', at),
    app.id,
    { expectedVersion: 2, reasonCode: 'PROBATION_DISCIPLINE' },
    randomUUID(),
  );

type Viewer = Actor | 'foreignHead';

const contextOf = (viewer: Viewer, at: number) =>
  viewer === 'foreignHead'
    ? {
        ...candidateContextFactory(() => w.db.runtime)('unused@demo', {
          as: foreignHead.id,
          roles: foreignHead.roles,
        }),
        clock: fixedClock(new Date(at)),
      }
    : w.as(viewer, at);

const listOf = async (viewer: Viewer, at: number) =>
  myTasksSchema.parse(await listMyTasks(contextOf(viewer, at)));

const rows = async (
  actor: Viewer,
  kind: TaskKind,
  at = NEXT_DAY,
  app: App = w.app,
) =>
  applicationTasks((await listOf(actor, at)).items).filter(
    (item) => item.kind === kind && item.applicationId === app.id,
  );

const reopened = (actor: Viewer, at = NEXT_DAY) =>
  rows(actor, 'VACANCY_REOPEN', at);

const reopen = async () => {
  const [row] = await w.db.admin<{ version: number; headcount: number }[]>`
    select version, headcount from app.vacancy where id = ${w.app.vacancyId}`;
  await changeVacancyStatus(w.as('head', NEXT_DAY), w.app.vacancyId, {
    action: 'REOPEN',
    expectedVersion: row!.version,
    headcount: row!.headcount + 1,
  });
};

const DENIED = [
  'sourcer',
  'lead',
  'headHr',
  'hr',
  'admin',
  'foreignHeadHr',
  'foreignHr',
  'foreignHead',
  'mixed',
] as const;

describe('«Відкрити знову?» [VAC-02, D285]', () => {
  beforeEach(async () => {
    await places(1);
    await hire(w.app);
    await fail(w.app);
  });

  it.each(['owner', 'head'] as const)('gives %s one row', async (actor) => {
    expect(await reopened(actor)).toEqual([
      expect.objectContaining({
        vacancyId: w.app.vacancyId,
        candidateId: w.app.candidateId,
        at: '2026-12-09T22:00:00.000Z',
      }),
    ]);
  });

  it.each(DENIED)('gives %s nothing', async (actor) => {
    expect(await reopened(actor)).toEqual([]);
  });

  it('answers 404 to Finance', async () => {
    await expect(reopened('finance')).rejects.toThrow(NotFoundError);
  });

  it('stays through day 13 and goes at Kyiv midnight of day 14', async () => {
    const midnight = Date.parse('2026-12-23T22:00:00Z');
    expect(await reopened('head', midnight - 1)).toHaveLength(1);
    expect(await reopened('head', midnight)).toEqual([]);
  });

  it('goes after a reopen and stays gone when the vacancy fills again', async () => {
    await reopen();
    expect(await reopened('head')).toEqual([]);
    await places(1);
    await hire(second, NEXT_DAY);
    const [vacancy] = await w.db.admin<{ status: string }[]>`
      select status from app.vacancy where id = ${w.app.vacancyId}`;
    expect(vacancy!.status).toBe('FILLED');
    expect(await reopened('head')).toEqual([]);
    expect(await reopened('owner')).toEqual([]);
  });

  it('goes when the fail is undone', async () => {
    await undoProbation(
      w.as('admin', NEXT_DAY),
      w.app.id,
      { expectedVersion: 3, comment: 'Помилка' },
      randomUUID(),
    );
    expect(await reopened('head')).toEqual([]);
    expect(await reopened('owner')).toEqual([]);
  });

  it.each([
    ['candidate', () => w.deleteCandidate()],
    [
      'vacancy',
      () =>
        w.db.admin.begin(async (tx) => {
          await tx`set local session_replication_role = replica`;
          await tx`update app.vacancy set deleted_at = now(),
            deleted_by = ${w.users.admin.id}, delete_reason = 'Тест'
            where id = ${w.app.vacancyId}`;
        }),
    ],
  ])('goes with a deleted %s', async (_name, act) => {
    await act();
    expect(await reopened('head')).toEqual([]);
    expect(await reopened('owner')).toEqual([]);
  });
});

describe('several failed people on one vacancy [VAC-02]', () => {
  it('gives one row per failed probation and counts each in the badge', async () => {
    await places(2);
    await hire(w.app);
    await hire(second);
    await fail(w.app);
    await fail(second);
    const list = await listOf('head', NEXT_DAY);
    expect(list.total).toBe(list.items.length);
    expect(
      applicationTasks(list.items)
        .filter((item) => item.kind === 'VACANCY_REOPEN')
        .map((item) => item.applicationId)
        .sort(),
    ).toEqual([w.app.id, second.id].sort());
  });
});

describe('«Вакансію заповнено: перевірте кандидатуру» [VAC-02]', () => {
  const checks = (actor: Viewer) =>
    rows(actor, 'VACANCY_FILLED_CHECK', NEXT_DAY, second);

  beforeEach(async () => {
    await places(1);
    await hire(w.app);
  });

  it.each(['owner', 'head'] as const)('gives %s one row', async (actor) => {
    expect(await checks(actor)).toEqual([
      expect.objectContaining({
        candidateId: second.candidateId,
        at: new Date(HIRED).toISOString(),
      }),
    ]);
    const list = await listOf(actor, NEXT_DAY);
    expect(list.total).toBe(list.items.length);
  });

  it.each(DENIED)('gives %s nothing', async (actor) => {
    expect(await checks(actor)).toEqual([]);
  });

  it.each(['NEW', 'IN_WORK', 'SUBMITTED_TO_TL', 'TL_INTERVIEW', 'POLYGRAPH'])(
    'covers a candidature at %s',
    async (stage) => {
      await w.db.admin`update app.application set stage = ${stage}
      where id = ${second.id}`;
      expect(await checks('head')).toHaveLength(1);
    },
  );

  it.each(['REJECTED', 'WITHDRAWN', 'PROBATION_PASSED'])(
    'does not list a candidature at %s',
    async (stage) => {
      expect(await checks('head')).toHaveLength(1);
      await w.db.admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update app.application set stage = ${stage},
          max_stage_reached = ${stage === 'PROBATION_PASSED' ? 8 : 6},
          closed_at = ${new Date(HIRED)}, closed_by = ${w.users.owner.id},
          closed_from_stage = ${stage === 'PROBATION_PASSED' ? null : 'OFFER'},
          closed_reason_code = ${stage === 'REJECTED' ? 'OTHER' : null}
          where id = ${second.id}`;
      });
      expect(await checks('head')).toEqual([]);
      expect(await checks('owner')).toEqual([]);
    },
  );

  it('does not list the hired person', async () => {
    expect(await rows('head', 'VACANCY_FILLED_CHECK')).toEqual([]);
  });

  it('goes after a reopen', async () => {
    await reopen();
    expect(await checks('head')).toEqual([]);
  });

  it('goes with a deleted candidate', async () => {
    await w.db.admin`update app.candidate set deleted_at = now(),
      deleted_by = ${w.users.admin.id}, delete_reason = 'Тест'
      where id = ${second.candidateId}`;
    expect(await checks('head')).toEqual([]);
  });
});
