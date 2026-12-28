import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { can } from '../../server/authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  type ApplicationWritePermission,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type {
  ApplicationRef,
  Stage,
  UserId,
  VerticalId,
} from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { ACTION_ROWS, outcomeOf } from '../unit/authz/interview-actions';
import { rewound } from '../support/rewound';
import { createTemporaryDatabase } from './temporary-database';

const idOf = (email: string) => demoId(`user:${email}`);
const OWNER = 'recruiter1.gambling@demo';
const LEAD = 'vasyl.tl@demo';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let target = '';

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  const [found] = await db.admin`select a.id from app.application a
    join app.candidate c on c.id = a.candidate_id and c.vertical_id = a.vertical_id
    where a.vertical_id = ${DEMO_VERTICALS.gambling} and a.stage = 'SUBMITTED_TO_TL'
      and a.deleted_at is null order by a.id limit 1`;
  target = found!.id as string;
  await db.admin`update app.application set owner_id = ${idOf(OWNER)},
      sourcer_id = ${idOf('recruiter2.gambling@demo')}, team_lead_id = ${idOf(LEAD)}
    where id = ${target}`;
}, 120_000);
afterAll(() => db.drop());

const contextOf = (email: string) =>
  buildAuthContext({
    userId: idOf(email) as UserId,
    roles: DEMO_USERS.find((user) => user.email === email)!.roles,
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

const RANK: Partial<Record<Stage, number>> = {
  IN_WORK: 2,
  SUBMITTED_TO_TL: 3,
  TL_INTERVIEW: 4,
  POLYGRAPH: 5,
  REJECTED: 4,
};

async function place(stage: Stage, deleted = false) {
  const closed = stage === 'REJECTED';
  await rewound(
    db.admin,
    (tx) => tx`update app.application set stage = ${stage},
      max_stage_reached = ${RANK[stage]!},
      tl_decision = ${stage === 'IN_WORK' ? null : 'ACCEPTED'},
      closed_at = case when ${closed} then now() end,
      closed_by = ${closed ? idOf(OWNER) : null},
      closed_from_stage = ${closed ? 'TL_INTERVIEW' : null},
      closed_reason_code = ${closed ? 'OTHER' : null},
      deleted_at = case when ${deleted} then now() end,
      deleted_by = ${deleted ? idOf('admin@demo') : null},
      delete_reason = ${deleted ? 'test' : null}
    where id = ${target}`,
  );
}

const matches = async (where: ReturnType<typeof applicationReadWhere>) => {
  const rows = await drizzle(db.admin, { schema })
    .select({ id: schema.application.id })
    .from(schema.application)
    .where(and(eq(schema.application.id, target), where));
  return rows.length === 1;
};

async function refOf(): Promise<ApplicationRef> {
  const [row] = await db.admin`select vertical_id, stage, max_stage_reached,
    owner_id, sourcer_id, team_lead_id from app.application where id = ${target}`;
  return {
    type: 'application',
    id: target,
    verticalId: row!.vertical_id as VerticalId,
    stage: row!.stage as Stage,
    maxStageReached:
      row!.stage === 'REJECTED' ? 'TL_INTERVIEW' : (row!.stage as Stage),
    ownerId: row!.owner_id as UserId,
    sourcerId: row!.sourcer_id as UserId,
    teamLeadId: row!.team_lead_id as UserId,
    splitRecipientIds: [],
  };
}

const sqlOutcome = async (
  email: string,
  permission: ApplicationWritePermission,
) => {
  const ctx = contextOf(email);
  const [readable, writable] = await Promise.all([
    matches(applicationReadWhere(ctx)),
    matches(applicationWriteWhere(ctx, permission)),
  ]);
  return outcomeOf(ctx, permission, readable, () => writable);
};

const emails = DEMO_USERS.map((user) => user.email);

describe.each(ACTION_ROWS)(
  '$name at $stage: the scoped queries agree with can() [ADR-002 §6]',
  ({ permission, stage }) => {
    const code = permission as ApplicationWritePermission;

    it('for every demo user', async () => {
      await place(stage);
      const ref = await refOf();
      for (const email of emails) {
        const ctx = contextOf(email);
        const expected = outcomeOf(
          ctx,
          code,
          can(ctx, 'application.read', ref),
          () => can(ctx, code, ref),
        );
        expect(await sqlOutcome(email, code), email).toBe(expected);
      }
    });

    it('hides a deleted application from everybody', async () => {
      await place(stage, true);
      for (const email of emails)
        expect(await sqlOutcome(email, code), email).not.toBe('ok');
    });
  },
);

describe('the same application seen by the named users', () => {
  it.each([
    ['head.recruiter.gambling@demo', 'ok'],
    [OWNER, 'ok'],
    ['recruiter2.gambling@demo', '403'],
    ['recruiter.crypto@demo', '404'],
    ['taras.tl@demo', '403'],
    ['finance@demo', '404'],
  ] as const)('manage as %s: %s', async (email, expected) => {
    await place('TL_INTERVIEW');
    expect(await sqlOutcome(email, 'application.interview.manage')).toBe(
      expected,
    );
  });

  it.each([
    [LEAD, 'ok'],
    ['taras.tl@demo', '404'],
    ['tl.crypto@demo', '404'],
  ] as const)('result as %s: %s', async (email, expected) => {
    await place('TL_INTERVIEW');
    expect(await sqlOutcome(email, 'application.move.polygraph')).toBe(
      expected,
    );
  });

  it.each([
    ['TL_INTERVIEW', '404'],
    ['POLYGRAPH', 'ok'],
  ] as const)('HR rejects at %s: %s', async (stage, expected) => {
    await place(stage);
    for (const email of ['hr@demo', 'head.hr@demo'])
      expect(await sqlOutcome(email, 'application.reject.hr'), email).toBe(
        expected,
      );
  });
});
