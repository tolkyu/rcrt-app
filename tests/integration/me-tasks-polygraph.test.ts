import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MyTasks } from '../../lib/schemas/tasks';
import {
  polygraphQueueSchema,
  type PolygraphQueue,
} from '../../lib/schemas/polygraph-queue';
import { polygraphQueueQuerySchema } from '../../lib/schemas/polygraph-queue';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { listPolygraphQueue } from '../../server/services/polygraph-queue';
import {
  addUser,
  type Args,
  type Identity,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { FUTURE, PAST, polygraphWorld } from '../support/polygraph-queue-world';
import { at, tasksRoute } from '../support/tasks-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

const NOW = '2026-11-16T09:00:00Z';
const SECRET =
  /PASSED|FAILED|NOT_CONFIRMED|outcome|comment|result|Прихована|fileId/;

function queueRoute(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: () => undefined,
  });
  const handler = defineRoute(
    {
      method: 'GET',
      path: '/polygraph/queue',
      operationId: 'listPolygraphQueue',
      permission: 'application.read',
      requireGrant: ['polygraph.assign', 'polygraph.assign.self'],
      summary: 'Queue',
      tags: ['Polygraph'],
      query: polygraphQueueQuerySchema,
      response: polygraphQueueSchema,
      errors: [403, 404],
    },
    (ctx, { query }) => listPolygraphQueue(ctx, query),
  );
  return async (cursor?: string) => {
    const response = await handler(
      new Request(
        `${TEST_APP_URL}/api/v1/polygraph/queue${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
      ),
      { params: Promise.resolve({}) },
    );
    const text = await response.text();
    return {
      status: response.status,
      text,
      body:
        response.status === 200 ? (JSON.parse(text) as PolygraphQueue) : null,
    };
  };
}

const polygraphTasks = (body: MyTasks | null) =>
  (body?.items ?? [])
    .filter((item) => item.kind.startsWith('POLYGRAPH_'))
    .map((item) => `${item.kind}:${item.applicationId}`)
    .sort();
const expected = (...pairs: [string, { id: string }][]) =>
  pairs.map(([kind, application]) => `${kind}:${application.id}`).sort();
const ids = (body: PolygraphQueue | null) =>
  body?.items.map((item) => item.applicationId);

describe('«Мої задачі»: polygraph tasks [UI-01, D88, D208, D252]', () => {
  it('gives the assigned HR schedule, upload, correction and new-date tasks and nothing of another HR', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const other = await addUser(args, 'HR', w.verticalId);
      const assigned = await w.placed({
        status: 'ASSIGNED',
        hrUserId: w.hr.id,
      });
      const due = await w.placed({ status: 'SCHEDULED', hrUserId: w.hr.id });
      await w.placed({
        status: 'SCHEDULED',
        hrUserId: w.hr.id,
        scheduledAt: FUTURE,
      });
      const returned = await w.placed({
        status: 'RESULT_RETURNED',
        hrUserId: w.hr.id,
      });
      const noShow = await w.placed({ status: 'NO_SHOW', hrUserId: w.hr.id });
      await w.placed({ status: 'PENDING_REVIEW', hrUserId: w.hr.id });
      await w.placed({ status: 'PASSED', hrUserId: w.hr.id });
      await w.placed({});
      await w.placed({ status: 'ASSIGNED', hrUserId: other.id });
      await at(args, NOW);
      const { body, text } = await tasksRoute(args, w.hr.identity)();
      expect(polygraphTasks(body)).toEqual(
        expected(
          ['POLYGRAPH_SCHEDULE', assigned],
          ['POLYGRAPH_UPLOAD', due],
          ['POLYGRAPH_UPLOAD', returned],
          ['POLYGRAPH_RESCHEDULE', noShow],
        ),
      );
      expect(text).not.toMatch(SECRET);
    });
  });

  it('gives Head HR assign, review and after-fail tasks, only for the latest attempt', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const free = await w.placed({});
      const review = await w.placed({
        status: 'PENDING_REVIEW',
        hrUserId: w.hr.id,
      });
      const failed = await w.placed({ status: 'FAILED', hrUserId: w.hr.id });
      const unconfirmed = await w.placed({
        status: 'NOT_CONFIRMED',
        hrUserId: w.hr.id,
      });
      const retaken = await w.placed({ status: 'FAILED', hrUserId: w.hr.id });
      await w.attempt(retaken.id, {
        attemptNo: 2,
        status: 'ASSIGNED',
        hrUserId: w.hr.id,
      });
      await w.placed({ status: 'PASSED', hrUserId: w.hr.id });
      await at(args, NOW);
      const { body, text } = await tasksRoute(args, w.headHr.identity)();
      expect(polygraphTasks(body)).toEqual(
        expected(
          ['POLYGRAPH_ASSIGN', free],
          ['POLYGRAPH_REVIEW', review],
          ['POLYGRAPH_AFTER_FAIL', failed],
          ['POLYGRAPH_AFTER_FAIL', unconfirmed],
        ),
      );
      expect(text).not.toMatch(/"(outcome|comment|result)"/);
    });
  });

  it('shows «Призначте …» only while the vacancy is open and no new-date task on a cancelled one [D208, D240]', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const vacancyId = await w.extraVacancy();
      const heldFree = await w.placed({}, { vacancyId });
      const heldAssigned = await w.placed(
        { status: 'ASSIGNED', hrUserId: w.hr.id },
        { vacancyId },
      );
      const heldDue = await w.placed(
        { status: 'SCHEDULED', hrUserId: w.hr.id },
        { vacancyId },
      );
      const heldNoShow = await w.placed(
        { status: 'NO_SHOW', hrUserId: w.hr.id },
        { vacancyId },
      );
      await w.vacancyWith('ON_HOLD', heldFree.id);
      await at(args, NOW);
      const hr = tasksRoute(args, w.hr.identity);
      const head = tasksRoute(args, w.headHr.identity);
      expect(polygraphTasks((await head()).body)).toEqual([]);
      expect(polygraphTasks((await hr()).body)).toEqual(
        expected(
          ['POLYGRAPH_UPLOAD', heldDue],
          ['POLYGRAPH_RESCHEDULE', heldNoShow],
        ),
      );
      await w.vacancyWith('CANCELLED', heldAssigned.id);
      expect(polygraphTasks((await hr()).body)).toEqual(
        expected(['POLYGRAPH_UPLOAD', heldDue]),
      );
    });
  });

  it('gives no polygraph task to any other role, and Finance gets 404', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      await w.placed({});
      await w.placed({ status: 'PENDING_REVIEW', hrUserId: w.hr.id });
      await w.placed({ status: 'FAILED', hrUserId: w.hr.id });
      await at(args, NOW);
      for (const identity of [
        args.identity,
        w.head.identity,
        w.teamLead.identity,
        w.admin.identity,
      ]) {
        const { status, body } = await tasksRoute(args, identity)();
        expect(status).toBe(200);
        expect(polygraphTasks(body)).toEqual([]);
      }
      expect((await tasksRoute(args, w.finance.identity)()).status).toBe(404);
    });
  });

  it('keeps each role of a two-role user inside its own vertical', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const person = await addUser(args, 'HR', w.verticalId);
      const foreign = {
        vacancyId: w.foreignVacancy,
        verticalId: w.otherVertical,
        positionId: w.foreignPosition,
        teamLeadId: w.foreignLead.id,
      };
      await w.grant(person.id, 'HEAD_HR', w.otherVertical);
      const own = await w.placed({ status: 'ASSIGNED', hrUserId: person.id });
      await w.placed({});
      await w.placed({ status: 'PENDING_REVIEW', hrUserId: w.hr.id });
      const free = await w.placed({}, foreign);
      await at(args, NOW);
      expect(
        polygraphTasks((await tasksRoute(args, person.identity)()).body),
      ).toEqual(
        expected(['POLYGRAPH_SCHEDULE', own], ['POLYGRAPH_ASSIGN', free]),
      );
      const recruiterAndHr = await addUser(args, 'RECRUITER', w.verticalId);
      await w.grant(recruiterAndHr.id, 'HR', w.otherVertical);
      const read = tasksRoute(args, recruiterAndHr.identity);
      expect(polygraphTasks((await read()).body)).toEqual([]);
      expect(
        ids((await queueRoute(args, recruiterAndHr.identity)()).body),
      ).toEqual([free.id]);
    });
  });

  it('moves the task of a deactivated assignee to the new one [ROLE-06]', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const gone = await addUser(args, 'HR', w.verticalId, { active: false });
      const row = await w.placed({ status: 'ASSIGNED', hrUserId: gone.id });
      await at(args, NOW);
      const hr = tasksRoute(args, w.hr.identity);
      expect(polygraphTasks((await hr()).body)).toEqual([]);
      expect(ids((await queueRoute(args, w.hr.identity)()).body)).toEqual([]);
      await args.ctx.db
        .update(schema.polygraph)
        .set({ hrUserId: w.hr.id })
        .where(eq(schema.polygraph.applicationId, row.id));
      expect(polygraphTasks((await hr()).body)).toEqual(
        expected(['POLYGRAPH_SCHEDULE', row]),
      );
    });
  });
});

describe('GET /api/v1/polygraph/queue [UI-01, D252]', () => {
  it('lists own and unassigned attempts for HR by session time, then by entry to the stage', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const other = await addUser(args, 'HR', w.verticalId);
      const entry = (day: number) => ({
        application: {
          stageEnteredAt: new Date(
            `2026-11-${String(day).padStart(2, '0')}T08:00:00.000Z`,
          ),
        },
      });
      const lateEntry = await w.placed({}, entry(12));
      const earlyEntry = await w.placed({}, entry(10));
      const later = await w.placed(
        { status: 'SCHEDULED', hrUserId: w.hr.id, scheduledAt: FUTURE },
        entry(9),
      );
      const sooner = await w.placed(
        { status: 'PENDING_REVIEW', hrUserId: w.hr.id, scheduledAt: PAST },
        entry(13),
      );
      await w.placed({ status: 'ASSIGNED', hrUserId: other.id });
      await w.placed({ status: 'FAILED', hrUserId: w.hr.id });
      await w.placed(
        {},
        {
          vacancyId: w.foreignVacancy,
          verticalId: w.otherVertical,
          positionId: w.foreignPosition,
          teamLeadId: w.foreignLead.id,
        },
      );
      await at(args, NOW);
      const { body, text } = await queueRoute(args, w.hr.identity)();
      expect(ids(body)).toEqual([
        sooner.id,
        later.id,
        earlyEntry.id,
        lateEntry.id,
      ]);
      expect(body?.items.map((item) => [item.state, item.hrName])).toEqual([
        ['AWAITING_REVIEW', 'Користувач HR'],
        ['SCHEDULED', 'Користувач HR'],
        ['UNASSIGNED', null],
        ['UNASSIGNED', null],
      ]);
      expect(body?.items[0]?.vacancyNumber).toMatch(/^V-\d{4,}$/);
      expect(body?.nextCursor).toBeNull();
      expect(body?.nothingToReview).toBe(false);
      expect(text).not.toMatch(SECRET);
    });
  });

  it('lists unassigned and then waiting for review for Head HR, and tells an empty queue from an empty stage', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const head = queueRoute(args, w.headHr.identity);
      await at(args, NOW);
      expect((await head()).body).toEqual({
        items: [],
        nextCursor: null,
        nothingToReview: false,
      });
      const waiting = await w.placed({
        status: 'PENDING_REVIEW',
        hrUserId: w.hr.id,
      });
      const scheduled = await w.placed({
        status: 'SCHEDULED',
        hrUserId: w.hr.id,
      });
      const free = await w.placed({});
      expect(ids((await head()).body)).toEqual([free.id, waiting.id]);
      await args.ctx.db
        .update(schema.polygraph)
        .set({ status: 'ASSIGNED', hrUserId: w.hr.id })
        .where(eq(schema.polygraph.applicationId, free.id));
      await args.ctx.db
        .update(schema.polygraph)
        .set({ status: 'SCHEDULED' })
        .where(eq(schema.polygraph.applicationId, waiting.id));
      expect((await head()).body).toEqual({
        items: [],
        nextCursor: null,
        nothingToReview: true,
      });
      expect(scheduled.id).toBeTruthy();
    });
  });

  it('refuses every other role with the order of refusal and hides deleted records', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const vacancyId = await w.extraVacancy();
      const candidateGone = await w.placed({});
      const vacancyGone = await w.placed({}, { vacancyId });
      await at(args, NOW);
      for (const identity of [
        args.identity,
        w.head.identity,
        w.teamLead.identity,
        w.admin.identity,
      ])
        expect((await queueRoute(args, identity)()).status).toBe(403);
      expect((await queueRoute(args, w.finance.identity)()).status).toBe(404);
      const hr = queueRoute(args, w.hr.identity);
      expect(ids((await hr()).body)).toHaveLength(2);
      await args.ctx.db
        .update(schema.candidate)
        .set({ deletedAt: PAST, deletedBy: w.head.id, deleteReason: 'тест' })
        .where(eq(schema.candidate.id, candidateGone.candidateId));
      await args.ctx.db
        .update(schema.vacancy)
        .set({ deletedAt: PAST, deletedBy: w.head.id, deleteReason: 'тест' })
        .where(eq(schema.vacancy.id, vacancyId));
      expect(ids((await hr()).body)).not.toContain(vacancyGone.id);
      expect(ids((await hr()).body)).toEqual([]);
      expect((await hr('x')).status).toBe(400);
    });
  });

  it('pages 30 rows without a gap or a repeat', async () => {
    await fixture.run(async (args) => {
      const w = await polygraphWorld(args);
      const all: string[] = [];
      for (let index = 0; index < 32; index++)
        all.push(
          (
            await w.placed(
              index % 2
                ? {}
                : { status: 'SCHEDULED', hrUserId: w.hr.id, scheduledAt: PAST },
            )
          ).id,
        );
      await at(args, NOW);
      const hr = queueRoute(args, w.hr.identity);
      const first = await hr();
      expect(first.body?.items).toHaveLength(30);
      const second = await hr(first.body!.nextCursor!);
      expect(second.body?.nextCursor).toBeNull();
      expect([...ids(first.body)!, ...ids(second.body)!].sort()).toEqual(
        [...all].sort(),
      );
    });
  });
});
