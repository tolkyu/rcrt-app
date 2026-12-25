import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { listApplicationBoard } from '../../server/services/application-board';
import { moveApplicationBack } from '../../server/services/application-move-back';
import { getApplication } from '../../server/services/application-read';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listMyTasks } from '../../server/services/tasks';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import {
  adminDb,
  closeCommitted,
  contextFor,
} from '../support/committed-world';
import {
  DUE,
  addUser,
  declined,
  handOver,
  ownerContext,
  routingWorld,
  successorsOf,
  teamLeadContext,
  type RoutingWorld,
} from '../support/routing-world';

afterAll(closeCommitted);

const COMMENT = 'Коментар попереднього тімліда про кандидата';
const REASON = 'TL_DECLINED_PROFILE';

type Role =
  'ADMIN' | 'HEAD_RECRUITER' | 'RECRUITER' | 'HR' | 'HEAD_HR' | 'FINANCE';

const roleContext = (
  world: RoutingWorld,
  userId: string,
  role: Role,
): RequestContext => ({
  ...contextFor(userId, world.verticalId),
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [
      {
        role,
        verticalId: role === 'ADMIN' ? null : world.verticalId,
      },
    ],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
  clock: { now: () => DUE },
});

const nameOf = async (userId: string) => {
  const fullName = `Тімлід ${randomUUID()}`;
  await adminDb
    .update(schema.appUser)
    .set({ fullName })
    .where(eq(schema.appUser.id, userId));
  return fullName;
};

async function routedCase() {
  const world = await routingWorld();
  const source = await world.teamLeadVacancy(0);
  const target = await world.teamLeadVacancy(1);
  const fromName = await nameOf(source.teamLeadId);
  const toName = await nameOf(target.teamLeadId);
  const old = await declined(world, source, {}, COMMENT);
  await handOver(world, old.id);
  const [next] = await successorsOf(old.id);
  return {
    world,
    source,
    target,
    old,
    next: next!,
    chain: { fromName, toName },
  };
}

const card = async (ctx: RequestContext, candidateId: string) => {
  const { applications } = await getCandidateCard(ctx, candidateId);
  return new Map(applications.map((item) => [item.id, item]));
};

describe('chain of a routed application on the card [ROUTE-03, D188, ADR-026 §9]', () => {
  it('gives the owner, the Head Recruiter and an Admin both the chain and passedOn', async () => {
    const { world, old, next, chain } = await routedCase();
    const admin = await addUser('RECRUITER', world.verticalId);
    for (const ctx of [
      ownerContext(world, DUE),
      roleContext(world, world.headId, 'HEAD_RECRUITER'),
      roleContext(world, admin, 'ADMIN'),
    ]) {
      const seen = await card(ctx, old.candidateId);
      expect(seen.get(next.id)!.chain).toEqual(chain);
      expect(seen.get(next.id)!.passedOn).toBeUndefined();
      expect(seen.get(old.id)!.passedOn).toBe(true);
      expect(seen.get(old.id)!.chain).toBeUndefined();
      expect(await getApplication(ctx, next.id)).toMatchObject({ chain });
      expect(await getApplication(ctx, old.id)).toMatchObject({
        passedOn: true,
      });
    }
  });

  it('gives the next Team Lead the two names and nothing else of the previous application', async () => {
    const { world, source, target, old, next, chain } = await routedCase();
    const lead = teamLeadContext(world, target.teamLeadId, DUE);
    const seen = await getCandidateCard(lead, old.candidateId);
    expect(seen.applications.map((item) => item.id)).toEqual([next.id]);
    expect(seen.applications[0]!.chain).toEqual(chain);
    expect(seen.applications[0]!.passedOn).toBeUndefined();
    await expect(getApplication(lead, old.id)).rejects.toMatchObject({
      status: 404,
    });
    const responses = [
      seen,
      await getApplication(lead, next.id),
      await getCandidateHistory(lead, old.candidateId, { filter: 'all' }),
      await listMyTasks(lead),
      await listApplicationBoard(lead, {
        verticalId: world.verticalId,
        mine: false,
      }),
    ];
    const text = JSON.stringify(responses);
    expect(text).toContain(next.id);
    for (const hidden of [
      COMMENT,
      REASON,
      old.id,
      source.vacancyId,
      source.teamLeadId,
    ])
      expect(text).not.toContain(hidden);
  });

  it('shows the previous Team Lead a plain rejection and no successor', async () => {
    const { world, source, target, old, next, chain } = await routedCase();
    const lead = teamLeadContext(world, source.teamLeadId, DUE);
    const seen = await getCandidateCard(lead, old.candidateId);
    expect(seen.applications.map((item) => item.id)).toEqual([old.id]);
    expect(seen.applications[0]).toMatchObject({ stage: 'REJECTED' });
    expect(seen.applications[0]!.passedOn).toBeUndefined();
    expect(seen.applications[0]!.chain).toBeUndefined();
    await expect(getApplication(lead, next.id)).rejects.toMatchObject({
      status: 404,
    });
    const detail = await getApplication(lead, old.id);
    expect(detail.passedOn).toBeUndefined();
    const text = JSON.stringify([
      seen,
      detail,
      await getCandidateHistory(lead, old.candidateId, { filter: 'all' }),
      await listMyTasks(lead),
      await listApplicationBoard(lead, {
        verticalId: world.verticalId,
        mine: false,
      }),
    ]);
    for (const hidden of [
      next.id,
      target.vacancyId,
      target.teamLeadId,
      chain.toName,
      'passedOn',
      'application.routed',
      'application.handed_over',
    ])
      expect(text).not.toContain(hidden);
  });

  it('keeps the hand-over line in the history of the owner, the Head Recruiter and an Admin only', async () => {
    const { world, source, old } = await routedCase();
    const admin = await addUser('RECRUITER', world.verticalId);
    const handedOver = async (ctx: RequestContext) =>
      (
        await getCandidateHistory(ctx, old.candidateId, { filter: 'all' })
      ).items.filter((item) => item.type === 'application.handed_over');
    for (const ctx of [
      ownerContext(world, DUE),
      roleContext(world, world.headId, 'HEAD_RECRUITER'),
      roleContext(world, admin, 'ADMIN'),
    ])
      expect(await handedOver(ctx)).toMatchObject([{ applicationId: old.id }]);
    const lead = teamLeadContext(world, source.teamLeadId, DUE);
    expect(await handedOver(lead)).toEqual([]);
    const { items } = await getCandidateHistory(lead, old.candidateId, {
      filter: 'all',
    });
    expect(items.map((item) => item.type)).toContain(
      'application.stage_changed',
    );
  });

  it('hides the hand-over line from the Team Lead when nobody is next', async () => {
    const world = await routingWorld();
    const source = await world.teamLeadVacancy(0);
    const old = await declined(world, source);
    await handOver(world, old.id);
    const read = async (ctx: RequestContext) =>
      JSON.stringify(
        await getCandidateHistory(ctx, old.candidateId, { filter: 'all' }),
      );
    expect(await read(ownerContext(world, DUE))).toContain(
      'application.handed_over',
    );
    expect(
      await read(teamLeadContext(world, source.teamLeadId, DUE)),
    ).not.toContain('application.handed_over');
  });

  it('keeps the name the candidate was passed to after a move back and a new Team Lead', async () => {
    const { world, target, old, next, chain } = await routedCase();
    const head = roleContext(world, world.headId, 'HEAD_RECRUITER');
    await moveApplicationBack(
      head,
      next.id,
      { expectedVersion: next.version, comment: 'Потрібне уточнення' },
      randomUUID(),
    );
    const replacement = await addUser('TEAM_LEAD', world.verticalId);
    const [vacancy] = await adminDb
      .select({ version: schema.vacancy.version })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, target.vacancyId));
    await setVacancyTeamLead(head, target.vacancyId, {
      teamLeadId: replacement,
      expectedVersion: vacancy!.version,
    });
    const seen = await card(ownerContext(world, DUE), old.candidateId);
    expect(seen.get(next.id)).toMatchObject({ stage: 'IN_WORK', chain });
  });

  it.each(['HR', 'HEAD_HR'] as const)(
    'gives %s the chain on an application it reads and never passedOn',
    async (role) => {
      const { world, old, next, chain } = await routedCase();
      const reader = await addUser('RECRUITER', world.verticalId);
      const ctx = roleContext(world, reader, role);
      await adminDb
        .update(schema.application)
        .set({ maxStageReached: 8 })
        .where(eq(schema.application.id, next.id));
      await adminDb
        .update(schema.application)
        .set({ maxStageReached: 8 })
        .where(eq(schema.application.id, old.id));
      const seen = await card(ctx, old.candidateId);
      expect(seen.get(next.id)!.chain).toEqual(chain);
      expect(seen.get(old.id)!.passedOn).toBeUndefined();
    },
  );

  it.each([
    ['another Recruiter', 'RECRUITER'],
    ['Finance below its stage', 'FINANCE'],
    ['HR below its stage', 'HR'],
  ] as const)('answers 404 to %s', async (_name, role) => {
    const { world, old, next } = await routedCase();
    const reader = await addUser('RECRUITER', world.verticalId);
    const ctx = roleContext(world, reader, role);
    await expect(getApplication(ctx, next.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(getApplication(ctx, old.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('gives a sourcer who is not the owner the chain without passedOn', async () => {
    const { world, old, next, chain } = await routedCase();
    const owner = await addUser('RECRUITER', world.verticalId);
    for (const id of [old.id, next.id])
      await adminDb
        .update(schema.application)
        .set({ ownerId: owner })
        .where(eq(schema.application.id, id));
    const seen = await card(ownerContext(world, DUE), old.candidateId);
    expect(seen.get(next.id)!.chain).toEqual(chain);
    expect(seen.get(old.id)!.passedOn).toBeUndefined();
  });
});
