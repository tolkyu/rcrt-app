import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { vacancyHistoryPageSchema } from '../../lib/schemas/vacancy-history-page';
import { buildAuthContext } from '../../server/authz/context';
import type { Stage, UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { listVacancyApplicationPage } from '../../server/services/vacancy-application';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

const now = new Date('2026-12-12T12:00:00Z');
const at = (minute: number) => new Date(Date.UTC(2026, 10, 20, 8, minute));

let temp: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let world: VacancyWorld;
let db: RequestContext['db'];
let writer: RequestContext['db'];
let minute = 0;
let reassigned: string;
const applicationEvents = new Map<string, string>();
const applications = new Map<string, { id: string; candidateId: string }>();
const vacancyEvents = new Map<string, string>();
type Name = keyof VacancyWorld['users'];

const isUserId = (value: string): value is UserId =>
  z.uuid().safeParse(value).success;
function userId(name: Name): UserId {
  const value = world.users[name];
  if (!isUserId(value)) throw Error('Invalid fixture user');
  return value;
}
function context(name: Name): RequestContext {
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
      userId: userId(name),
      roles: world.roles[name],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: fixedClock(now),
  };
}

type EventRow = typeof schema.entityEvent.$inferInsert;
async function event(
  values: Partial<EventRow> & Pick<EventRow, 'type' | 'payload'>,
  side?: Record<string, unknown>,
  vacancyId = world.v.assignedOpen,
) {
  const [row] = await writer
    .insert(schema.entityEvent)
    .values({
      occurredAt: at((minute += 1)),
      actorKind: 'USER',
      actorId: world.users.head,
      verticalId: world.verticals.v1,
      vacancyId,
      subjectType: 'vacancy',
      subjectId: vacancyId,
      ...values,
    })
    .returning({ id: schema.entityEvent.id });
  const id = row!.id.toString();
  if (side)
    await writer
      .insert(schema.entityEventPii)
      .values({ eventId: row!.id, data: side });
  return id;
}

async function apply(
  label: string,
  stage: Stage,
  options: {
    owner?: Name;
    max?: number;
    candidate?: Partial<typeof schema.candidate.$inferInsert>;
    application?: Partial<typeof schema.application.$inferInsert>;
  } = {},
) {
  const candidateId = randomUUID(),
    id = randomUUID();
  const owner = world.users[options.owner ?? 'recA'];
  await writer.insert(schema.candidate).values({
    id: candidateId,
    verticalId: world.verticals.v1,
    fullName: 'Кандидат ' + label,
    email: 'fixture@example.test',
    sourcerId: owner,
    ownerId: owner,
    sourcerSince: now,
    lastActivityAt: now,
    ...options.candidate,
  });
  const active = ['NEW', 'SUBMITTED_TO_TL', 'POLYGRAPH', 'PROBATION'].includes(
    stage,
  );
  await writer.insert(schema.application).values({
    id,
    candidateId,
    vacancyId: world.v.assignedOpen,
    verticalId: world.verticals.v1,
    positionId: world.positions.p1,
    teamLeadId: world.users.tlA,
    ownerId: owner,
    sourcerId: owner,
    sourceType: 'DIRECT',
    stage,
    maxStageReached:
      options.max ??
      new Map<Stage, number>([
        ['NEW', 1],
        ['SUBMITTED_TO_TL', 3],
        ['POLYGRAPH', 5],
        ['PROBATION', 7],
      ]).get(stage) ??
      5,
    closedAt: active ? null : now,
    stageEnteredAt: now,
    lastActivityAt: now,
    ...options.application,
  });
  applications.set(label, { id, candidateId });
  applicationEvents.set(
    label,
    await event({
      type: 'application.created',
      subjectType: 'application',
      subjectId: id,
      candidateId,
      applicationId: id,
      payload: {
        v: 1,
        vacancyId: world.v.assignedOpen,
        sourceType: 'DIRECT',
        ownerId: owner,
      },
    }),
  );
}

beforeAll(async () => {
  temp = await createTemporaryDatabase();
  world = await createVacancyWorld(temp.admin);
  db = drizzle(temp.runtime, { schema });
  writer = drizzle(temp.admin, { schema });

  vacancyEvents.set(
    'draftEra',
    await event({
      type: 'vacancy.created',
      verticalId: null,
      actorId: world.users.admin,
      payload: {
        v: 1,
        number: '1',
        status: 'DRAFT',
        source: 'APP',
        recruiterInitiated: false,
      },
    }),
  );
  vacancyEvents.set(
    'recruiter',
    await event({
      type: 'vacancy.recruiter_assigned',
      payload: {
        v: 1,
        userId: world.users.recA,
        by: world.users.head,
        method: 'MANAGER',
      },
    }),
  );
  vacancyEvents.set(
    'updated',
    await event(
      {
        type: 'vacancy.updated',
        payload: { v: 1, fields: ['positionId', 'headcount'] },
      },
      {
        schemaVersion: 1,
        changes: [
          { field: 'positionId', old: null, new: world.positions.p1 },
          { field: 'headcount', old: 1, new: 2 },
        ],
      },
    ),
  );
  vacancyEvents.set(
    'cancelled',
    await event(
      {
        type: 'vacancy.status_changed',
        payload: { v: 1, from: 'OPEN', to: 'CANCELLED' },
      },
      { reason: 'Позицію закрито' },
    ),
  );
  vacancyEvents.set(
    'broken',
    await event({ type: 'vacancy.urgency_changed', payload: { v: 1 } }),
  );

  await event({ type: 'vacancy.cloned', payload: { v: 1 } });
  await event({ type: 'vacancy.unheard_of', payload: { v: 1 } });
  await event({
    type: 'vacancy.updated',
    sensitivity: 'SALARY',
    payload: { v: 1, fields: ['salary'] },
  });
  await event({
    type: 'vacancy.updated',
    subjectType: 'offer',
    subjectId: randomUUID(),
    payload: { v: 1, fields: ['title'] },
  });
  await event(
    {
      type: 'vacancy.urgency_changed',
      payload: { v: 1, from: 'NORMAL', to: 'URGENT' },
    },
    undefined,
    world.v.otherAssigned,
  );

  await apply('mine', 'NEW');
  await apply('other', 'NEW', { owner: 'recB' });
  await apply('submitted', 'SUBMITTED_TO_TL', { owner: 'recB' });
  await apply('poly', 'POLYGRAPH', { owner: 'recB' });
  await apply('probation', 'PROBATION');
  await apply('transferred', 'WITHDRAWN');
  await apply('failed', 'PROBATION_FAILED', { owner: 'recB', max: 7 });
  await apply('deleted', 'WITHDRAWN');
  await apply('purged', 'WITHDRAWN');
  await apply('merged', 'WITHDRAWN');
  await apply('deletedApplication', 'NEW', {
    application: {
      deletedAt: now,
      deletedBy: world.users.admin,
      deleteReason: 'Fixture',
    },
  });
  const candidateOf = (label: string) => applications.get(label)!.candidateId;
  await writer
    .update(schema.candidate)
    .set({
      deletedAt: now,
      deletedBy: world.users.admin,
      deleteReason: 'Fixture',
    })
    .where(eq(schema.candidate.id, candidateOf('deleted')));
  await writer
    .update(schema.candidate)
    .set({ purgedAt: now, fullName: null, email: null })
    .where(eq(schema.candidate.id, candidateOf('purged')));
  await writer
    .update(schema.candidate)
    .set({ mergedIntoId: candidateOf('mine') })
    .where(eq(schema.candidate.id, candidateOf('merged')));
  await writer
    .update(schema.candidate)
    .set({ verticalId: world.verticals.v2 })
    .where(eq(schema.candidate.id, candidateOf('transferred')));
  const onMine = {
    subjectType: 'application',
    subjectId: applications.get('mine')!.id,
    candidateId: candidateOf('mine'),
    applicationId: applications.get('mine')!.id,
  };
  reassigned = await event({
    ...onMine,
    type: 'application.owner_reassigned',
    payload: { v: 1, from: world.users.recA, to: world.users.recB },
  });
  await event({
    ...onMine,
    type: 'application.unheard_of',
    payload: { v: 1 },
  });
  await event({
    type: 'candidate.updated',
    subjectType: 'candidate',
    subjectId: candidateOf('mine'),
    candidateId: candidateOf('mine'),
    payload: { v: 1, fields: ['phone'] },
  });
}, 300_000);
afterAll(async () => {
  await temp?.drop();
});

async function history(ctx: RequestContext, vacancyId = world.v.assignedOpen) {
  const items = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof listVacancyHistoryPage>> =
      await listVacancyHistoryPage(ctx, vacancyId, cursor ? { cursor } : {});
    items.push(...vacancyHistoryPageSchema.parse(page).items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

it('keeps the recipients of a status change on the server', async () => {
  const vacancyId = await world.addVacancy();
  await event(
    {
      type: 'vacancy.status_changed',
      payload: {
        v: 1,
        from: 'OPEN',
        to: 'FILLED',
        recipientUserIds: [world.users.recA],
      },
    },
    undefined,
    vacancyId,
  );
  const { items } = await listVacancyHistoryPage(
    context('head'),
    vacancyId,
    {},
  );
  expect(items.map((item) => 'data' in item && item.data)).toContainEqual({
    from: 'OPEN',
    to: 'FILLED',
  });
  expect(JSON.stringify(items)).not.toContain('recipientUserIds');
});

describe('Team Lead changes remain one vacancy history row [D189]', () => {
  it.each([false, true])(
    'resolves old and new names with removal=%s',
    async (removed) => {
      const vacancyId = await world.addVacancy();
      await event(
        {
          type: 'vacancy.team_lead_changed',
          payload: {
            v: 1,
            from: world.users.tlA,
            to: removed ? null : world.users.tlB,
            by: world.users.head,
          },
        },
        undefined,
        vacancyId,
      );
      const page = vacancyHistoryPageSchema.parse(
        await listVacancyHistoryPage(context('head'), vacancyId, {}),
      );
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        type: 'vacancy.team_lead_changed',
        data: {
          from: 'Користувач tlA',
          to: removed ? null : 'Користувач tlB',
          removed,
        },
      });
      expect(JSON.stringify(page.items[0])).not.toContain(world.users.tlA);
      expect(JSON.stringify(page.items[0])).not.toContain(world.users.tlB);
    },
  );
});
const ids = (values: Map<string, string>, labels: readonly string[]) =>
  labels.map((label) => values.get(label)!).sort();
const PUBLISHED = ['recruiter', 'updated', 'cancelled', 'broken'];
const ALL = [
  'mine',
  'other',
  'submitted',
  'poly',
  'probation',
  'transferred',
  'failed',
  'deleted',
  'purged',
  'merged',
];

describe('vacancy history visibility [STORY-VAC-04-5, VIS-02, D137]', () => {
  it.each([
    ['admin', ALL, [...PUBLISHED, 'draftEra']],
    ['head', ALL, PUBLISHED],
    [
      'recA',
      ['mine', 'probation', 'transferred', 'deleted', 'purged', 'merged'],
      PUBLISHED,
    ],
    ['recB', ['other', 'submitted', 'poly', 'failed'], PUBLISHED],
    [
      'hr',
      [
        'poly',
        'probation',
        'transferred',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
      PUBLISHED,
    ],
    [
      'tlA',
      [
        'submitted',
        'poly',
        'probation',
        'transferred',
        'failed',
        'deleted',
        'purged',
        'merged',
      ],
      PUBLISHED,
    ],
  ] satisfies [Name, string[], string[]][])(
    '%s gets exactly the events of the applications listed on the card',
    async (name, mayOpen, vacancyLabels) => {
      const ctx = context(name);
      const items = await history(ctx);
      expect(items.map(({ id }) => id).sort()).toEqual(
        [
          ...ids(applicationEvents, mayOpen),
          ...(mayOpen.includes('mine') ? [reassigned] : []),
          ...ids(vacancyEvents, vacancyLabels),
        ].sort(),
      );
      const rows = await Promise.all(
        (['active', 'closed'] as const).map((state) =>
          listVacancyApplicationPage(ctx, world.v.assignedOpen, { state }),
        ),
      );
      expect(
        rows.flatMap((page) => page.items.map(({ id }) => id)).sort(),
      ).toEqual(mayOpen.map((label) => applications.get(label)!.id).sort());
    },
  );

  it.each(['finance', 'recC', 'tlC', 'nobody'] as const)(
    '%s gets 404',
    async (name) => {
      await expect(history(context(name))).rejects.toMatchObject({
        status: 404,
      });
    },
  );

  it('names a candidate only when readable and not removed, with no contact or hidden name anywhere', async () => {
    const items = await history(context('recA'));
    const named = new Map(
      items.flatMap((item) =>
        'candidate' in item ? [[item.id, item.candidate] as const] : [],
      ),
    );
    for (const label of ['mine', 'probation'])
      expect(named.get(applicationEvents.get(label)!)).toEqual({
        id: applications.get(label)!.candidateId,
        applicationId: applications.get(label)!.id,
        fullName: 'Кандидат ' + label,
      });
    for (const label of ['transferred', 'deleted', 'purged', 'merged'])
      expect(named.get(applicationEvents.get(label)!)).toBeNull();
    expect(items.find(({ id }) => id === reassigned)).toEqual({
      id: reassigned,
      occurredAt: expect.any(String),
      actor: expect.anything(),
      type: 'application.owner_reassigned',
      candidate: named.get(applicationEvents.get('mine')!),
    });
    const text = JSON.stringify(items);
    for (const hidden of [
      'fixture@example.test',
      'Кандидат transferred',
      'Кандидат deleted',
      'Кандидат merged',
      'Кандидат other',
      applications.get('other')!.id,
      applications.get('other')!.candidateId,
    ])
      expect(text).not.toContain(hidden);
  });

  it('presents vacancy changes, names and the cancel reason, and keeps a malformed event bare', async () => {
    const items = new Map(
      (await history(context('head'))).map((item) => [item.id, item]),
    );
    expect(items.get(vacancyEvents.get('recruiter')!)).toMatchObject({
      actor: { fullName: 'Користувач head' },
      data: { user: 'Користувач recA', how: 'MANAGER' },
    });
    expect(items.get(vacancyEvents.get('updated')!)).toMatchObject({
      data: {
        fields: ['positionId', 'headcount'],
        changes: [
          { field: 'positionId', old: null, new: world.positions.p1 },
          { field: 'headcount', old: 1, new: 2 },
        ],
        positions: { [world.positions.p1]: `Медіабаєр ${world.tag}` },
      },
    });
    expect(items.get(vacancyEvents.get('cancelled')!)).toMatchObject({
      data: { from: 'OPEN', to: 'CANCELLED', reason: 'Позицію закрито' },
    });
    const broken = items.get(vacancyEvents.get('broken')!);
    expect(broken?.type).toBe('vacancy.urgency_changed');
    expect(
      broken && 'data' in broken ? broken.data : undefined,
    ).toBeUndefined();
  });

  it('pages 30 at a time newest first through equal times without a gap or repeat, and refuses a foreign cursor', async () => {
    const vacancyId = world.v.unassignedOnHold;
    const occurredAt = at(500);
    const created: string[] = [];
    for (let index = 0; index < 65; index += 1)
      created.push(
        await event(
          {
            occurredAt: index < 40 ? occurredAt : at(501 + index),
            type: 'vacancy.urgency_changed',
            payload: { v: 1, from: 'NORMAL', to: 'URGENT' },
          },
          undefined,
          vacancyId,
        ),
      );
    const ctx = context('head');
    const first = await listVacancyHistoryPage(ctx, vacancyId, {});
    expect(first.items).toHaveLength(30);
    const all = await history(ctx, vacancyId);
    expect(all.map(({ id }) => id)).toEqual([...created].reverse());
    const sealed = first.nextCursor!;
    const middle = Math.floor(sealed.length / 2);
    const tampered = `${sealed.slice(0, middle)}${sealed[middle] === 'A' ? 'B' : 'A'}${sealed.slice(middle + 1)}`;
    for (const cursor of [tampered, 'x'])
      await expect(
        listVacancyHistoryPage(ctx, vacancyId, { cursor }),
      ).rejects.toMatchObject({ status: 400 });
    await expect(
      listVacancyHistoryPage(ctx, world.v.assignedOpen, {
        cursor: first.nextCursor!,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
