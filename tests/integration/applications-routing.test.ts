import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import * as schema from '../../server/db/schema';
import { vacancyReadWhere } from '../../server/authz/vacancy-scope';
import { findVacancy } from '../../server/repositories/vacancy';
import { finalizeHandover } from '../../server/services/application-handover';
import { rejectTlInterview } from '../../server/services/application-interview-result';
import { undoApplicationClose } from '../../server/services/application-undo';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  adminDb,
  closeCommitted,
  now,
  runtimeDb,
} from '../support/committed-world';
import {
  DUE,
  NOTES,
  SUMMARY,
  addUser,
  at,
  declined,
  eventsOf,
  handOver,
  ownerContext,
  reconciled,
  routingWorld,
  rowOf,
  successorsOf,
  teamLeadContext,
  type RoutingWorld,
} from '../support/routing-world';

const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
beforeAll(() => {
  for (const list of lists) list.push('TL_INTERVIEW_REJECT');
});
afterAll(async () => {
  for (const list of lists) list.pop();
  await closeCommitted();
});

const two = async () => {
  const world = await routingWorld();
  const source = await world.teamLeadVacancy(0);
  const target = await world.teamLeadVacancy(1);
  return { world, source, target };
};

const snapshot = async (world: RoutingWorld) => {
  const applications = await adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.verticalId, world.verticalId))
    .orderBy(asc(schema.application.id));
  const events = await adminDb
    .select({ id: schema.entityEvent.id })
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.verticalId, world.verticalId))
    .orderBy(asc(schema.entityEvent.id));
  return { applications, events };
};

describe('automatic routing inside the hand-over [ROUTE-03, ROUTE-04, ADR-026 §5]', () => {
  it('creates the successor, copies the screening, moves the target counter only and replays as a no-op', async () => {
    const { world, source, target } = await two();
    const old = await declined(world, source);
    expect(await successorsOf(old.id)).toHaveLength(0);
    const before = await rowOf(old.id);

    expect(await handOver(world, old.id)).toBe(true);

    const after = await rowOf(old.id);
    expect(after).toMatchObject({
      stage: 'REJECTED',
      routed: true,
      handoverOffer: null,
      handoverAt: DUE,
      version: before.version,
      updatedAt: before.updatedAt,
    });
    const [next] = await successorsOf(old.id);
    expect(next).toMatchObject({
      vacancyId: target.vacancyId,
      teamLeadId: target.teamLeadId,
      candidateId: old.candidateId,
      stage: 'SUBMITTED_TO_TL',
      tlDecision: 'PENDING',
      maxStageReached: 3,
      sourceType: 'ROUTED',
      ownerId: world.recruiterId,
      sourcerId: world.recruiterId,
      submittedAt: DUE,
      tlRemindOn: '2026-11-18',
      tlEscalateOn: '2026-11-20',
      createdBy: null,
    });
    expect(await reconciled(source.vacancyId, target.vacancyId)).toEqual([
      { REJECTED: 1 },
      { SUBMITTED_TO_TL: 1 },
    ]);

    const events = await eventsOf(next!.id);
    expect(events.map(({ type }) => type)).toEqual([
      'application.created',
      'application.routed',
      'application.screening_carried',
    ]);
    expect(events.every(({ actorKind }) => actorKind === 'SYSTEM')).toBe(true);
    expect(events[1]!.payload).toEqual({
      v: 1,
      fromTeamLeadId: source.teamLeadId,
      toTeamLeadId: target.teamLeadId,
      mode: 'AUTO',
    });
    const [pii] = await adminDb
      .select()
      .from(schema.entityEventPii)
      .where(eq(schema.entityEventPii.eventId, events[2]!.id));
    expect(pii!.data).toEqual({ screeningNotes: NOTES, tlSummary: SUMMARY });
    const audits = await adminDb
      .select()
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.entityId, [old.id, next!.id]))
      .orderBy(asc(schema.auditLog.id));
    expect(
      audits
        .filter(({ action }) => action === 'application.routed')
        .map(({ entityId, candidateId }) => ({ entityId, candidateId })),
    ).toEqual([{ entityId: old.id, candidateId: old.candidateId }]);

    const state = await snapshot(world);
    expect(await handOver(world, old.id, at(60_000))).toBe(false);
    await finalizeHandover(ownerContext(world, at(60_000)), old.id);
    expect(await snapshot(world)).toEqual(state);
  });

  it.each([
    ['a direct application', 'SUGGEST'],
    ['auto-routing switched off', 'PICK'],
    ['an owner who is no longer a sourcer', 'PICK_HEAD'],
  ] as const)('offers the next Team Lead for %s', async (name, offer) => {
    const { world, source, target } = await two();
    const old = await declined(world, source, {
      sourceType: offer === 'SUGGEST' ? 'DIRECT' : 'POSITION',
    });
    if (offer === 'PICK')
      await adminDb
        .update(schema.vertical)
        .set({ autoRoutingEnabled: false })
        .where(eq(schema.vertical.id, world.verticalId));
    if (offer === 'PICK_HEAD')
      await adminDb
        .delete(schema.userRole)
        .where(eq(schema.userRole.userId, world.recruiterId));

    expect(await handOver(world, old.id)).toBe(true);
    expect(await rowOf(old.id)).toMatchObject({
      routed: false,
      handoverOffer: offer,
    });
    expect(await successorsOf(old.id)).toHaveLength(0);
    expect(await reconciled(target.vacancyId)).toEqual([{}]);
  });

  it.each([
    'no other vacancy',
    'the only other vacancy on hold',
    'the only other vacancy full',
    'the next Team Lead rejected this candidate 179 days ago',
    'a deleted candidate',
    'an active application in the group',
    'a rejection that was not a Team Lead rejection',
  ])('neither routes nor offers with %s', async (name) => {
    const world = await routingWorld();
    const source = await world.teamLeadVacancy(0);
    const other =
      name === 'no other vacancy'
        ? null
        : await world.teamLeadVacancy(1, {
            ...(name === 'the only other vacancy on hold'
              ? { status: 'ON_HOLD' }
              : {}),
          });
    const old = await declined(world, source);
    if (other && name === 'the only other vacancy full')
      await adminDb.insert(schema.vacancyStageCount).values({
        vacancyId: other.vacancyId,
        stage: 'PROBATION',
        count: 1,
      });
    if (other && name.startsWith('the next Team Lead rejected')) {
      const earlier = await world.addApplication(
        old.candidateId,
        (await world.teamLeadVacancy(null, {}, other.teamLeadId)).vacancyId,
      );
      await adminDb
        .update(schema.application)
        .set({
          stage: 'REJECTED',
          teamLeadId: other.teamLeadId,
          closedAt: now,
          closedReasonCode: 'TL_DECLINED_PROFILE',
          tlRejectedAt: at(-179 * 86_400_000),
        })
        .where(eq(schema.application.id, earlier.id));
    }
    if (name === 'a deleted candidate')
      await adminDb
        .update(schema.candidate)
        .set({
          deletedAt: now,
          deletedBy: world.headId,
          deleteReason: 'тест',
        })
        .where(eq(schema.candidate.id, old.candidateId));
    if (other && name === 'an active application in the group')
      await world.addApplication(old.candidateId, other.vacancyId);
    if (name === 'a rejection that was not a Team Lead rejection')
      await adminDb
        .update(schema.application)
        .set({ tlRejectedAt: null })
        .where(eq(schema.application.id, old.id));

    expect(await handOver(world, old.id)).toBe(true);
    expect(await rowOf(old.id)).toMatchObject({
      routed: false,
      handoverOffer: null,
      handoverAt: DUE,
    });
    expect(await successorsOf(old.id)).toHaveLength(0);
  });

  it('reads priorities and the override when the hand-over runs [D223]', async () => {
    const { world, source, target } = await two();
    const late = await world.teamLeadVacancy(2);
    const old = await declined(world, source);
    await adminDb
      .update(schema.vacancy)
      .set({ tlPriorityOverride: 0 })
      .where(eq(schema.vacancy.id, late.vacancyId));
    await handOver(world, old.id);
    expect((await successorsOf(old.id))[0]!.vacancyId).toBe(late.vacancyId);
    expect(await reconciled(target.vacancyId)).toEqual([{}]);
  });

  it('routes a salary mismatch after the interview [D220] and not back to a Team Lead who already refused', async () => {
    const { world, source, target } = await two();
    const old = await world.pending(source, { stage: 'TL_INTERVIEW' });
    await rejectTlInterview(
      teamLeadContext(world, source.teamLeadId),
      old.id,
      {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
        feedback: 'Відгук після співбесіди',
      },
      randomUUID(),
    );
    await handOver(world, old.id);
    const [next] = await successorsOf(old.id);
    expect(next!.vacancyId).toBe(target.vacancyId);
    expect(next!.tlRejectedAt).toBeNull();
  });
});

describe('who sees what after a hand-over [D53, D157, ADR-026 §9]', () => {
  it('opens the target vacancy to the owner and gives the next Team Lead nothing from the previous one', async () => {
    const { world, source, target } = await two();
    const colleague = await addUser('RECRUITER', world.verticalId);
    await adminDb.insert(schema.vacancyRecruiter).values({
      vacancyId: target.vacancyId,
      userId: colleague,
      assignedBy: world.headId,
    });
    const comment = 'Коментар попереднього тімліда';
    const old = await declined(world, source, {}, comment);
    const owner = ownerContext(world, DUE);
    const readsTarget = () =>
      findVacancy(runtimeDb, vacancyReadWhere(owner.auth), target.vacancyId);
    expect(await readsTarget()).toBeNull();
    await handOver(world, old.id);
    expect(await readsTarget()).not.toBeNull();

    const nextLead = teamLeadContext(world, target.teamLeadId, DUE);
    const seen = JSON.stringify([
      await getCandidateCard(nextLead, old.candidateId),
      await getCandidateHistory(nextLead, old.candidateId, { filter: 'all' }),
    ]);
    expect(seen).toContain(SUMMARY);
    for (const hidden of [
      comment,
      'TL_DECLINED_PROFILE',
      old.id,
      source.vacancyId,
    ])
      expect(seen).not.toContain(hidden);
    const previous = JSON.stringify(
      await getCandidateCard(
        teamLeadContext(world, source.teamLeadId, DUE),
        old.candidateId,
      ),
    );
    expect(previous).not.toContain((await successorsOf(old.id))[0]!.id);
  });

  it('answers the hand-over route with the old application only and 404 to the next Team Lead', async () => {
    const { world, source, target } = await two();
    const old = await declined(world, source);
    await expect(
      finalizeHandover(teamLeadContext(world, target.teamLeadId, DUE), old.id),
    ).rejects.toMatchObject({ status: 404 });
    expect((await rowOf(old.id)).handoverAt).toBeNull();
    const response = await finalizeHandover(ownerContext(world, DUE), old.id);
    expect(response).toMatchObject({ id: old.id, stage: 'REJECTED' });
    expect(JSON.stringify(response)).not.toContain(target.vacancyId);
    expect(await successorsOf(old.id)).toHaveLength(1);
  });

  it('clears the offer on undo and refuses undo after routing', async () => {
    const { world, source } = await two();
    const offered = await declined(world, source, { sourceType: 'DIRECT' });
    await handOver(world, offered.id);
    await undoApplicationClose(
      ownerContext(world, DUE),
      offered.id,
      { expectedVersion: 2 },
      randomUUID(),
    ).catch(() =>
      undoApplicationClose(
        teamLeadContext(world, source.teamLeadId, DUE),
        offered.id,
        { expectedVersion: 2 },
        randomUUID(),
      ),
    );
    expect(await rowOf(offered.id)).toMatchObject({
      stage: 'SUBMITTED_TO_TL',
      handoverOffer: null,
      handoverAt: null,
    });

    const routed = await declined(world, source);
    await handOver(world, routed.id);
    await expect(
      undoApplicationClose(
        teamLeadContext(world, source.teamLeadId, DUE),
        routed.id,
        { expectedVersion: 2 },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ code: 'PASSED_ON_TO_NEXT_TL' });
  });
});
