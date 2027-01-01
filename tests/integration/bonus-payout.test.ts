import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql as schemaSql } from 'drizzle-orm';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { appendEvents } from '../../server/events';
import {
  markBonusPaid,
  undoBonusPaid,
} from '../../server/services/bonus-payout';
import { syncBonusParts } from '../../server/services/shared/sync-bonus-parts';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;
type Name = keyof VacancyWorld['users'];
const NOW = new Date('2026-12-30T22:30:00Z');

beforeAll(async () => {
  database = await createTemporaryDatabase();
  client = postgres(database.source.DATABASE_URL, { max: 8, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
}, 180_000);
afterAll(async () => {
  await client?.end();
  await database?.drop();
});

function context(
  name: Name = 'finance',
  aal: 'aal1' | 'aal2' = 'aal2',
): RequestContext {
  return {
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext({
      userId: world.users[name] as UserId,
      roles: world.roles[name],
      aal,
      timezone: 'UTC',
    }),
    db,
    clock: fixedClock(NOW),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

async function part(
  options: {
    state?: 'EARNED' | 'PLANNED' | 'CANCELLED' | 'PAID';
    owner?: Name;
    day?: string;
    vertical?: 'v1' | 'v2';
  } = {},
) {
  const {
    state = 'EARNED',
    owner = 'recA',
    day = '2026-12-01',
    vertical = 'v1',
  } = options;
  const id = randomUUID(),
    applicationId = randomUUID(),
    candidateId = randomUUID();
  const vacancyId =
    vertical === 'v1' ? world.v.assignedOpen : world.v.otherAssigned;
  const recipient = state === 'PLANNED' ? null : world.users[owner];
  await database.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into app.candidate (id, vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, created_by)
      values (${candidateId}, ${world.verticals[vertical]}, 'Виплата', 'виплата', ${world.users.recA}, ${world.users.recA}, now(), now(), ${world.users.admin})`;
    await tx`insert into app.application (id, candidate_id, vacancy_id, vertical_id, position_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, created_by, bonus_amount_minor, bonus_scheme, bonus_fixed_at, closed_at)
      values (${applicationId}, ${candidateId}, ${vacancyId}, ${world.verticals[vertical]}, ${world.positions[vertical === 'v1' ? 'p1' : 'p2']}, 'PROBATION_PASSED', 8, ${world.users.recA}, ${world.users.recA}, 'DIRECT', now(), now(), ${world.users.admin}, 100000, 'FULL', '2026-10-01T00:00:00Z', '2026-12-30T10:00:00Z')`;
    await tx`insert into app.probation (application_id, start_date, probation_days, planned_end_date, status, actual_end_date, closed_by, closed_at, created_by)
      values (${applicationId}, '2026-10-01', 90, '2026-12-29', 'PASSED', ${day}, ${world.users.admin}, '2026-12-30T10:00:00Z', ${world.users.admin})`;
    await tx`insert into app.bonus_part (id, application_id, vertical_id, kind, amount_minor, state, expected_on, earned_on, recipient_id, cancelled_at, payout_month, paid_at, paid_by)
      values (${id}, ${applicationId}, ${world.verticals[vertical]}, 'PASS', 100000, ${state}, ${day},
      ${state === 'EARNED' || state === 'PAID' ? day : null}, ${recipient}, ${state === 'CANCELLED' ? NOW : null},
      ${state === 'PAID' ? '2026-12-01' : null}, ${state === 'PAID' ? NOW : null}, ${state === 'PAID' ? world.users.admin : null})`;
  });
  return { id, applicationId, candidateId, vacancyId };
}
const mark = (
  ids: string[],
  key = randomUUID(),
  ctx = context(),
  month?: string,
) =>
  markBonusPaid(
    ctx,
    { partIds: ids, ...(month && { payoutMonth: month }) },
    key,
  );
const undo = (
  ids: string[],
  key = randomUUID(),
  ctx = context(),
  reason = 'Помилкова позначка',
) => undoBonusPaid(ctx, { partIds: ids, reason }, key);
async function state(id: string) {
  const [row] =
    await database.admin`select state, payout_month::text, paid_at, paid_by, amount_minor::text, earned_on::text, recipient_id from app.bonus_part where id = ${id}`;
  return row!;
}
async function counts(ids: string[]) {
  const [row] = await database.admin`select
    (select count(*)::int from app.entity_event where subject_id in ${database.admin(ids)}) as events,
    (select count(*)::int from app.audit_log where request_id in (select request_id from app.entity_event where subject_id in ${database.admin(ids)})) as audits`;
  return row;
}

describe('bonus payout transaction [BONUS-13, STAT-08, D308]', () => {
  it('marks and undoes the full 200-part batch with one audit per action', async () => {
    const rows = [];
    for (let index = 0; index < 200; index++) rows.push(await part());
    const ids = rows.map(({ id }) => id);
    const started = performance.now();
    expect((await mark(ids)).items).toHaveLength(200);
    const paidMs = performance.now() - started;
    expect(paidMs).toBeLessThan(120);
    expect(
      (await undo(ids)).items.every(({ state }) => state === 'EARNED'),
    ).toBe(true);
    expect(await counts(ids)).toEqual({ events: 400, audits: 2 });
  });

  it('validates the whole event batch before any insert and links private reasons to their parts', async () => {
    const a = await part({ state: 'PAID' }),
      b = await part({ state: 'PAID' });
    const drafts = [a, b].map((row, index) => ({
      type: 'bonus.payment_undone' as const,
      subjectType: 'bonus_part',
      subjectId: row.id,
      sensitivity: 'BONUS' as const,
      pii: { reason: `Причина ${index}` },
      payload: {
        partId: row.id,
        kind: 'PASS' as const,
        amountMinor: '100000',
        payoutMonth: '2026-12',
        recipientUserIds: [world.users.recA],
      },
    }));
    await expect(
      appendEvents(db, context(), [
        drafts[0]!,
        { ...drafts[1]!, pii: { reason: '' } },
      ]),
    ).rejects.toThrow();
    await expect(
      appendEvents(db, context(), [drafts[0]!, drafts[0]!]),
    ).rejects.toThrow('distinct type and subject');
    expect(await counts([a.id, b.id])).toEqual({ events: 0, audits: 0 });
    const eventIds = await db.transaction((tx) =>
      appendEvents(tx, context(), drafts),
    );
    expect(eventIds).toHaveLength(2);
    const rows =
      await database.admin`select e.subject_id, p.data from app.entity_event e join app.entity_event_pii p on p.event_id=e.id where e.subject_id in ${database.admin([a.id, b.id])} order by e.id`;
    expect(rows.map((row) => [row.subject_id, row.data.reason])).toEqual([
      [a.id, 'Причина 0'],
      [b.id, 'Причина 1'],
    ]);
  });

  it('marks both verticals, freezes payer/time, and returns only bonus fields', async () => {
    const a = await part(),
      b = await part({ vertical: 'v2' });
    const result = await mark([a.id, b.id]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      state: 'PAID',
      amountMinor: '100000',
      earnedOn: '2026-12-01',
      payoutMonth: '2026-12',
      paidAt: NOW.toISOString(),
      paidBy: world.users.finance,
    });
    expect(JSON.stringify(result)).not.toMatch(
      /candidateId|applicationId|vacancyId|reason|phone|email/,
    );
    expect(await counts([a.id, b.id])).toEqual({ events: 2, audits: 1 });
    const events =
      await database.admin`select sensitivity, payload from app.entity_event where subject_id in ${database.admin([a.id, b.id])} order by id`;
    expect(
      events.every(
        (e) =>
          e.sensitivity === 'BONUS' &&
          e.payload.recipientUserIds[0] === world.users.recA,
      ),
    ).toBe(true);
  });

  it('uses the Kyiv month at UTC month end, regardless of user timezone', async () => {
    const a = await part();
    const ctx = {
      ...context(),
      clock: fixedClock(new Date('2026-12-31T22:30:00Z')),
    };
    expect((await mark([a.id], randomUUID(), ctx)).items[0]!.payoutMonth).toBe(
      '2027-01',
    );
  });

  it.each(['2026-11', '2027-02'])(
    'rejects out-of-window month %s without writes',
    async (month) => {
      const a = await part();
      await expect(
        mark([a.id], randomUUID(), context(), month),
      ).rejects.toMatchObject({ status: 400 });
      expect((await state(a.id)).state).toBe('EARNED');
      expect(await counts([a.id])).toEqual({ events: 0, audits: 0 });
    },
  );
  it('allows the earning month and next month', async () => {
    const a = await part({ day: '2026-11-01' }),
      b = await part();
    expect(
      (await mark([a.id], randomUUID(), context(), '2026-11')).items[0]!
        .payoutMonth,
    ).toBe('2026-11');
    expect(
      (await mark([b.id], randomUUID(), context(), '2027-01')).items[0]!
        .payoutMonth,
    ).toBe('2027-01');
  });

  it.each(['PLANNED', 'CANCELLED', 'PAID'] as const)(
    'rejects a mixed batch containing %s atomically',
    async (badState) => {
      const a = await part(),
        b = await part({ state: badState });
      await expect(mark([a.id, b.id])).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      expect((await state(a.id)).state).toBe('EARNED');
      expect(await counts([a.id, b.id])).toEqual({ events: 0, audits: 0 });
    },
  );
  it('missing id refuses the entire batch', async () => {
    const a = await part();
    await expect(mark([a.id, randomUUID()])).rejects.toMatchObject({
      status: 404,
    });
    expect((await state(a.id)).state).toBe('EARNED');
  });

  it.each(['head', 'recA', 'hr', 'tlA', 'nobody'] as const)(
    'refuses actor %s before writing',
    async (actor) => {
      const a = await part();
      await expect(
        mark([a.id], randomUUID(), context(actor)),
      ).rejects.toMatchObject({
        status: actor === 'head' || actor === 'recA' ? 403 : 404,
      });
    },
  );
  it.each(['admin', 'finance'] as const)(
    'requires 2FA for %s',
    async (actor) => {
      const a = await part();
      await expect(
        mark([a.id], randomUUID(), context(actor, 'aal1')),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
    },
  );
  it.each(['admin', 'finance'] as const)(
    'prevents %s self-benefit for mark and undo, including mixed batches',
    async (actor) => {
      const a = await part(),
        own = await part({ owner: actor });
      await expect(
        mark([a.id, own.id], randomUUID(), context(actor)),
      ).rejects.toMatchObject({ status: 403, code: 'SELF_BENEFIT_FORBIDDEN' });
      await mark(
        [own.id],
        randomUUID(),
        context(actor === 'admin' ? 'finance' : 'admin'),
      );
      await expect(
        undo([own.id], randomUUID(), context(actor)),
      ).rejects.toMatchObject({ status: 403, code: 'SELF_BENEFIT_FORBIDDEN' });
      expect((await state(a.id)).state).toBe('EARNED');
    },
  );

  it('undo clears only payment fields and stores its reason privately', async () => {
    const a = await part();
    await mark([a.id]);
    const result = await undo([a.id]);
    expect(result.items[0]).toMatchObject({
      state: 'EARNED',
      amountMinor: '100000',
      earnedOn: '2026-12-01',
      payoutMonth: null,
      paidAt: null,
      paidBy: null,
    });
    const rows =
      await database.admin`select e.type, e.payload, p.data from app.entity_event e left join app.entity_event_pii p on p.event_id=e.id where e.subject_id=${a.id} order by e.id`;
    expect(rows.map((r) => r.type)).toEqual([
      'bonus.paid',
      'bonus.payment_undone',
    ]);
    expect(rows[1]!.data).toEqual({ reason: 'Помилкова позначка' });
    expect(rows[1]!.payload).not.toHaveProperty('reason');
    expect(rows[1]!.payload.payoutMonth).toBe('2026-12');
  });
  it('rejects undo on a batch with an earned part', async () => {
    const a = await part({ state: 'PAID' }),
      b = await part();
    await expect(undo([a.id, b.id])).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
    expect((await state(a.id)).state).toBe('PAID');
  });

  it('replays the immutable original result after undo and at a later month', async () => {
    const a = await part(),
      b = await part(),
      key = randomUUID();
    const first = {
      ...context(),
      clock: fixedClock(new Date('2026-12-31T21:30:00Z')),
    };
    const paid = await mark([b.id, a.id], key, first);
    await undo([a.id, b.id], randomUUID(), first);
    const later = {
      ...context(),
      clock: fixedClock(new Date('2027-01-01T10:00:00Z')),
    };
    expect(await mark([a.id, b.id], key, later)).toEqual(paid);
    expect((await state(a.id)).state).toBe('EARNED');
    expect(await counts([a.id, b.id])).toEqual({ events: 4, audits: 2 });
  });
  it('replays undo after repaying without altering the new payment', async () => {
    const a = await part();
    await mark([a.id]);
    const key = randomUUID(),
      original = await undo([a.id], key);
    await mark([a.id], randomUUID(), context('admin'), '2027-01');
    expect(await undo([a.id], key)).toEqual(original);
    expect((await state(a.id)).state).toBe('PAID');
  });
  it('rejects a reused key with different body and rechecks replay rights', async () => {
    const a = await part(),
      key = randomUUID();
    await mark([a.id], key);
    await expect(mark([a.id], key, context(), '2027-01')).rejects.toMatchObject(
      { code: 'IDEMPOTENCY_KEY_REUSED' },
    );
    await expect(
      mark([a.id], key, context('finance', 'aal1')),
    ).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
  });
  it('deduplicates simultaneous identical submissions', async () => {
    const a = await part(),
      key = randomUUID();
    const [first, second] = await Promise.all([
      mark([a.id], key),
      mark([a.id], key),
    ]);
    expect(first).toEqual(second);
    expect(await counts([a.id])).toEqual({ events: 1, audits: 1 });
  });
  it('serializes Admin/Finance overlapping batches in canonical order', async () => {
    const a = await part(),
      b = await part();
    const answers = await Promise.allSettled([
      mark([a.id, b.id]),
      mark([b.id, a.id], randomUUID(), context('admin')),
    ]);
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(answers.filter((a) => a.status === 'rejected')).toMatchObject([
      { reason: { code: 'INVALID_TRANSITION' } },
    ]);
    expect(await counts([a.id, b.id])).toEqual({ events: 2, audits: 1 });
  });
  it('allows inactive recipients and soft-deleted candidates/vacancies', async () => {
    const a = await part({ owner: 'recD' });
    await database.admin.begin(async (tx) => {
      await tx`set local session_replication_role=replica`;
      await tx`update app.app_user set is_active=false, deactivated_at=now() where id=${world.users.recD}`;
      await tx`update app.candidate set deleted_at=now(), deleted_by=${world.users.admin}, delete_reason='Payout fixture' where id=${a.candidateId}`;
      await tx`update app.vacancy set status='FILLED', closed_at=now(), deleted_at=now(), deleted_by=${world.users.admin}, delete_reason='Payout fixture' where id=${a.vacancyId}`;
    });
    expect((await mark([a.id])).items[0]!.state).toBe('PAID');
  });
  it('rolls back parts, events, PII and idempotency when audit insert fails', async () => {
    const a = await part(),
      key = randomUUID();
    const ctx = { ...context(), ip: 'invalid-ip' };
    await expect(mark([a.id], key, ctx)).rejects.toBeDefined();
    expect((await state(a.id)).state).toBe('EARNED');
    expect(await counts([a.id])).toEqual({ events: 0, audits: 0 });
    await mark([a.id], key);
    const paid = await state(a.id),
      undoKey = randomUUID();
    await expect(undo([a.id], undoKey, ctx)).rejects.toBeDefined();
    expect(await state(a.id)).toEqual(paid);
    const [privateCount] =
      await database.admin`select count(*)::int as n from app.entity_event_pii p join app.entity_event e on e.id=p.event_id where e.subject_id=${a.id}`;
    expect(privateCount!.n).toBe(0);
  });

  it.each([true, false])(
    'serializes real payout events with pass undo, paid commits first=%s',
    async (paidFirst) => {
      const a = await part();
      const payoutClient = postgres(database.source.DATABASE_URL, {
        max: 1,
        prepare: false,
      });
      const payoutDb = drizzle(payoutClient, { schema });
      const [session] = await payoutClient`select pg_backend_pid() as pid`;
      let release!: () => void;
      let ready!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const started = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const undoPass = async (
        tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
      ) => {
        await tx.execute(
          schemaSql`select id from app.application where id=${a.applicationId} for update`,
        );
        await tx.execute(
          schemaSql`update app.probation set status='ACTIVE', actual_end_date=null, closed_by=null, closed_at=null where application_id=${a.applicationId}`,
        );
        await tx.execute(
          schemaSql`update app.application set stage='PROBATION', closed_at=null where id=${a.applicationId}`,
        );
        await syncBonusParts(tx, context('admin'), a.applicationId);
      };
      const locked = db.transaction(async (tx) => {
        if (paidFirst) {
          await mark([a.id], randomUUID(), { ...context(), db: tx });
        } else {
          await tx.execute(
            schemaSql`select id from app.application where id=${a.applicationId} for update`,
          );
        }
        ready();
        await gate;
        if (!paidFirst) await undoPass(tx);
      });
      await started;
      const contender = paidFirst
        ? payoutDb.transaction(undoPass)
        : mark([a.id], randomUUID(), { ...context(), db: payoutDb });
      const settled = Promise.allSettled([locked, contender]);
      try {
        try {
          await vi.waitFor(
            async () => {
              const [row] =
                await database.admin`select cardinality(pg_blocking_pids(${session!.pid})) > 0 as blocked`;
              expect(row!.blocked).toBe(true);
            },
            { timeout: 3000, interval: 10 },
          );
        } finally {
          release();
        }
        const outcomes = await settled;
        expect(outcomes[0]!.status).toBe('fulfilled');
        if (paidFirst) {
          expect(outcomes[1]!.status).toBe('fulfilled');
          expect((await state(a.id)).state).toBe('PAID');
          expect(await counts([a.id])).toEqual({ events: 1, audits: 1 });
        } else {
          expect(outcomes[1]).toMatchObject({
            status: 'rejected',
            reason: { code: 'INVALID_TRANSITION' },
          });
          expect((await state(a.id)).state).toBe('PLANNED');
          expect(await counts([a.id])).toEqual({ events: 0, audits: 0 });
        }
      } finally {
        release();
        await settled;
        await payoutClient.end();
      }
    },
  );
});
