import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_ROLES, type Grant } from '../../server/authz/roles';
import type { PermissionCode } from '../../server/authz/permissions';
import * as schema from '../../server/db/schema';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { insertProbations } from '../../server/repositories/probation';
import { getDashboardKpi } from '../../server/services/dashboard';
import {
  failProbation,
  passProbation,
} from '../../server/services/probation-close';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import { VACANCY_STATUSES } from '../../lib/vacancy-filters';
import { addUser } from './comment-fixtures';
import {
  offerWriteWorld,
  type Actor,
  type OfferWriteWorld,
} from './offer-write-world';

const START_DATE = '2026-11-01';
const END_DATE = '2027-01-29';
const DAY_30 = Date.parse('2026-11-30T10:00:00Z');
const DAY_31 = Date.parse('2026-12-01T10:00:00Z');
const LAST_DAY = Date.parse('2027-01-29T10:00:00Z');
const DAY_AFTER = Date.parse('2027-01-30T10:00:00Z');
const SECRET = 'Коментар лише в побічному рядку';

let w: OfferWriteWorld;

beforeAll(async () => {
  w = await offerWriteWorld();
}, 300_000);
afterAll(() => w.close());

async function startProbation(days = 90) {
  await w.db.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from app.probation where application_id = ${w.app.id}`;
  });
  await w.reset();
  await w.db.admin`delete from app.rate_limit_bucket`;
  await w.db.admin`update app.application set stage = 'PROBATION',
    max_stage_reached = 7, team_lead_id = ${w.users.lead.id}
    where id = ${w.app.id}`;
  await w.db.admin`update app.vacancy_stage_count set count = count - 1
    where vacancy_id = ${w.app.vacancyId} and stage = 'OFFER'`;
  await w.db
    .admin`insert into app.vacancy_stage_count (vacancy_id, stage, count)
    values (${w.app.vacancyId}, 'PROBATION', 1)
    on conflict (vacancy_id, stage)
    do update set count = app.vacancy_stage_count.count + 1`;
  await insertProbations(drizzle(w.db.runtime, { schema }), [
    {
      applicationId: w.app.id,
      startDate: START_DATE,
      probationDays: days,
      createdBy: w.users.hr.id,
    },
  ]);
}
beforeEach(() => startProbation());

interface Options {
  at?: number;
  version?: number;
  key?: string;
  comment?: string;
  reason?: string;
}

const pass = (actor: Actor, options: Options = {}) =>
  passProbation(
    w.as(actor, options.at ?? DAY_31),
    w.app.id,
    {
      expectedVersion: options.version ?? 1,
      ...(options.comment === undefined ? {} : { comment: options.comment }),
    },
    options.key ?? randomUUID(),
  );

const fail = (actor: Actor, options: Options = {}) =>
  failProbation(
    w.as(actor, options.at ?? DAY_31),
    w.app.id,
    {
      expectedVersion: options.version ?? 1,
      reasonCode: options.reason ?? 'PROBATION_DISCIPLINE',
      ...(options.comment === undefined ? {} : { comment: options.comment }),
    },
    options.key ?? randomUUID(),
  );

const row = async () => {
  const [found] = await w.db.admin<
    {
      id: string;
      status: string;
      actualEndDate: string | null;
      override: boolean;
      reason: string | null;
      closedBy: string | null;
    }[]
  >`select id, status, actual_end_date::text as "actualEndDate",
    passed_by_override as override, fail_reason_code as reason,
    closed_by as "closedBy" from app.probation
    where application_id = ${w.app.id}`;
  return found!;
};

const applicationRow = async () => {
  const [found] = await w.db.admin<
    {
      stage: string;
      version: number;
      closedBy: string | null;
      reason: string | null;
      from: string | null;
      closed: boolean;
    }[]
  >`select stage, version, closed_by as "closedBy",
    closed_reason_code as reason, closed_from_stage as "from",
    closed_at is not null as closed from app.application where id = ${w.app.id}`;
  return found!;
};

const events = () =>
  w.db.admin<
    {
      type: string;
      payload: Record<string, unknown> & { recipientUserIds?: string[] };
      pii: { comment?: string } | null;
    }[]
  >`select e.type, e.payload, p.data as pii from app.entity_event e
    left join app.entity_event_pii p on p.event_id = e.id
    where e.application_id = ${w.app.id} order by e.id`;

const audits = () =>
  w.db.admin<
    {
      action: string;
      candidateId: string | null;
      before: unknown;
      after: unknown;
      details: unknown;
    }[]
  >`select action, candidate_id as "candidateId", before, after, details
    from app.audit_log where entity_id = ${w.app.id}
    and action like 'probation.%' order by id desc limit 1`;

const counts = async () => {
  const rows = await w.db.admin<{ stage: string; count: number }[]>`
    select stage, count from app.vacancy_stage_count
    where vacancy_id = ${w.app.vacancyId}
    and stage in ('PROBATION', 'PROBATION_PASSED', 'PROBATION_FAILED')`;
  return Object.fromEntries(rows.map((r) => [r.stage, r.count]));
};

const refused = async (
  run: Promise<unknown>,
  type: new (...args: never[]) => Error,
  code?: string,
) => {
  await expect(run).rejects.toBeInstanceOf(type);
  if (code) await expect(run).rejects.toMatchObject({ code });
  expect(await row()).toMatchObject({ status: 'ACTIVE' });
  expect(await applicationRow()).toMatchObject({
    stage: 'PROBATION',
    version: 1,
  });
  expect(await events()).toEqual([]);
};

const ALLOWED = ['admin', 'headHr', 'lead'] as const;
const FORBIDDEN = [
  'hr',
  'head',
  'owner',
  'sourcer',
  'mixed',
  'foreignHr',
] as const;
const HIDDEN = ['finance', 'foreignHeadHr'] as const;

describe.each([
  ['pass', pass, 'PROBATION_PASSED'],
  ['fail', fail, 'PROBATION_FAILED'],
] as const)('probation %s authorization [PROB-02..04]', (_n, run, stage) => {
  it.each(ALLOWED)('is allowed for %s', async (actor) => {
    await expect(run(actor)).resolves.toMatchObject({ stage, version: 2 });
  });

  it.each(FORBIDDEN)('is forbidden for %s', async (actor) => {
    await refused(run(actor), ForbiddenError);
  });

  it.each(HIDDEN)('is not found for %s', async (actor) => {
    await refused(run(actor), NotFoundError);
  });

  it('is not found for a Team Lead of another application', async () => {
    const other = await addUser(w.db, 'TEAM_LEAD', w.app.verticalId);
    await w.db.admin`update app.application set team_lead_id = ${other.id}
      where id = ${w.app.id}`;
    await refused(run('lead'), NotFoundError);
  });

  it('is not found for a deleted candidate', async () => {
    await w.deleteCandidate();
    await refused(run('admin'), NotFoundError);
  });

  it('refuses a stale version', async () => {
    await refused(run('lead', { version: 2 }), ConflictError, 'STALE_STATE');
  });

  it('refuses a second close', async () => {
    await run('lead');
    await expect(pass('admin', { version: 2 })).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(fail('admin', { version: 2 })).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });

  it.each(VACANCY_STATUSES)(
    'works on a %s vacancy and leaves its status',
    async (status) => {
      await w.setVacancy(status);
      await expect(run('lead')).resolves.toMatchObject({ stage });
      const [vacancy] = await w.db.admin`select status from app.vacancy
        where id = ${w.app.vacancyId}`;
      expect(vacancy).toEqual({ status });
    },
  );
});

describe('pass and override [PROB-02, PROB-03]', () => {
  it('closes the record and the application without an override', async () => {
    const before = await counts();
    await pass('lead');
    expect(await row()).toMatchObject({
      status: 'PASSED',
      actualEndDate: '2026-12-01',
      override: false,
      reason: null,
      closedBy: w.users.lead.id,
    });
    expect(await applicationRow()).toEqual({
      stage: 'PROBATION_PASSED',
      version: 2,
      closedBy: w.users.lead.id,
      reason: null,
      from: null,
      closed: true,
    });
    const after = await counts();
    expect(after['PROBATION']).toBe(before['PROBATION']! - 1);
    expect(after['PROBATION_PASSED']).toBe(
      (before['PROBATION_PASSED'] ?? 0) + 1,
    );
  });

  it.each(['admin', 'headHr'] as const)(
    'lets %s override on day 30 with a comment',
    async (actor) => {
      await pass(actor, { at: DAY_30, comment: SECRET });
      expect(await row()).toMatchObject({
        status: 'PASSED',
        actualEndDate: '2026-11-30',
        override: true,
      });
    },
  );

  it('needs the comment for an override', async () => {
    await refused(
      pass('headHr', { at: DAY_30, comment: '   ' }),
      ValidationError,
      'COMMENT_REQUIRED',
    );
  });

  it('refuses the Team Lead on day 30 and accepts day 31', async () => {
    await refused(
      pass('lead', { at: DAY_30, comment: SECRET }),
      ConflictError,
      'PROBATION_MIN_30_DAYS',
    );
    await expect(pass('lead', { at: DAY_31 })).resolves.toMatchObject({
      stage: 'PROBATION_PASSED',
    });
    expect(await row()).toMatchObject({ override: false });
  });

  it('keeps the last day, and the end date for a late click', async () => {
    await pass('lead', { at: LAST_DAY });
    expect(await row()).toMatchObject({ actualEndDate: END_DATE });
    expect((await events())[0]!.payload).toMatchObject({ early: false });

    await startProbation();
    await pass('lead', { at: DAY_AFTER });
    expect(await row()).toMatchObject({
      actualEndDate: END_DATE,
      override: false,
    });
  });

  it('gives a 30-day term to the Team Lead from the next day', async () => {
    await startProbation(30);
    await refused(
      pass('lead', { at: DAY_30 }),
      ConflictError,
      'PROBATION_MIN_30_DAYS',
    );
    await pass('lead', { at: DAY_31 });
    expect(await row()).toMatchObject({
      actualEndDate: '2026-11-30',
      override: false,
    });
  });
});

describe('fail [PROB-04]', () => {
  it('stores the reason, frees the place and starts no routing', async () => {
    const applications = () =>
      w.db.admin`select count(*)::int as n from app.application`;
    const [total] = await applications();
    const before = await counts();
    const committed = await w.committedCount();
    await fail('lead', { comment: SECRET });
    expect(await row()).toMatchObject({
      status: 'FAILED',
      actualEndDate: '2026-12-01',
      reason: 'PROBATION_DISCIPLINE',
      override: false,
    });
    expect(await applicationRow()).toEqual({
      stage: 'PROBATION_FAILED',
      version: 2,
      closedBy: w.users.lead.id,
      reason: 'PROBATION_DISCIPLINE',
      from: 'PROBATION',
      closed: true,
    });
    const after = await counts();
    expect(after['PROBATION']).toBe(before['PROBATION']! - 1);
    expect(after['PROBATION_FAILED']).toBe(
      (before['PROBATION_FAILED'] ?? 0) + 1,
    );
    expect(await w.committedCount()).toBe(committed - 1);
    expect(await applications()).toEqual([total]);
  });

  it('records the end date on the last day', async () => {
    await fail('lead', { at: LAST_DAY });
    expect(await row()).toMatchObject({ actualEndDate: END_DATE });
  });

  it.each(['lead', 'headHr'] as const)(
    'refuses %s the day after the end',
    async (actor) => {
      await refused(
        fail(actor, { at: DAY_AFTER, comment: SECRET }),
        ConflictError,
        'PROBATION_ENDED',
      );
    },
  );

  it('lets Admin fail after the end only with a comment, dated the end', async () => {
    await refused(
      fail('admin', { at: DAY_AFTER }),
      ValidationError,
      'COMMENT_REQUIRED',
    );
    await fail('admin', { at: DAY_AFTER, comment: SECRET });
    expect(await row()).toMatchObject({ actualEndDate: END_DATE });
    expect((await events())[0]!.payload).toMatchObject({ daysWorked: 90 });
  });

  it.each([
    'PROBATION_REQUIREMENTS_NOT_MET',
    'PROBATION_DISCIPLINE',
    'LEFT_VOLUNTARILY',
  ])('accepts %s without a comment', async (reason) => {
    await fail('lead', { reason });
    expect(await row()).toMatchObject({ reason });
  });

  it.each(['FIRST_DAY_NO_SHOW', 'SALARY_MISMATCH', 'NOPE'])(
    'refuses the reason %s',
    async (reason) => {
      const run = fail('lead', { reason });
      await refused(run, ValidationError);
      await expect(run).rejects.toMatchObject({
        errors: [{ path: 'body.reasonCode', code: 'unknown_reason' }],
      });
    },
  );

  it('needs a comment for «Інше»', async () => {
    await refused(
      fail('lead', { reason: 'OTHER', comment: '  ' }),
      ValidationError,
      'COMMENT_REQUIRED',
    );
    await fail('lead', { reason: 'OTHER', comment: SECRET });
    expect(await row()).toMatchObject({ reason: 'OTHER' });
  });
});

describe('one permission scope never authorizes another', () => {
  let otherVertical: string;
  beforeAll(async () => {
    const [vertical] = await w.db.admin<{ id: string }[]>`
      select id from app.vertical where id <> ${w.app.verticalId}
      order by id limit 1`;
    otherVertical = vertical!.id;
    await w.db.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${w.users.lead.id}, 'HEAD_HR', ${otherVertical})`;
    w.users.lead.roles.push({ role: 'HEAD_HR', verticalId: otherVertical });
  });
  afterAll(async () => {
    await w.db.admin`delete from app.user_role
      where user_id = ${w.users.lead.id} and role = 'HEAD_HR'`;
    w.users.lead.roles.pop();
  });

  it('refuses the override of a Team Lead who is Head HR elsewhere', async () => {
    await refused(
      pass('lead', { at: DAY_30, comment: SECRET }),
      ConflictError,
      'PROBATION_MIN_30_DAYS',
    );
    await expect(pass('lead', { at: DAY_31 })).resolves.toMatchObject({
      stage: 'PROBATION_PASSED',
    });
  });

  it('refuses the fail after the end for the same user', async () => {
    await refused(
      fail('lead', { at: DAY_AFTER, comment: SECRET }),
      ConflictError,
      'PROBATION_ENDED',
    );
  });
});

describe('each action needs its own permission code', () => {
  const without = async (
    permission: PermissionCode,
    run: () => Promise<void>,
  ) => {
    const grants = BUILTIN_ROLES.HEAD_HR as Grant[];
    const saved = [...grants];
    grants.splice(
      0,
      grants.length,
      ...saved.filter((grant) => grant.permission !== permission),
    );
    try {
      await run();
    } finally {
      grants.splice(0, grants.length, ...saved);
    }
  };

  it('refuses a normal pass to a holder of the override only', () =>
    without('probation.pass', async () => {
      await refused(pass('headHr', { at: DAY_31 }), ForbiddenError);
      await expect(
        pass('headHr', { at: DAY_30, comment: SECRET }),
      ).resolves.toMatchObject({ stage: 'PROBATION_PASSED' });
    }));

  it('refuses a fail without probation.fail', () =>
    without('probation.fail', async () => {
      await refused(fail('headHr'), ForbiddenError);
    }));

  it('refuses an override without probation.pass.override', () =>
    without('probation.pass.override', async () => {
      await refused(
        pass('headHr', { at: DAY_30, comment: SECRET }),
        ConflictError,
        'PROBATION_MIN_30_DAYS',
      );
    }));
});

describe('races and replay', () => {
  it('lets exactly one of pass and fail win', async () => {
    const won = await w.oneWinner([
      passProbation(
        w.pooled('lead', DAY_31),
        w.app.id,
        { expectedVersion: 1 },
        randomUUID(),
      ),
      failProbation(
        w.pooled('headHr', DAY_31),
        w.app.id,
        { expectedVersion: 1, reasonCode: 'PROBATION_DISCIPLINE' },
        randomUUID(),
      ),
    ]);
    expect((await row()).status).toBe(won[0] ? 'PASSED' : 'FAILED');
    expect(await events()).toHaveLength(2);
  });

  it.each([
    ['pass', pass],
    ['fail', fail],
  ] as const)('replays %s and refuses a reused key', async (_name, run) => {
    const key = randomUUID();
    const first = await run('lead', { key });
    await expect(run('lead', { key })).resolves.toEqual(first);
    expect(await events()).toHaveLength(2);
    await expect(run('lead', { key, comment: 'інший' })).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('refuses a pass outside PROBATION', async () => {
    await w.db.admin`update app.application set stage = 'OFFER'
      where id = ${w.app.id}`;
    await expect(pass('lead')).rejects.toBeInstanceOf(ConflictError);
    await expect(pass('admin')).rejects.not.toBeInstanceOf(
      InvalidTransitionError,
    );
    expect(await row()).toMatchObject({ status: 'ACTIVE' });
  });
});

describe('events and audit', () => {
  it('writes the pass events, recipients and audit without the comment', async () => {
    await pass('lead', { comment: SECRET });
    const [passed, moved, ...rest] = await events();
    expect(rest).toEqual([]);
    expect(passed).toMatchObject({
      type: 'probation.passed',
      pii: { comment: SECRET },
      payload: {
        probationId: (await row()).id,
        startDate: START_DATE,
        actualEndDate: '2026-12-01',
        plannedEndDate: END_DATE,
        early: true,
        override: false,
        ownerId: w.users.owner.id,
      },
    });
    expect(w.recipients(passed!.payload)).toEqual(['headHr', 'owner']);
    expect(moved).toMatchObject({
      type: 'application.stage_changed',
      pii: null,
      payload: {
        from: 'PROBATION',
        to: 'PROBATION_PASSED',
        via: 'PROBATION_PASS',
      },
    });
    const [audit] = await audits();
    expect(audit).toMatchObject({
      action: 'probation.passed',
      candidateId: w.app.candidateId,
      before: { stage: 'PROBATION', version: 1 },
      after: { stage: 'PROBATION_PASSED', version: 2, override: false },
    });
    expect(
      JSON.stringify([audit, passed!.payload, moved!.payload]),
    ).not.toContain(SECRET);
  });

  it('writes the fail events with the Team Lead and Head Recruiter', async () => {
    await fail('headHr', { comment: SECRET });
    const [failed, moved] = await events();
    expect(failed).toMatchObject({
      type: 'probation.failed',
      pii: { comment: SECRET },
      payload: { reasonCode: 'PROBATION_DISCIPLINE', daysWorked: 31 },
    });
    expect(w.recipients(failed!.payload)).toEqual(
      expect.arrayContaining(['head', 'lead', 'owner']),
    );
    expect(w.recipients(failed!.payload)).not.toContain('headHr');
    expect(moved!.payload).toMatchObject({
      to: 'PROBATION_FAILED',
      via: 'PROBATION_FAIL',
      reasonCode: 'PROBATION_DISCIPLINE',
    });
    const [audit] = await audits();
    expect(audit).toMatchObject({
      action: 'probation.failed',
      after: { reasonCode: 'PROBATION_DISCIPLINE' },
    });
    expect(JSON.stringify(audit)).not.toContain(SECRET);
  });
});

describe('rejection reasons of the fail dialog [ADR-030 §2.4]', () => {
  const list = (actor: Actor) =>
    listRejectionReasons(w.as(actor), { audience: 'PROBATION_FAIL' });

  it.each(ALLOWED)('lists the four reasons for %s', async (actor) => {
    const { items } = await list(actor);
    expect(items.map(({ code }) => code)).toEqual([
      'PROBATION_REQUIREMENTS_NOT_MET',
      'PROBATION_DISCIPLINE',
      'LEFT_VOLUNTARILY',
      'OTHER',
    ]);
    expect(items.at(-1)).toMatchObject({ requiresComment: true });
  });

  it.each(['hr', 'head', 'owner'] as const)(
    'is forbidden for %s',
    async (actor) => {
      await expect(list(actor)).rejects.toBeInstanceOf(ForbiddenError);
    },
  );

  it('is not found for Finance', async () => {
    await expect(list('finance')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('«Вийшли на роботу» [ADR-030 §4.3]', () => {
  const started = async () =>
    (await getDashboardKpi(w.as('admin', DAY_31))).startedThisMonth!;
  const stageChange = (from: string) =>
    w.db.admin`insert into app.entity_event (occurred_at, actor_kind, actor_id,
        type, vertical_id, vacancy_id, candidate_id, application_id,
        subject_type, subject_id, payload)
      values (${new Date(DAY_31)}, 'USER', ${w.users.admin.id},
        'application.stage_changed', ${w.app.verticalId}, ${w.app.vacancyId},
        ${w.app.candidateId}, ${w.app.id}, 'application', ${w.app.id},
        ${w.db.admin.json({ v: 1, from, to: 'PROBATION' })})`;

  it('counts a start from OFFER and not an undo', async () => {
    const before = await started();
    await stageChange('PROBATION_FAILED');
    await stageChange('PROBATION_PASSED');
    expect(await started()).toBe(before);
    await stageChange('OFFER');
    expect(await started()).toBe(before + 1);
  });
});
