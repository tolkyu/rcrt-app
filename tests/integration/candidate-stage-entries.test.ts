import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import {
  demoApplicationId,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { DEMO_USERS, demoId, seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const appDb = () => drizzle(db.runtime, { schema });
const adminDb = () => drizzle(db.admin, { schema });
const userId = (email: string) => demoId(`user:${email}`);

const ADMIN = 'admin@demo';
const REC1 = 'recruiter1.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HR = 'hr@demo';
const VASYL = 'vasyl.tl@demo';
const TARAS = 'taras.tl@demo';
const FINANCE = 'finance@demo';

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

function context(email: string): RequestContext {
  const { roles } = DEMO_USERS.find((user) => user.email === email)!;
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
      roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(new Date(FIXED_CLOCK_ISO)),
  };
}

const card = (email: string, key: string) =>
  getCandidateCard(context(email), demoCandidateId(key));

const entriesOf = async (email: string, key: string, n = 0) => {
  const { applications } = await card(email, key);
  const found = applications.find(
    (app) => app.id === demoApplicationId(key, n),
  );
  return found?.stageEntries;
};

describe('stage entries on the card [HIST-02, D281, VIS-01, VIS-02]', () => {
  it.each([
    [ADMIN, 'ihor-bondarenko'],
    [REC1, 'ihor-bondarenko'],
    [VASYL, 'ihor-bondarenko'],
    [HR, 'viktoriia-marchenko'],
  ])(
    '%s reads every entry with an author the history also shows',
    async (email, key) => {
      const entries = await entriesOf(email, key);
      expect(entries!.length).toBeGreaterThan(3);
      const events = (
        await getCandidateHistory(context(email), demoCandidateId(key), {
          filter: 'stages',
        })
      ).items;
      for (const entry of entries!)
        expect(
          events.map((event) => [event.occurredAt, event.actor?.id]),
        ).toContainEqual([entry.enteredAt, entry.actor?.id]);
    },
  );

  it.each([
    [RECC, 'ihor-bondarenko', NotFoundError],
    [TARAS, 'ihor-bondarenko', NotFoundError],
    [HR, 'andrii-melnyk', NotFoundError],
    [VASYL, 'andrii-melnyk', NotFoundError],
    [FINANCE, 'ihor-bondarenko', NotFoundError],
  ])('%s gets nothing of %s', async (email, key, error) => {
    await expect(card(email, key)).rejects.toBeInstanceOf(error);
  });

  it('gives each Team Lead only the stages of the own application of a routed chain', async () => {
    const vasyl = await card(VASYL, 'routed-chain');
    const taras = await card(TARAS, 'routed-chain');
    expect(vasyl.applications.map((app) => app.id)).toEqual([
      demoApplicationId('routed-chain', 0),
    ]);
    expect(taras.applications.map((app) => app.id)).toEqual([
      demoApplicationId('routed-chain', 1),
    ]);
    expect(
      vasyl.applications[0]!.stageEntries!.map((entry) => entry.stage),
    ).toEqual(['NEW', 'IN_WORK', 'REJECTED']);
    expect(
      taras.applications[0]!.stageEntries!.map((entry) => entry.stage),
    ).toEqual(['SUBMITTED_TO_TL']);
  });

  it('shows a system move without an author and a deactivated author with the flag', async () => {
    const applicationId = demoApplicationId('andrii-melnyk', 0);
    const where = and(
      eq(schema.entityEvent.applicationId, applicationId),
      eq(schema.entityEvent.type, 'application.stage_changed'),
    );
    const [moved] = await adminDb()
      .select()
      .from(schema.entityEvent)
      .where(where);
    const copy = { ...moved!, id: undefined };
    delete copy.id;
    await adminDb()
      .insert(schema.entityEvent)
      .values({
        ...copy,
        occurredAt: new Date(moved!.occurredAt.getTime() + 1000),
        actorKind: 'SYSTEM',
        actorId: null,
      });
    await adminDb()
      .update(schema.appUser)
      .set({ isActive: false, deactivatedAt: new Date(FIXED_CLOCK_ISO) })
      .where(eq(schema.appUser.id, userId(REC1)));
    const entries = await entriesOf(ADMIN, 'andrii-melnyk');
    await adminDb()
      .update(schema.appUser)
      .set({ isActive: true, deactivatedAt: null })
      .where(eq(schema.appUser.id, userId(REC1)));
    expect(entries).toEqual([
      expect.objectContaining({
        stage: 'NEW',
        actor: expect.objectContaining({ isActive: false }),
      }),
      expect.objectContaining({ stage: 'IN_WORK', actor: null }),
    ]);
  });

  it('has no entries and no error for an application without events', async () => {
    const [source] = await adminDb()
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, demoApplicationId('olena-shevchuk', 0)));
    const id = randomUUID();
    const [other] = await adminDb()
      .select({ id: schema.vacancy.id, positionId: schema.vacancy.positionId })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, source!.vacancyId));
    await adminDb()
      .insert(schema.application)
      .values({
        ...source!,
        id,
        vacancyId: other!.id,
        positionId: other!.positionId,
        stage: 'REJECTED',
        closedAt: source!.stageEnteredAt,
        closedReasonCode: 'SALARY_MISMATCH',
        closedBy: userId(REC1),
      });
    const { applications } = await card(ADMIN, 'olena-shevchuk');
    expect(applications.find((app) => app.id === id)!.stageEntries).toEqual([]);
  });
});
