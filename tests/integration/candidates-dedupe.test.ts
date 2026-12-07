import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { fixedClock } from '../../server/domain/clock';
import { ConflictError } from '../../server/http/errors';
import { createCandidate } from '../../server/services/candidate-create';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let runtimePool: postgres.Sql;
let adminPool: postgres.Sql;
const appDb = () => drizzle(runtimePool, { schema });
const adminDb = () => drizzle(adminPool, { schema });
const openPool = (url: string) =>
  postgres(url, { max: 4, prepare: false, onnotice: () => {} });
const GAMBLING = DEMO_VERTICALS.gambling;
const BASE = new Date(FIXED_CLOCK_ISO);
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const userId = (email: string) => demoId(`user:${email}`);

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  runtimePool = openPool(db.source.DATABASE_URL);
  adminPool = openPool(db.source.DATABASE_MIGRATION_URL);
  await adminPool`update app.app_user set activated_at = ${BASE} where activated_at is null and is_active`;
}, 120_000);
afterAll(async () => {
  await Promise.all([runtimePool?.end(), adminPool?.end()]);
  await db.drop();
});

function context(email: string): RequestContext {
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: buildAuthContext({
      userId: userId(email) as UserId,
      roles: DEMO_USERS.find((user) => user.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(BASE),
  };
}

const newBody = (email: string) =>
  createCandidateSchema.parse({
    verticalId: GAMBLING,
    fullName: 'Конкурентний Кандидат',
    email,
  });

async function waitForBlockedInsert() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const waiting = await adminPool`select 1 from pg_locks l
      join pg_database d on d.oid = l.database
      where d.datname = current_database() and not l.granted`;
    if (waiting.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The create never reached the unique index');
}

describe('duplicate that wins the race to the unique index [CAND-02, D49, N-10]', () => {
  it.each([
    [REC2, 'HIDDEN'],
    [HEAD, 'VISIBLE'],
  ] as const)(
    '%s sees %s when the other create commits between the check and the insert, and nothing is left behind',
    async (email, match) => {
      const address = `race.${randomUUID()}@example.com`;
      const winnerId = randomUUID();
      let commit!: () => void;
      const gate = new Promise<void>((resolve) => (commit = resolve));
      let inserted!: () => void;
      const ready = new Promise<void>((resolve) => (inserted = resolve));
      const winner = adminDb().transaction(async (tx) => {
        await tx.insert(schema.candidate).values({
          id: winnerId,
          verticalId: GAMBLING,
          fullName: 'Переможець гонки',
          email: address,
          emailNormalized: address,
          sourcerId: userId(REC1),
          ownerId: userId(REC1),
          sourcerSince: BASE,
          lastActivityAt: BASE,
          createdBy: userId(REC1),
          createdAt: BASE,
          updatedAt: BASE,
        });
        inserted();
        await gate;
      });
      await Promise.race([ready, winner]);
      const key = randomUUID();
      const loser = createCandidate(context(email), newBody(address), key).then(
        () => null,
        (error: unknown) => error,
      );
      try {
        await waitForBlockedInsert();
      } finally {
        commit();
      }
      await winner;

      const error = await loser;
      expect(error).toBeInstanceOf(ConflictError);
      expect(error).toMatchObject({
        code: 'DUPLICATE_CANDIDATE',
        details:
          match === 'VISIBLE' ? { match, candidateId: winnerId } : { match },
      });
      const rows = await adminDb()
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(eq(schema.candidate.emailNormalized, address));
      expect(rows).toEqual([{ id: winnerId }]);
      const claims = await adminDb()
        .select({ id: schema.idempotencyKey.id })
        .from(schema.idempotencyKey)
        .where(eq(schema.idempotencyKey.key, key));
      expect(claims).toHaveLength(0);
      const events = await adminDb()
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.candidateId, winnerId));
      expect(events).toHaveLength(0);
      const audits = await adminDb()
        .select({ details: schema.auditLog.details })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorId, userId(email)),
            eq(schema.auditLog.action, 'candidate.duplicate_blocked'),
          ),
        );
      expect(audits).toEqual([{ details: { match } }]);
    },
  );

  it('creates exactly one candidate when two recruiters save the same new email together', async () => {
    const email = `pair.${randomUUID()}@example.com`;
    const results = await Promise.allSettled([
      createCandidate(context(REC1), newBody(email), randomUUID()),
      createCandidate(context(REC2), newBody(email), randomUUID()),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected');
    expect(refused?.reason).toBeInstanceOf(ConflictError);
    expect(refused?.reason).toMatchObject({
      code: 'DUPLICATE_CANDIDATE',
      details: { match: 'HIDDEN' },
    });
    const rows = await adminDb()
      .select({ id: schema.candidate.id })
      .from(schema.candidate)
      .where(eq(schema.candidate.emailNormalized, email));
    expect(rows).toHaveLength(1);
  });
});
