import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { nextVacancy, rankGroup } from '../../server/domain/routing/rank';
import { ConflictError } from '../../server/http/errors';
import { routingGroupQuery } from '../../server/repositories/routing-group';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { failProbation } from '../../server/services/probation-close';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { updatePublishedVacancy } from '../../server/services/vacancy-published-edit';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { addOffer } from '../support/offer-exit-world';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { App } from './comment-fixtures';
import { START, type Actor } from './offer-write-world';

let w: FirstDayWorld;
let second: App;
const NOW = Date.parse('2026-12-03T09:00:00Z');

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
}, 300_000);
afterAll(() => w.close());

beforeEach(async () => {
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.probation where application_id = ${second.id}`;
  });
  await w.reset();
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.entity_event where vacancy_id = ${w.app.vacancyId}
      and subject_type = 'vacancy'`;
    await tx`delete from app.change_feed where entity_id = ${w.app.vacancyId}`;
    await tx`delete from app.vacancy_recruiter
      where vacancy_id = ${w.app.vacancyId}`;
    await tx`insert into app.vacancy_recruiter
      (vacancy_id, user_id, assigned_by, assigned_at) values
      (${w.app.vacancyId}, ${w.users.owner.id}, ${w.users.head.id}, now())`;
    await tx`update app.vacancy set team_lead_id = ${w.users.lead.id},
      version = 1 where id = ${w.app.vacancyId}`;
    await tx`update app.application set stage = 'OFFER', max_stage_reached = 6,
      version = 1, closed_at = null, closed_by = null, closed_from_stage = null,
      closed_reason_code = null, team_lead_id = ${w.users.lead.id}
      where id = ${second.id}`;
  });
  await recountStageCounts(drizzle(w.db.runtime, { schema }));
});

const taken = async () => {
  const count = await w.counters();
  return count('PROBATION') + count('PROBATION_PASSED');
};

async function places(free: number) {
  const headcount = (await taken()) + free;
  await w.db.admin`update app.vacancy set headcount = ${headcount}
    where id = ${w.app.vacancyId}`;
  return headcount;
}

const vacancy = async () => {
  const [row] = await w.db.admin<
    { status: string; version: number; closedAt: Date | null }[]
  >`select status, version, closed_at as "closedAt" from app.vacancy
    where id = ${w.app.vacancyId}`;
  return row!;
};

const statusEvents = () =>
  w.db.admin<
    { payload: { from: string; to: string; recipientUserIds?: string[] } }[]
  >`select payload from app.entity_event where type = 'vacancy.status_changed'
    and vacancy_id = ${w.app.vacancyId} order by id`;

const statusAudits = async (mark: string) =>
  w.db.admin`select before, after from app.audit_log where id > ${mark}::bigint
    and action = 'vacancy.status_changed' and entity_id = ${w.app.vacancyId}
    order by id`;

const feed = () =>
  w.db.admin`select kind from app.change_feed
    where entity_id = ${w.app.vacancyId}`;

const offerFor = (app: App) =>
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

const confirm = (
  actor: Actor,
  applicationId = w.app.id,
  key: string = randomUUID(),
) =>
  confirmFirstDay(
    w.pooled(actor, NOW),
    applicationId,
    { expectedVersion: 1, startDate: '2026-12-02' },
    key,
  );

const editHeadcount = async (actor: Actor, headcount: number) =>
  updatePublishedVacancy(w.pooled(actor, NOW), w.app.vacancyId, {
    expectedVersion: (await vacancy()).version,
    headcount,
  });

const ranking = async () => {
  const [row] = await w.db.admin<{ positionId: string }[]>`
    select position_id as "positionId" from app.vacancy
    where id = ${w.app.vacancyId}`;
  const rows = await routingGroupQuery(drizzle(w.db.runtime, { schema }), {
    positionId: row!.positionId,
    verticalId: w.app.verticalId,
  });
  const input = {
    vacancies: rows.map((item) => ({ ...item, deleted: false })),
    rejections: [],
    cooldownDays: 0,
    sourceVacancyId: null,
  };
  const clock = fixedClock(new Date(NOW));
  return {
    skip: rankGroup(input, clock).find(({ id }) => id === w.app.vacancyId)
      ?.skip,
    next: nextVacancy(input, clock)?.id,
  };
};

describe('confirming the first day fills the vacancy [PROB-01, D285]', () => {
  it('fills on the last place and tells the recruiting side', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    const mark = await w.auditMark();
    await confirm('hr');

    expect(await vacancy()).toEqual({
      status: 'FILLED',
      version: 2,
      closedAt: new Date(NOW),
    });
    const [event, ...rest] = await statusEvents();
    expect(rest).toEqual([]);
    expect(event!.payload).toMatchObject({ from: 'OPEN', to: 'FILLED' });
    expect(w.recipients(event!.payload)).toEqual(['head', 'lead', 'owner']);
    expect(await statusAudits(mark)).toEqual([
      { before: { status: 'OPEN' }, after: { status: 'FILLED' } },
    ]);
    expect(await feed()).toEqual([{ kind: 'updated' }]);
  });

  it('keeps the actor out of the recipients', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    await w.db.admin`insert into app.vacancy_recruiter
      (vacancy_id, user_id, assigned_by, assigned_at) values
      (${w.app.vacancyId}, ${w.users.headHr.id}, ${w.users.head.id}, now())`;
    await confirm('headHr');
    const [event] = await statusEvents();
    expect(w.recipients(event!.payload)).toEqual(['head', 'lead', 'owner']);
  });

  it('leaves the vacancy open while a place is free', async () => {
    await w.seed('ACCEPTED');
    await places(2);
    await confirm('hr');
    expect(await vacancy()).toMatchObject({ status: 'OPEN', version: 1 });
    expect(await statusEvents()).toEqual([]);
    expect(await feed()).toEqual([]);
  });

  it('changes nothing on a vacancy that is already filled', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    await w.setVacancy('FILLED');
    await confirm('hr');
    expect(await vacancy()).toMatchObject({ status: 'FILLED', version: 1 });
    expect(await statusEvents()).toEqual([]);
  });

  it('writes the fill once on a replay', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    const key = randomUUID();
    await confirm('hr', w.app.id, key);
    await confirm('hr', w.app.id, key);
    expect(await vacancy()).toMatchObject({ version: 2 });
    expect(await statusEvents()).toHaveLength(1);
    expect(await feed()).toHaveLength(1);
  });

  it('does not reopen after a fail and routing skips the vacancy', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    await confirm('hr');
    expect(await ranking()).toMatchObject({ skip: 'NOT_OPEN' });

    await failProbation(
      w.pooled('admin', NOW),
      w.app.id,
      { expectedVersion: 2, reasonCode: 'PROBATION_DISCIPLINE' },
      randomUUID(),
    );
    expect(await vacancy()).toMatchObject({ status: 'FILLED', version: 2 });
    expect(await statusEvents()).toHaveLength(1);
    const after = await ranking();
    expect(after.skip).toBe('NOT_OPEN');
    expect(after.next).not.toBe(w.app.vacancyId);
  });
});

describe('a headcount edit fills the vacancy [D285]', () => {
  const onProbation = async () => {
    await w.seed('ACCEPTED');
    await places(3);
    await confirm('hr');
  };

  it.each(['OPEN', 'ON_HOLD'])(
    'fills an %s vacancy lowered to the taken number',
    async (status) => {
      await onProbation();
      await w.setVacancy(status);
      const result = await editHeadcount('head', await taken());
      expect(await vacancy()).toMatchObject({
        status: 'FILLED',
        version: result.version,
        closedAt: new Date(result.updatedAt),
      });
      expect(result.version).toBe(3);
      const [event, ...rest] = await statusEvents();
      expect(rest).toEqual([]);
      expect(event!.payload).toMatchObject({ from: status, to: 'FILLED' });
      expect(w.recipients(event!.payload)).toEqual(['lead', 'owner']);
    },
  );

  it('keeps the vacancy open above the taken number', async () => {
    await onProbation();
    const result = await editHeadcount('head', (await taken()) + 1);
    expect(await vacancy()).toMatchObject({ status: 'OPEN', version: 2 });
    expect(result.version).toBe(2);
    expect(await statusEvents()).toEqual([]);
  });
});

describe('fill races [ADR-030 §4.2]', () => {
  const both = async (runs: readonly Promise<unknown>[]) =>
    expect(
      (await Promise.allSettled(runs)).map((result) =>
        result.status === 'rejected' ? result.reason : 'saved',
      ),
    ).toEqual(['saved', 'saved']);

  it.each([1, 2])(
    'saves two confirmations for %i free places with one status change',
    async (free) => {
      await w.seed('ACCEPTED');
      await offerFor(second);
      await places(free);
      await both([confirm('hr'), confirm('headHr', second.id)]);
      expect(await vacancy()).toMatchObject({ status: 'FILLED', version: 2 });
      expect(await statusEvents()).toHaveLength(1);
    },
  );

  it('fills once against a headcount edit', async () => {
    await w.seed('ACCEPTED');
    const headcount = await places(2);
    await both([confirm('hr'), editHeadcount('head', headcount - 1)]);
    expect(await vacancy()).toMatchObject({ status: 'FILLED' });
    expect(await statusEvents()).toHaveLength(1);
  });

  it('lets a hold or the fill win', async () => {
    await w.seed('ACCEPTED');
    await places(1);
    const [confirmed, held] = await Promise.allSettled([
      confirm('hr'),
      changeVacancyStatus(w.pooled('head', NOW), w.app.vacancyId, {
        action: 'HOLD',
        expectedVersion: 1,
      }),
    ]);
    expect([confirmed.status, held.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await vacancy()).toMatchObject({
      status: confirmed.status === 'fulfilled' ? 'FILLED' : 'ON_HOLD',
      version: 2,
    });
    expect(await statusEvents()).toHaveLength(1);
    if (confirmed.status === 'rejected')
      expect(confirmed.reason).toEqual(new ConflictError('VACANCY_ON_HOLD'));
  });
});

describe('a reopen needs a free place [VAC-02, D290]', () => {
  const full = async (free: number, people = 1) => {
    await w.seed('ACCEPTED');
    if (people === 2) await offerFor(second);
    await places(people);
    await confirm('hr');
    if (people === 2) await confirm('headHr', second.id);
    const headcount = (await taken()) + free;
    await w.db.admin`update app.vacancy set headcount = ${headcount}
      where id = ${w.app.vacancyId}`;
  };

  const reopen = async (headcount?: number) =>
    changeVacancyStatus(w.pooled('head', NOW), w.app.vacancyId, {
      action: 'REOPEN',
      expectedVersion: (await vacancy()).version,
      ...(headcount === undefined ? {} : { headcount }),
    });

  const refused = new ConflictError('VACANCY_PLACES_TAKEN');

  it.each([
    ['exactly full', 0, 1],
    ['over full, as after an undo', -1, 2],
  ])('is refused when %s', async (_name, free, people) => {
    await full(free, people);
    await expect(reopen()).rejects.toEqual(refused);
    await expect(reopen(await taken())).rejects.toEqual(refused);
    expect(await vacancy()).toMatchObject({ status: 'FILLED', version: 2 });
    expect(await statusEvents()).toHaveLength(1);
  });

  it('is allowed with a new headcount of the taken number plus one', async () => {
    await full(-1, 2);
    await expect(reopen((await taken()) + 1)).resolves.toMatchObject({
      status: 'OPEN',
      headcount: (await taken()) + 1,
    });
  });

  it('is serialized with a confirmation of the last place', async () => {
    await full(0);
    await offerFor(second);
    await w.db.admin`update app.vacancy set headcount = ${(await taken()) + 1}
      where id = ${w.app.vacancyId}`;
    const [confirmed, reopened] = await Promise.allSettled([
      confirm('headHr', second.id),
      reopen(),
    ]);
    expect(confirmed.status).toBe('fulfilled');
    if (reopened.status === 'rejected')
      expect(reopened.reason).toEqual(refused);
    expect(await vacancy()).toMatchObject({
      status: 'FILLED',
      version: reopened.status === 'fulfilled' ? 4 : 2,
    });
    expect(await statusEvents()).toHaveLength(
      reopened.status === 'fulfilled' ? 3 : 1,
    );
  });
});
