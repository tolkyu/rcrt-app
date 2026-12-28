import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../../server/http/errors';
import { getDashboardKpi } from '../../server/services/dashboard';
import {
  failProbation,
  passProbation,
} from '../../server/services/probation-close';
import { correctProbation } from '../../server/services/probation-correct';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { getApplicationProbation } from '../../server/services/probation-read';
import { undoProbation } from '../../server/services/probation-undo';
import { candidateContextFactory } from './candidate-context';
import { addUser, pickApplication } from './comment-fixtures';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { Actor } from './offer-write-world';

const START_DATE = '2026-12-02';
const END_DATE = '2027-03-01';
const STARTED = Date.parse('2026-12-03T09:00:00Z');
const CLOSED = Date.parse('2027-01-10T10:00:00Z');
const UNDONE = Date.parse('2027-01-12T10:00:00Z');
const LAST_UNDO = Date.parse('2027-01-17T21:59:59Z');
const TOO_LATE = Date.parse('2027-01-17T22:00:00Z');
const SECRET = 'Коментар лише в побічному рядку';
const OTHERS = [
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'hr',
  'foreignHeadHr',
  'foreignHr',
  'mixed',
] as const;

let w: FirstDayWorld;
let pool: ReturnType<typeof postgres>;

beforeAll(async () => {
  w = await firstDayWorld();
  pool = postgres(w.db.source.DATABASE_URL, { max: 2, prepare: false });
}, 300_000);
afterAll(async () => {
  await pool.end();
  await w.close();
});

beforeEach(async () => {
  await w.reset();
  await w.db.admin`delete from app.rate_limit_bucket`;
  await setVacancyLead(w.users.lead.id);
  await w.seed('ACCEPTED');
  await confirmFirstDay(
    w.as('hr', STARTED),
    w.app.id,
    { expectedVersion: 1, startDate: START_DATE },
    randomUUID(),
  );
});

interface Options {
  at?: number;
  version?: number;
  key?: string;
  comment?: string;
}

const correct = (actor: Actor, startDate: string, options: Options = {}) =>
  correctProbation(
    w.as(actor, options.at ?? CLOSED),
    w.app.id,
    {
      expectedVersion: options.version ?? 2,
      startDate,
      comment: options.comment ?? SECRET,
    },
    options.key ?? randomUUID(),
  );

const undoBody = (options: Options) => ({
  expectedVersion: options.version ?? 3,
  comment: options.comment ?? SECRET,
});

const undo = (actor: Actor, options: Options = {}) =>
  undoProbation(
    w.as(actor, options.at ?? UNDONE),
    w.app.id,
    undoBody(options),
    options.key ?? randomUUID(),
  );

const close = (kind: 'pass' | 'fail') =>
  kind === 'pass'
    ? passProbation(
        w.as('lead', CLOSED),
        w.app.id,
        { expectedVersion: 2 },
        randomUUID(),
      )
    : failProbation(
        w.as('lead', CLOSED),
        w.app.id,
        { expectedVersion: 2, reasonCode: 'PROBATION_DISCIPLINE' },
        randomUUID(),
      );

const row = async () => {
  const [found] = await w.db.admin<
    {
      id: string;
      startDate: string;
      plannedEndDate: string;
      status: string;
      actualEndDate: string | null;
      override: boolean;
      reason: string | null;
      closed: boolean;
    }[]
  >`select id, start_date::text as "startDate",
    planned_end_date::text as "plannedEndDate", status,
    actual_end_date::text as "actualEndDate", passed_by_override as override,
    fail_reason_code as reason,
    closed_at is not null or closed_by is not null as closed
    from app.probation where application_id = ${w.app.id}`;
  return found!;
};

const teamLeadOf = async () => {
  const [found] = await w.db.admin<{ id: string }[]>`
    select team_lead_id as id from app.application where id = ${w.app.id}`;
  return found!.id;
};

const setVacancyLead = (userId: string | null) =>
  w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`update app.vacancy set team_lead_id = ${userId}
      where id = ${w.app.vacancyId}`;
  });

const vacancyStatus = async () => {
  const [found] = await w.db.admin<{ status: string; closed: boolean }[]>`
    select status, closed_at is not null as closed from app.vacancy
    where id = ${w.app.vacancyId}`;
  return found!;
};

const setHeadcountToTaken = (extra: number) =>
  w.db.admin`update app.vacancy set headcount = (
    select coalesce(sum(count), 0) from app.vacancy_stage_count
    where vacancy_id = ${w.app.vacancyId}
    and stage in ('PROBATION', 'PROBATION_PASSED')) + ${extra}
    where id = ${w.app.vacancyId}`;

const setUserActive = (userId: string, active: boolean) =>
  w.db.admin`update app.app_user set is_active = ${active},
    deactivated_at = case when ${active} then null else now() end
    where id = ${userId}`;

const after = async () => {
  const events = await w.history();
  return events.filter(
    ({ type, payload }) =>
      type === 'probation.corrected' ||
      type === 'probation.reopened' ||
      payload['via'] === 'PROBATION_UNDO',
  );
};

const unchanged = async (run: () => Promise<unknown>, error: object) => {
  const before = [await w.application(), await row()];
  await expect(run()).rejects.toMatchObject(error);
  expect([await w.application(), await row()]).toEqual(before);
  expect(await after()).toEqual([]);
};

const aal1Admin = () => ({
  ...candidateContextFactory(() => w.db.runtime)('unused@demo', {
    as: w.users.admin.id,
    roles: w.users.admin.roles,
    aal: 'aal1',
  }),
});

describe('correction [PROB-05, D282]', () => {
  it('moves the start and the end earlier and keeps the stage', async () => {
    const counters = await w.counters();
    await expect(correct('admin', '2026-11-20')).resolves.toMatchObject({
      stage: 'PROBATION',
      version: 3,
    });
    expect(await row()).toMatchObject({
      startDate: '2026-11-20',
      plannedEndDate: '2027-02-17',
      status: 'ACTIVE',
    });
    expect((await w.counters())('PROBATION')).toBe(counters('PROBATION'));
    const [corrected, ...rest] = await after();
    expect(rest).toEqual([]);
    expect(corrected).toMatchObject({
      type: 'probation.corrected',
      comment: SECRET,
      payload: {
        previousStartDate: START_DATE,
        startDate: '2026-11-20',
        previousPlannedEndDate: END_DATE,
        plannedEndDate: '2027-02-17',
      },
    });
    expect(w.recipients(corrected!.payload)).toEqual(['lead', 'owner']);
  });

  it('audits the dates without the comment', async () => {
    const mark = await w.auditMark();
    await correct('admin', '2026-11-16');
    const audit = await w.auditSince(mark);
    expect(audit).toMatchObject([
      {
        action: 'probation.corrected',
        candidateId: w.app.candidateId,
        before: { version: 2, startDate: START_DATE },
        after: { version: 3, startDate: '2026-11-16' },
      },
    ]);
    expect(JSON.stringify(audit)).not.toContain(SECRET);
  });

  it.each([
    ['the same date', START_DATE, 'NOTHING_CHANGED'],
    ['a date before the acceptance', '2026-11-15', 'DATE_BEFORE_ACCEPTANCE'],
  ])('refuses %s as a field error', async (_name, date, code) => {
    await unchanged(() => correct('admin', date), {
      code,
      errors: [{ path: 'body.startDate', code }],
    });
  });

  it('refuses a date before the application was created, without an offer', async () => {
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.offer where application_id = ${w.app.id}`;
      await tx`update app.application set created_at = '2026-11-09T22:00:00Z'
        where id = ${w.app.id}`;
    });
    await expect(
      getApplicationProbation(w.as('admin', CLOSED), w.app.id),
    ).resolves.toMatchObject({ acceptedOn: null, createdOn: '2026-11-10' });
    await unchanged(() => correct('admin', '2026-11-09'), {
      code: 'DATE_BEFORE_APPLICATION',
      errors: [{ path: 'body.startDate', code: 'DATE_BEFORE_APPLICATION' }],
    });
    await expect(correct('admin', '2026-11-10')).resolves.toMatchObject({
      stage: 'PROBATION',
    });
  });

  it('refuses a later date, and the guard refuses it below the service', async () => {
    await unchanged(() => correct('admin', '2026-12-03'), {
      code: 'PROBATION_EXTENSION_FORBIDDEN',
    });
    await expect(
      w.db.runtime`update app.probation set start_date = start_date + 1,
        planned_end_date = planned_end_date + 1
        where application_id = ${w.app.id}`,
    ).rejects.toMatchObject({ message: 'PROBATION_EXTENSION_FORBIDDEN' });
  });

  it('needs a comment', async () => {
    await unchanged(() => correct('admin', '2026-11-20', { comment: '  ' }), {
      code: 'COMMENT_REQUIRED',
    });
  });

  it.each(['pass', 'fail'] as const)(
    'refuses a row closed by %s',
    async (kind) => {
      await close(kind);
      await unchanged(() => correct('admin', '2026-11-20', { version: 3 }), {
        code: 'INVALID_TRANSITION',
      });
    },
  );

  it('replays and refuses a reused key', async () => {
    const key = randomUUID();
    const first = await correct('admin', '2026-11-20', { key });
    await expect(correct('admin', '2026-11-20', { key })).resolves.toEqual(
      first,
    );
    expect(await after()).toHaveLength(1);
    await expect(correct('admin', '2026-11-19', { key })).rejects.toMatchObject(
      { code: 'IDEMPOTENCY_KEY_REUSED' },
    );
  });
});

describe.each(['correction', 'undo'] as const)(
  '%s authorization [ADR-030 §9]',
  (action) => {
    const run = (actor: Actor) =>
      action === 'undo' ? undo(actor) : correct(actor, '2026-11-20');
    beforeEach(async () => {
      if (action === 'undo') await close('fail');
    });

    it.each(OTHERS)('is forbidden for %s', async (actor) => {
      await unchanged(() => run(actor), new ForbiddenError());
    });

    it('is not found for Finance', async () => {
      await expect(run('finance')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('is not found for a deleted candidate', async () => {
      await w.deleteCandidate();
      await expect(run('admin')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('asks an Admin without two-factor for it', async () => {
      const options = [
        w.app.id,
        { expectedVersion: 1, comment: SECRET },
      ] as const;
      const attempt =
        action === 'undo'
          ? undoProbation(aal1Admin(), ...options, randomUUID())
          : correctProbation(
              aal1Admin(),
              w.app.id,
              { ...options[1], startDate: '2026-11-20' },
              randomUUID(),
            );
      await expect(attempt).rejects.toBeInstanceOf(UnauthenticatedError);
      await expect(attempt).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    });

    it('refuses a stale version', async () => {
      const attempt =
        action === 'undo'
          ? undo('admin', { version: 2 })
          : correct('admin', '2026-11-20', { version: 1 });
      await expect(attempt).rejects.toBeInstanceOf(ConflictError);
      await expect(attempt).rejects.toMatchObject({ code: 'STALE_STATE' });
    });
  },
);

describe('undo [PROB-05, D283]', () => {
  it.each([
    ['pass', 'PASSED', 'PROBATION_PASSED'],
    ['fail', 'FAILED', 'PROBATION_FAILED'],
  ] as const)(
    'reopens a %s with the same dates',
    async (kind, status, stage) => {
      await close(kind);
      const started = async () =>
        (await getDashboardKpi(w.as('admin', UNDONE))).startedThisMonth;
      const hires = await started();
      const counters = await w.counters();
      const places = await w.committedCount();
      const mark = await w.auditMark();
      await expect(undo('admin')).resolves.toMatchObject({
        stage: 'PROBATION',
        version: 4,
      });

      expect(await row()).toMatchObject({
        startDate: START_DATE,
        plannedEndDate: END_DATE,
        status: 'ACTIVE',
        actualEndDate: null,
        override: false,
        reason: null,
        closed: false,
      });
      expect(await w.application()).toEqual({
        stage: 'PROBATION',
        version: 4,
        closedFromStage: null,
        reasonCode: null,
        closed: false,
        closedBy: null,
      });
      const now = await w.counters();
      expect(now('PROBATION')).toBe(counters('PROBATION') + 1);
      expect(now(stage)).toBe(counters(stage) - 1);
      expect(await w.committedCount()).toBe(places + (kind === 'fail' ? 1 : 0));
      expect(await started()).toBe(hires);

      const [reopened, moved, ...rest] = await after();
      expect(rest).toEqual([]);
      expect(reopened).toMatchObject({
        type: 'probation.reopened',
        comment: SECRET,
        payload: {
          probationId: (await row()).id,
          previousStatus: status,
          previousActualEndDate: '2027-01-10',
        },
      });
      expect(w.recipients(reopened!.payload)).toEqual(
        expect.arrayContaining(['headHr', 'lead', 'owner']),
      );
      expect(moved).toMatchObject({
        type: 'application.stage_changed',
        comment: null,
        payload: { from: stage, to: 'PROBATION', via: 'PROBATION_UNDO' },
      });
      const audit = await w.auditSince(mark);
      expect(audit).toMatchObject([
        {
          action: 'probation.reopened',
          before: { stage, status, actualEndDate: '2027-01-10' },
          after: { stage: 'PROBATION', status: 'ACTIVE' },
        },
      ]);
      expect(JSON.stringify(audit)).not.toContain(SECRET);
      expect(await w.feed()).toContainEqual({ kind: 'stage_changed' });
    },
  );

  it('is open until the end of the seventh Kyiv day', async () => {
    await close('pass');
    await unchanged(() => undo('admin', { at: TOO_LATE }), {
      code: 'UNDO_WINDOW_EXPIRED',
    });
    await expect(undo('admin', { at: LAST_UNDO })).resolves.toMatchObject({
      stage: 'PROBATION',
    });
  });

  it('refuses an active probation and an empty comment', async () => {
    await unchanged(() => undo('admin', { version: 2 }), {
      code: 'INVALID_TRANSITION',
    });
    await close('fail');
    const blank = () => undo('admin', { comment: '  ' });
    await expect(blank()).rejects.toBeInstanceOf(ValidationError);
    await unchanged(blank, { code: 'COMMENT_REQUIRED' });
  });

  it.each(['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'])(
    'works on a %s vacancy',
    async (status) => {
      await close('pass');
      await w.setVacancy(status);
      await expect(undo('admin')).resolves.toMatchObject({
        stage: 'PROBATION',
      });
    },
  );

  it('may leave more people than places', async () => {
    await close('fail');
    await w.db.admin`update app.vacancy set headcount = 1
      where id = ${w.app.vacancyId}`;
    await w.db
      .admin`insert into app.vacancy_stage_count (vacancy_id, stage, count)
      values (${w.app.vacancyId}, 'PROBATION', 1)
      on conflict (vacancy_id, stage)
      do update set count = app.vacancy_stage_count.count + 1`;
    await expect(undo('admin')).resolves.toMatchObject({ stage: 'PROBATION' });
    expect((await w.counters())('PROBATION')).toBeGreaterThan(1);
    expect(await vacancyStatus()).toEqual({ status: 'FILLED', closed: true });
  });

  it('fills the vacancy again after an undo of a fail', async () => {
    await close('fail');
    await setHeadcountToTaken(1);
    await undo('admin');
    expect(await vacancyStatus()).toEqual({ status: 'FILLED', closed: true });
    expect(
      await w.db.admin`select payload->>'to' as "to" from app.entity_event
      where vacancy_id = ${w.app.vacancyId}
      and type = 'vacancy.status_changed'`,
    ).toContainEqual({ to: 'FILLED' });
  });

  it('leaves the vacancy status after an undo of a pass', async () => {
    await close('pass');
    await w.setVacancy('OPEN');
    await setHeadcountToTaken(0);
    await undo('admin');
    expect(await vacancyStatus()).toEqual({ status: 'OPEN', closed: false });
  });

  it.each([
    ['is deactivated', () => setUserActive(w.users.lead.id, false)],
    [
      'lost the role',
      () =>
        w.db.admin`delete from app.user_role
          where user_id = ${w.users.lead.id}`,
    ],
  ])('refuses when the Team Lead of the vacancy %s', async (_name, change) => {
    await close('fail');
    await change();
    try {
      await unchanged(() => undo('admin'), {
        code: 'VACANCY_HAS_NO_TEAM_LEAD',
      });
      const view = await getApplicationProbation(
        w.as('admin', UNDONE),
        w.app.id,
      );
      expect(view.actions).toEqual([]);
    } finally {
      await setUserActive(w.users.lead.id, true);
      await w.db.admin`insert into app.user_role (user_id, role, vertical_id)
        values (${w.users.lead.id}, 'TEAM_LEAD', ${w.app.verticalId})
        on conflict do nothing`;
    }
  });

  it('gives the current Team Lead of the vacancy', async () => {
    await close('fail');
    const next = await addUser(w.db, 'TEAM_LEAD', w.app.verticalId);
    await setVacancyLead(next.id);
    await undo('admin');
    expect(await teamLeadOf()).toBe(next.id);
    const [reopened] = await after();
    expect(reopened!.payload.recipientUserIds).toContain(next.id);
    expect(reopened!.payload.recipientUserIds).not.toContain(w.users.lead.id);
  });

  it('refuses a vacancy without a Team Lead', async () => {
    await close('fail');
    await setVacancyLead(null);
    await unchanged(() => undo('admin'), { code: 'VACANCY_HAS_NO_TEAM_LEAD' });
  });

  it('refuses when another application of the group is active', async () => {
    await close('fail');
    const sibling = await pickApplication(w.db, 'POLYGRAPH', [w.app.id]);
    const [before] = await w.db.admin<
      { candidateId: string; positionId: string }[]
    >`select candidate_id as "candidateId", position_id as "positionId"
      from app.application where id = ${sibling.id}`;
    const move = (candidateId: string, positionId: string) =>
      w.db.admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update app.application set candidate_id = ${candidateId},
          position_id = ${positionId} where id = ${sibling.id}`;
      });
    const [own] = await w.db.admin<{ positionId: string }[]>`
      select position_id as "positionId" from app.application
      where id = ${w.app.id}`;
    await move(w.app.candidateId, own!.positionId);
    try {
      await unchanged(() => undo('admin'), {
        code: 'ACTIVE_APPLICATION_IN_GROUP',
      });
    } finally {
      await move(before!.candidateId, before!.positionId);
    }
  });

  it('replays and refuses a reused key', async () => {
    await close('pass');
    const key = randomUUID();
    const first = await undo('admin', { key });
    await expect(undo('admin', { key })).resolves.toEqual(first);
    expect(await after()).toHaveLength(2);
    await expect(
      undo('admin', { key, comment: 'інший' }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('lets exactly one of two undos win', async () => {
    await close('fail');
    const run = () =>
      undoProbation(
        w.pooled('admin', UNDONE),
        w.app.id,
        undoBody({}),
        randomUUID(),
      );
    await w.oneWinner([run(), run()]);
    expect(await after()).toHaveLength(2);
  });

  it('answers stale when the Team Lead changes meanwhile', async () => {
    await close('fail');
    const next = await addUser(w.db, 'TEAM_LEAD', w.app.verticalId);
    let attempt!: Promise<unknown>;
    await w.db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.vacancy set team_lead_id = ${next.id}
        where id = ${w.app.vacancyId}`;
      attempt = undoProbation(
        { ...w.as('admin', UNDONE), db: drizzle(pool, { schema }) },
        w.app.id,
        undoBody({}),
        randomUUID(),
      );
      attempt.catch(() => undefined);
      await sleep(500);
    });
    await expect(attempt).rejects.toMatchObject({ code: 'STALE_STATE' });
    await undo('admin');
    expect(await teamLeadOf()).toBe(next.id);
  });
});
