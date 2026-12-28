import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationTlDecisionWhere } from '../../server/authz/application-tl-decision';
import { can } from '../../server/authz/can';
import {
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type {
  ApplicationRef,
  UserId,
  VerticalId,
} from '../../server/authz/types';
import { stageOfRank } from '../../server/authz/vacancy-delete';
import * as schema from '../../server/db/schema';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { createTemporaryDatabase } from './temporary-database';

const PERMISSIONS = [
  'application.tl_decision',
  'application.tl_decision.on_behalf',
  'application.reject.undo',
  'application.move.in_work',
  'application.move.submitted_to_tl',
  'application.move_back.recruiting',
  'application.reject.recruiting',
  'application.withdraw',
  'application.move.tl_interview',
  'application.interview.manage',
  'application.interview.reschedule_request',
  'application.move.polygraph',
  'application.interview.reject',
  'application.reject.hr',
  'application.move_back.hr',
  'offer.draft',
  'offer.send',
  'offer.outcome.record',
] as const satisfies readonly ApplicationWritePermission[];

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let refs: readonly ApplicationRef[] = [];
let inCandidateVertical = new Set<string>();

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await db.admin`update app.application set owner_id = ${demoId('user:recruiter2.gambling@demo')},
      sourcer_id = ${demoId('user:recruiter1.gambling@demo')}
    where id = (select a.id from app.application a where a.vertical_id = ${DEMO_VERTICALS.gambling}
      and a.max_stage_reached >= 3 and a.team_lead_id is not null order by a.id limit 1)`;
  const rows =
    await db.admin`select a.id, a.vertical_id, a.stage, a.max_stage_reached,
      a.owner_id, a.sourcer_id, a.team_lead_id,
      a.vertical_id = c.vertical_id as in_candidate_vertical
    from app.application a join app.candidate c on c.id = a.candidate_id`;
  inCandidateVertical = new Set(
    rows
      .filter((row) => row.in_candidate_vertical)
      .map((row) => row.id as string),
  );
  refs = rows.map((row) => ({
    type: 'application',
    id: row.id as string,
    verticalId: row.vertical_id as VerticalId,
    stage: row.stage as ApplicationRef['stage'],
    maxStageReached: stageOfRank(
      row.max_stage_reached as number,
    ) as ApplicationRef['maxStageReached'],
    ownerId: row.owner_id as UserId,
    sourcerId: row.sourcer_id as UserId,
    teamLeadId: row.team_lead_id as UserId | null,
    splitRecipientIds: [],
  }));
}, 120_000);
afterAll(() => db.drop());

const contextOf = (email: string) => {
  const user = DEMO_USERS.find((candidate) => candidate.email === email)!;
  return buildAuthContext({
    userId: demoId(`user:${email}`) as UserId,
    roles: user.roles,
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });
};

const idsOf = async (where: ReturnType<typeof applicationWriteWhere>) => {
  const rows = await drizzle(db.admin, { schema })
    .select({ id: schema.application.id })
    .from(schema.application)
    .where(where);
  return rows.map((row) => row.id).sort();
};

const emails = DEMO_USERS.map((user) => user.email);
const visibleTo = (email: string, ref: ApplicationRef) =>
  email === 'admin@demo' || inCandidateVertical.has(ref.id);

describe('application write predicates equal can() on seeded data [VIS-01, VIS-02, ADR-002 §6]', () => {
  it('seeds applications in both verticals and at the Team Lead stages', () => {
    expect(new Set(refs.map((ref) => ref.verticalId))).toEqual(
      new Set([DEMO_VERTICALS.gambling, DEMO_VERTICALS.crypto]),
    );
    expect(refs.some((ref) => ref.maxStageReached === 'IN_WORK')).toBe(true);
    expect(
      refs.some(
        (ref) =>
          ref.teamLeadId !== null && ref.maxStageReached === 'SUBMITTED_TO_TL',
      ),
    ).toBe(true);
  });

  describe.each(PERMISSIONS)('%s', (permission) => {
    it.each(emails)('%s', async (email) => {
      const ctx = contextOf(email);
      const expected = refs
        .filter((ref) => visibleTo(email, ref) && can(ctx, permission, ref))
        .map((ref) => ref.id)
        .sort();
      expect(await idsOf(applicationWriteWhere(ctx, permission))).toEqual(
        expected,
      );
    });
  });

  it.each(emails)(
    'combined Team Lead decision predicate for %s equals can() on either code',
    async (email) => {
      const ctx = contextOf(email);
      const expected = refs
        .filter(
          (ref) =>
            visibleTo(email, ref) &&
            (can(ctx, 'application.tl_decision', ref) ||
              can(ctx, 'application.tl_decision.on_behalf', ref)),
        )
        .map((ref) => ref.id)
        .sort();
      expect(await idsOf(applicationTlDecisionWhere(ctx))).toEqual(expected);
    },
  );

  it('Team Lead sees only rows of his own vacancy and never an IN_WORK row that never reached the Team Lead', async () => {
    const ctx = contextOf('vasyl.tl@demo');
    const ids = await idsOf(
      applicationWriteWhere(ctx, 'application.tl_decision'),
    );
    const byId = new Map(refs.map((ref) => [ref.id, ref]));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const ref = byId.get(id)!;
      expect(ref.teamLeadId).toBe(ctx.userId);
      expect(ref.maxStageReached).not.toBe('NEW');
      expect(ref.maxStageReached).not.toBe('IN_WORK');
    }
  });

  it('a Recruiter reaches only applications he owns, never ones he only sourced', async () => {
    const ctx = contextOf('recruiter1.gambling@demo');
    const ids = await idsOf(
      applicationWriteWhere(ctx, 'application.tl_decision.on_behalf'),
    );
    const byId = new Map(refs.map((ref) => [ref.id, ref]));
    for (const id of ids) expect(byId.get(id)!.ownerId).toBe(ctx.userId);
    expect(
      refs.some(
        (ref) => ref.sourcerId === ctx.userId && ref.ownerId !== ctx.userId,
      ),
    ).toBe(true);
  });

  it('a Head Recruiter of Gambling reaches no Crypto application', async () => {
    const ctx = contextOf('head.recruiter.gambling@demo');
    const ids = await idsOf(
      applicationWriteWhere(ctx, 'application.reject.undo'),
    );
    const byId = new Map(refs.map((ref) => [ref.id, ref]));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids)
      expect(byId.get(id)!.verticalId).toBe(DEMO_VERTICALS.gambling);
  });
});
