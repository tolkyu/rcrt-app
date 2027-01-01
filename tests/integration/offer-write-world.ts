import { applicationTasks } from '../support/application-tasks';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { expect } from 'vitest';
import { myTasksSchema } from '../../lib/schemas/tasks';
import type { BuiltinRole } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { routingGroupQuery } from '../../server/repositories/routing-group';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listMyTasks } from '../../server/services/tasks';
import {
  addOffer,
  formLetter,
  type OfferState,
} from '../support/offer-exit-world';
import { rewound } from '../support/rewound';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'lead',
  'headHr',
  'hr',
  'finance',
  'foreignHeadHr',
  'foreignHr',
  'mixed',
] as const;
export type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
  finance: 'FINANCE',
  foreignHeadHr: 'HEAD_HR',
  foreignHr: 'HR',
  mixed: 'HR',
};

export const START = Date.parse('2026-11-16T09:00:00Z');
export const TERM_END = Date.parse('2026-11-21T22:00:00Z');

export async function offerWriteWorld() {
  const db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  const pool = postgres(db.source.DATABASE_URL, { max: 4, prepare: false });
  const context = candidateContextFactory(() => db.runtime);
  const orm = drizzle(db.runtime, { schema });
  const app: App = await pickApplication(db, 'POLYGRAPH');
  const [other] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${app.verticalId} order by id limit 1`;
  const users = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const role = ROLE_OF[actor];
    const verticalId =
      role === 'ADMIN' || role === 'FINANCE'
        ? null
        : actor.startsWith('foreign')
          ? other!.id
          : app.verticalId;
    users[actor] = await addUser(db, role, verticalId, `Учасник ${actor}`);
  }
  await db.admin`insert into app.user_role (user_id, role, vertical_id)
    values (${users.mixed.id}, 'HEAD_HR', ${other!.id})`;
  users.mixed.roles.push({ role: 'HEAD_HR', verticalId: other!.id });
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${app.id}`;

  let tick = 0;
  const as = (actor: Actor, at?: number) => ({
    ...context('unused@demo', {
      as: users[actor].id,
      roles: users[actor].roles,
    }),
    clock: fixedClock(new Date(at ?? START + ++tick * 120_000)),
  });
  const pooled = (actor: Actor, at?: number) => ({
    ...as(actor, at),
    db: drizzle(pool, { schema }),
  });

  const offerSeed = () => ({
    applicationId: app.id,
    verticalId: app.verticalId,
    userId: users.headHr.id,
    now: new Date(START),
  });
  const seed = (state: OfferState) => addOffer(orm, offerSeed(), state);
  const seedFormed = async (lapsed = false) => {
    const id = await seed('DRAFT');
    await formLetter(orm, offerSeed(), id, lapsed);
    return id;
  };

  const setVacancy = (status: string) => {
    const closed = ['FILLED', 'CANCELLED'].includes(status)
      ? new Date(START)
      : null;
    const cancelled = status === 'CANCELLED' ? closed : null;
    return db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.vacancy set status = ${status},
        closed_at = ${closed}, cancelled_at = ${cancelled}
        where id = ${app.vacancyId}`;
    });
  };

  const deleteCandidate = () =>
    db.admin`update app.candidate set deleted_at = now(),
      deleted_by = ${users.admin.id}, delete_reason = 'Тест'
      where id = ${app.candidateId}`;

  const foreignOffer = async () => {
    const elsewhere = await pickApplication(db, 'POLYGRAPH', [app.id]);
    return addOffer(
      orm,
      {
        ...offerSeed(),
        applicationId: elsewhere.id,
        verticalId: elsewhere.verticalId,
      },
      'SENT',
    );
  };

  const reset = async () => {
    await db.admin`update app.candidate set deleted_at = null,
      deleted_by = null, delete_reason = null where id = ${app.candidateId}`;
    await db.admin`delete from app.offer`;
    await db.admin`delete from app.change_feed where entity_id = ${app.id}`;
    await db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.entity_event_pii where event_id in
        (select id from app.entity_event where application_id = ${app.id})`;
      await tx`delete from app.entity_event where application_id = ${app.id}`;
    });
    await setVacancy('OPEN');
    await rewound(
      db.admin,
      (tx) => tx`update app.application set stage = 'OFFER',
      max_stage_reached = 6, version = 1, closed_at = null, closed_by = null,
      closed_from_stage = null, closed_reason_code = null where id = ${app.id}`,
    );
    await recountStageCounts(orm);
  };

  const offers = () =>
    db.admin<
      {
        id: string;
        versionNo: number;
        status: string;
        sentBy: string | null;
        sentAt: Date | null;
        confirmedStartDate: string | null;
        answeredOn: string | null;
        reasonCode: string | null;
        declineComment: string | null;
        supersededCause: string | null;
        supersededComment: string | null;
      }[]
    >`select id, version_no as "versionNo", status, sent_by as "sentBy",
      sent_at as "sentAt", confirmed_start_date::text as "confirmedStartDate",
      answered_on::text as "answeredOn",
      decline_reason_code as "reasonCode", decline_comment as "declineComment",
      superseded_cause as "supersededCause",
      superseded_comment as "supersededComment"
      from app.offer where application_id = ${app.id} order by version_no`;

  const events = () =>
    db.admin<
      {
        type: string;
        actorKind: string;
        payload: { recipientUserIds?: string[] };
      }[]
    >`select type, actor_kind as "actorKind", payload from app.entity_event
      where application_id = ${app.id} and type like 'offer.%' order by id`;

  const trail = async (...also: unknown[]) =>
    JSON.stringify([
      ...also,
      await events(),
      await db.admin`select action, before, after, details from app.audit_log
        where entity_type = 'offer' order by id`,
      await db.admin`select * from app.idempotency_key`,
      await db.admin`select * from app.change_feed where entity_id = ${app.id}`,
    ]);

  const recipients = (payload: { recipientUserIds?: string[] }) => {
    const known = new Map(ACTORS.map((actor) => [users[actor].id, actor]));
    return (payload.recipientUserIds ?? [])
      .flatMap((id) => known.get(id) ?? [])
      .sort();
  };

  const tasksOf = async (actor: Actor) =>
    applicationTasks(myTasksSchema.parse(await listMyTasks(as(actor))).items)
      .filter((item) => item.applicationId === app.id)
      .map((item) => item.kind);

  const committedCount = async () => {
    const [vacancy] = await db.admin<{ positionId: string }[]>`
      select position_id as "positionId" from app.vacancy
      where id = ${app.vacancyId}`;
    const rows = await routingGroupQuery(orm, {
      positionId: vacancy!.positionId,
      verticalId: app.verticalId,
    });
    return rows.find(({ id }) => id === app.vacancyId)!.committedCount;
  };

  const oneWinner = async (runs: readonly Promise<unknown>[]) => {
    const settled = await Promise.allSettled(runs);
    const lost = settled.filter((result) => result.status === 'rejected');
    expect(lost).toHaveLength(1);
    expect(lost[0]).toMatchObject({ reason: { code: 'STALE_STATE' } });
    return settled.map((result) => result.status === 'fulfilled');
  };

  const close = async () => {
    await pool.end();
    await db.drop();
  };

  return {
    db,
    app,
    users,
    as,
    pooled,
    seed,
    seedFormed,
    setVacancy,
    deleteCandidate,
    foreignOffer,
    reset,
    offers,
    events,
    trail,
    recipients,
    tasksOf,
    committedCount,
    oneWinner,
    close,
  };
}

export type OfferWriteWorld = Awaited<ReturnType<typeof offerWriteWorld>>;
