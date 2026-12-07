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
import { ConflictError, RateLimitedError } from '../../server/http/errors';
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
const RECC = 'recruiter.crypto@demo';
const CRYPTO = DEMO_VERTICALS.crypto;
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

function context(email: string, at: Date = BASE): RequestContext {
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
    clock: fixedClock(at),
  };
}

const newBody = (email: string, verticalId: string = GAMBLING) =>
  createCandidateSchema.parse({
    verticalId,
    fullName: 'Конкурентний Кандидат',
    email,
  });

async function seedTargets(
  prefix: string,
  count: number,
  verticalId: string,
  owner: string,
) {
  await adminDb()
    .insert(schema.candidate)
    .values(
      Array.from({ length: count }, (_, i) => {
        const address = `${prefix}.${i}@example.com`;
        return {
          verticalId,
          fullName: `Ціль ${prefix} ${i}`,
          email: address,
          emailNormalized: address,
          sourcerId: userId(owner),
          ownerId: userId(owner),
          sourcerSince: BASE,
          lastActivityAt: BASE,
          createdBy: userId(owner),
          createdAt: BASE,
          updatedAt: BASE,
        };
      }),
    );
  return (i: number) => `${prefix}.${i}@example.com`;
}

const outcome = (run: () => Promise<unknown>) =>
  run().then(
    () => null,
    (error: unknown) => error,
  );

async function waitForBlockedInsert() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const waiting = await adminPool`select 1 from pg_locks l
      join pg_stat_activity a on a.pid = l.pid
      where a.datname = current_database() and not l.granted`;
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

describe('hidden-match cap under a burst [CAND-02, D140, SEC-TC-21]', () => {
  it('lets one of 30 parallel creates take the last slot at count 19 and refuses the other 29', async () => {
    const email = await seedTargets(
      `burst${randomUUID().slice(0, 8)}`,
      49,
      GAMBLING,
      REC1,
    );
    for (let i = 0; i < 19; i++)
      expect(
        await outcome(() =>
          createCandidate(
            context(RECC),
            newBody(email(i), CRYPTO),
            randomUUID(),
          ),
        ),
      ).toMatchObject({
        code: 'DUPLICATE_CANDIDATE',
        details: { match: 'HIDDEN' },
      });
    const later = new Date(BASE.getTime() + 120_000);
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        createCandidate(
          context(RECC, later),
          newBody(email(19 + i), CRYPTO),
          randomUUID(),
        ),
      ),
    );
    const reasons = results.map((result) =>
      result.status === 'rejected' ? (result.reason as unknown) : null,
    );
    expect(reasons.filter((r) => r instanceof ConflictError)).toHaveLength(1);
    expect(reasons.filter((r) => r instanceof RateLimitedError)).toHaveLength(
      29,
    );
  });

  it('keeps the count for VISIBLE answers and creates without a match, so 20 HIDDEN answers still fit', async () => {
    const own = await seedTargets(
      `own${randomUUID().slice(0, 8)}`,
      1,
      GAMBLING,
      REC1,
    );
    const hidden = await seedTargets(
      `far${randomUUID().slice(0, 8)}`,
      1,
      CRYPTO,
      RECC,
    );
    for (let i = 0; i < 5; i++) {
      await createCandidate(
        context(HEAD),
        newBody(`fresh.${randomUUID()}@example.com`),
        randomUUID(),
      );
      expect(
        await outcome(() =>
          createCandidate(context(HEAD), newBody(own(0)), randomUUID()),
        ),
      ).toMatchObject({ details: { match: 'VISIBLE' } });
    }
    const later = new Date(BASE.getTime() + 120_000);
    for (let i = 0; i < 20; i++)
      expect(
        await outcome(() =>
          createCandidate(
            context(HEAD, later),
            newBody(hidden(0)),
            randomUUID(),
          ),
        ),
        String(i),
      ).toMatchObject({ details: { match: 'HIDDEN' } });
    const next = new Date(BASE.getTime() + 240_000);
    expect(
      await outcome(() =>
        createCandidate(context(HEAD, next), newBody(hidden(0)), randomUUID()),
      ),
    ).toBeInstanceOf(RateLimitedError);
  });
});
