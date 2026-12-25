import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { listRoutingGroup } from '../../server/repositories/routing-group';
import { listTlRejections } from '../../server/repositories/tl-rejection';
import {
  addApplication,
  addCandidate,
  addPosition,
  addUser,
  addVacancy,
  addVertical,
  type Args,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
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

async function routingWorld(args: Args) {
  const verticalId = args.user.verticalId;
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const lead = await addUser(args, 'TEAM_LEAD', verticalId);
  const inactive = await addUser(args, 'TEAM_LEAD', verticalId, {
    active: false,
  });
  const positionId = await addPosition(args, verticalId, head.id);
  const otherPositionId = await addPosition(args, verticalId, head.id);
  const vacancy = (values: Partial<typeof schema.vacancy.$inferInsert> = {}) =>
    addVacancy(args, {
      verticalId,
      positionId,
      createdBy: head.id,
      teamLeadId: lead.id,
      ...values,
    });
  return {
    verticalId,
    head,
    lead,
    inactive,
    positionId,
    otherPositionId,
    vacancy,
  };
}

describe('routing group repository [ROUTE-01, ROUTE-07]', () => {
  it('returns every live vacancy of one position and vertical with the ranking facts only', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      await args.ctx.db.insert(schema.teamLeadPriority).values({
        verticalId: w.verticalId,
        userId: w.lead.id,
        priority: 1,
      });
      const open = await w.vacancy({ headcount: 3, tlPriorityOverride: 0 });
      const held = await w.vacancy({
        status: 'ON_HOLD',
        teamLeadId: w.inactive.id,
      });
      const unled = await w.vacancy({ teamLeadId: null });
      await w.vacancy({
        deletedAt: args.ctx.clock.now(),
        deletedBy: w.head.id,
        deleteReason: 'Дублікат',
      });
      await w.vacancy({ positionId: w.otherPositionId });
      const otherVertical = await addVertical(args);
      await addVacancy(args, {
        verticalId: otherVertical,
        positionId: await addPosition(args, otherVertical, w.head.id),
        createdBy: w.head.id,
        teamLeadId: w.lead.id,
      });
      await args.ctx.db.insert(schema.vacancyStageCount).values([
        { vacancyId: open, stage: 'PROBATION', count: 2 },
        { vacancyId: open, stage: 'PROBATION_PASSED', count: 1 },
        { vacancyId: open, stage: 'OFFER', count: 5 },
      ]);

      const rows = await listRoutingGroup(args.ctx.db, {
        positionId: w.positionId,
        verticalId: w.verticalId,
      });
      expect(rows.map((row) => row.id)).toEqual([open, held, unled].sort());
      const row = (id: string) => rows.find((r) => r.id === id);
      expect(row(open)).toEqual({
        id: open,
        status: 'OPEN',
        deleted: false,
        teamLeadId: w.lead.id,
        teamLeadEligible: true,
        override: 0,
        leadPriority: 1,
        headcount: 3,
        committedCount: 3,
        createdAt: expect.any(Date),
        openedAt: expect.any(Date),
      });
      expect(row(held)).toMatchObject({
        status: 'ON_HOLD',
        teamLeadEligible: false,
        override: null,
        leadPriority: null,
        committedCount: 0,
      });
      expect(row(unled)).toMatchObject({
        teamLeadId: null,
        teamLeadEligible: false,
      });
      expect(
        await listRoutingGroup(args.ctx.db, {
          positionId: w.positionId,
          verticalId: otherVertical,
        }),
      ).toEqual([]);
    });
  });
});

describe('Team Lead rejection repository [ROUTE-07]', () => {
  it('returns the Team Lead and the moment of each rejection of one candidate in one position', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const candidate = () =>
        addCandidate(args, {
          verticalId: w.verticalId,
          sourcerId: args.user.id,
        });
      const candidateId = await candidate();
      const rejectedAt = new Date('2026-06-01T10:00:00.000Z');
      const rejected = async (
        values: Partial<typeof schema.application.$inferInsert> = {},
      ) =>
        addApplication(args, {
          candidateId,
          vacancyId: await w.vacancy(
            values.positionId ? { positionId: values.positionId } : {},
          ),
          verticalId: w.verticalId,
          positionId: w.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
          teamLeadId: w.lead.id,
          stage: 'REJECTED',
          tlRejectedAt: rejectedAt,
          ...values,
        });
      await rejected();
      await rejected({
        teamLeadId: w.inactive.id,
        deletedAt: args.ctx.clock.now(),
        deletedBy: w.head.id,
        deleteReason: 'Дублікат',
      });
      await rejected({ tlRejectedAt: null });
      await rejected({ teamLeadId: null });
      await rejected({ positionId: w.otherPositionId });
      await rejected({ candidateId: await candidate() });

      const rows = await listTlRejections(args.ctx.db, {
        candidateId,
        positionId: w.positionId,
      });
      expect(
        [...rows].sort((a, b) => a.teamLeadId.localeCompare(b.teamLeadId)),
      ).toEqual(
        [w.lead.id, w.inactive.id]
          .sort((a, b) => a.localeCompare(b))
          .map((teamLeadId) => ({ teamLeadId, rejectedAt })),
      );
    });
  });
});
