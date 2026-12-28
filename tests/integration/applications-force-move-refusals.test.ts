import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from '../../lib/candidate-options';
import { isForcePair } from '../../lib/force-move';
import * as schema from '../../server/db/schema';
import {
  addApplication,
  addCandidate,
  addUser,
  problem,
  type Args,
  type Role,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { auditsOf, eventsOf, stored } from '../support/close-world';
import {
  addAttempt,
  forceBody,
  forceRoute,
  forceScenario,
  FORCE_AT,
  type AttemptSeed,
} from '../support/force-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let privileged: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  privileged = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), privileged.close()]);
});

type Scenario = Awaited<ReturnType<typeof forceScenario>>;

const untouched = async (args: Args, s: Scenario, version = 1) => {
  expect((await stored(args, s.application.id)).version).toBe(version);
  expect(await eventsOf(args, s.application.id)).toEqual([]);
  expect(await auditsOf(args, s.application.id)).toEqual([]);
};

const refused = async (
  response: Response,
  status: number,
  code: string,
  label?: string,
) =>
  expect([response.status, (await problem(response)).code], label).toEqual([
    status,
    code,
  ]);

describe('force move refuses every cell outside the matrix [ADR-031 §1]', () => {
  it.each(APPLICATION_STAGES)('from %s', async (from) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: from });
      for (const to of APPLICATION_STAGES) {
        if (isForcePair(from, to)) continue;
        const code =
          from === 'PROBATION' || to === 'PROBATION'
            ? 'PROBATION_IMMUTABLE'
            : 'INVALID_TRANSITION';
        await refused(
          await s.force(s.application.id, forceBody(to)),
          409,
          code,
          `${from} to ${to}`,
        );
      }
      await untouched(args, s);
    });
  });
});

describe('force move vacancy rules [ADR-031 §1.1]', () => {
  const closedAt = new Date('2026-11-15T09:00:00Z');

  it.each<[string, Partial<typeof schema.vacancy.$inferInsert>, string]>([
    ['ON_HOLD', { status: 'ON_HOLD' }, 'VACANCY_ON_HOLD'],
    ['FILLED', { status: 'FILLED' }, 'VACANCY_NOT_OPEN'],
    ['CANCELLED', { status: 'CANCELLED' }, 'VACANCY_NOT_OPEN'],

    [
      'deleted',
      { deletedAt: closedAt, deleteReason: 'Тест' },
      'VACANCY_NOT_OPEN',
    ],
    ['without a Team Lead', { teamLeadId: null }, 'VACANCY_HAS_NO_TEAM_LEAD'],
  ])('vacancy %s', async (_, vacancy, code) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      await args.ctx.db
        .update(schema.vacancy)
        .set(
          vacancy.deletedAt
            ? { ...vacancy, deletedBy: s.head.id }
            : vacancy.status === 'FILLED' || vacancy.status === 'CANCELLED'
              ? {
                  ...vacancy,
                  closedAt,
                  cancelledAt: vacancy.status === 'CANCELLED' ? closedAt : null,
                }
              : vacancy,
        )
        .where(eq(schema.vacancy.id, s.vacancyId));
      await refused(
        await s.force(s.application.id, forceBody('POLYGRAPH')),
        409,
        code,
      );
      await untouched(args, s);
    });
  });
});

describe('force move on a draft vacancy [ADR-031 §1.1]', () => {
  it('answers VACANCY_NOT_OPEN', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { vacancy: { status: 'DRAFT' } });
      await refused(
        await s.force(s.application.id, forceBody('POLYGRAPH')),
        409,
        'VACANCY_NOT_OPEN',
      );
      await untouched(args, s);
    });
  });
});

describe('force move never bypasses the polygraph [PIPE-02, PIPE-03, ADR-031 §1.2]', () => {
  const cases: readonly [string, readonly AttemptSeed[]][] = [
    ['no polygraph', []],
    ['a result waiting for review', [{ status: 'PENDING_REVIEW' }]],
    ['a returned result', [{ status: 'RESULT_RETURNED' }]],
    ['a later failed attempt', [{}, { attemptNo: 2, status: 'FAILED' }]],
    [
      'a later unconfirmed attempt',
      [{}, { attemptNo: 2, status: 'NOT_CONFIRMED' }],
    ],
    [
      'a later cancelled attempt with a result',
      [{}, { attemptNo: 2, status: 'CANCELLED' }],
    ],
    ['a removed result file', [{ fileDeleted: true }]],
  ];

  it.each(cases)('refuses OFFER with %s', async (_, seeds) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'SUBMITTED_TO_TL' });
      for (const seed of seeds)
        await addAttempt(
          args,
          {
            applicationId: s.application.id,
            verticalId: s.verticalId,
            userId: s.colleague.id,
          },
          seed,
        );
      await refused(
        await s.force(s.application.id, forceBody('OFFER')),
        409,
        'POLYGRAPH_MANDATORY',
      );
      await untouched(args, s);
    });
  });
});

describe('force move authorization [PIPE-02, SEC-CORE-09]', () => {
  it.each<[Role, number, string]>([
    ['HEAD_RECRUITER', 403, 'FORBIDDEN'],
    ['RECRUITER', 403, 'FORBIDDEN'],
    ['HEAD_HR', 403, 'FORBIDDEN'],
    ['HR', 403, 'FORBIDDEN'],
    ['TEAM_LEAD', 403, 'FORBIDDEN'],
    ['FINANCE', 404, 'NOT_FOUND'],
  ])('refuses %s', async (role, status, code) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const user = await addUser(
        args,
        role,
        role === 'FINANCE' ? null : s.verticalId,
        { aal: 'aal2' },
      );
      await refused(
        await forceRoute(args, user.identity)(
          s.application.id,
          forceBody('POLYGRAPH'),
        ),
        status,
        code,
      );
      await untouched(args, s);
    });
  });

  it('asks an Admin at aal1 for the second factor', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const user = await addUser(args, 'ADMIN', null);
      await refused(
        await forceRoute(args, user.identity)(
          s.application.id,
          forceBody('POLYGRAPH'),
        ),
        401,
        'MFA_REQUIRED',
      );
      await untouched(args, s);
    });
  });

  it('answers 404 for an unknown or deleted application and a deleted candidate', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const id = s.application.id;
      await refused(
        await s.force(randomUUID(), forceBody('POLYGRAPH')),
        404,
        'NOT_FOUND',
      );
      const removed = {
        deletedAt: FORCE_AT,
        deletedBy: s.admin.id,
        deleteReason: 'Тест',
      };
      await args.ctx.db
        .update(schema.candidate)
        .set(removed)
        .where(eq(schema.candidate.id, s.candidateId));
      await refused(
        await s.force(id, forceBody('POLYGRAPH')),
        404,
        'NOT_FOUND',
      );
      const deleted = await addApplication(args, {
        candidateId: await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: s.sourcerId,
        }),
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: s.ownerId,
        sourcerId: s.sourcerId,
        ...removed,
      });
      await refused(
        await s.force(deleted.id, forceBody('POLYGRAPH')),
        404,
        'NOT_FOUND',
      );
      await untouched(args, s);
    });
  });
});

const purgedCandidate = (actorId: string) => ({
  purgedAt: FORCE_AT,
  deletedAt: FORCE_AT,
  deletedBy: actorId,
  fullName: null,
  email: null,
  emailNormalized: null,
  phone: null,
  phoneE164: null,
  telegram: null,
  telegramNormalized: null,
  linkedinUrl: null,
  linkedinNormalized: null,
  location: null,
  currentCompany: null,
  currentTitle: null,
  expectedSalaryMinor: null,
  summaryDoc: null,
  formerEmployeeLeftOn: null,
  photoFileId: null,
  searchName: '',
  searchContacts: '',
});

describe('force move on a candidate who is gone [ADR-031 §3]', () => {
  it.each(['merged', 'purged'] as const)(
    'answers 404 for a %s candidate',
    async (state) => {
      await privileged.run(async (args) => {
        const s = await forceScenario(args);
        const winner = await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: s.sourcerId,
        });
        await args.ctx.db
          .update(schema.candidate)
          .set(
            state === 'merged'
              ? {
                  mergedIntoId: winner,
                  deletedAt: FORCE_AT,
                  deletedBy: s.admin.id,
                  deleteReason: 'Тест',
                }
              : purgedCandidate(s.admin.id),
          )
          .where(eq(schema.candidate.id, s.candidateId));
        await refused(
          await s.force(s.application.id, forceBody('POLYGRAPH')),
          404,
          'NOT_FOUND',
        );
        await untouched(args, s);
      });
    },
  );
});

describe('force move is one transaction [ADR-031 §3]', () => {
  it('rolls the move back when the audit write fails', async () => {
    await privileged.run(async (args) => {
      const s = await forceScenario(args);
      await args.ctx.db.execute(
        sql`create function app.fail_force_audit() returns trigger language plpgsql as $$ begin raise exception 'audit down'; end $$`,
      );
      await args.ctx.db.execute(
        sql`create trigger fail_force_audit before insert on app.audit_log for each row when (new.action = 'application.force_moved') execute function app.fail_force_audit()`,
      );
      const response = await s.force(s.application.id, forceBody('POLYGRAPH'));
      expect(response.status).toBe(500);
      expect((await stored(args, s.application.id)).stage).toBe('NEW');
      await untouched(args, s);
    });
  });
});

describe('force move body, version and replay [ADR-031 §3]', () => {
  const meet = 'https://meet.google.com/abc-defg-hij';

  it.each<[string, unknown]>([
    ['an empty comment', forceBody('POLYGRAPH', { comment: '  ' })],
    ['no comment', { expectedVersion: 1, targetStage: 'POLYGRAPH' }],
    ['a long comment', forceBody('POLYGRAPH', { comment: 'а'.repeat(501) })],
    ['an unknown field', forceBody('POLYGRAPH', { forced: true })],
    ['an unknown stage', forceBody('HIRED')],
    [
      'interview data on another target',
      forceBody('POLYGRAPH', { meetUrl: meet }),
    ],
    [
      'no interview time',
      forceBody('TL_INTERVIEW', { scheduledAt: undefined }),
    ],
    ['no Meet link', forceBody('TL_INTERVIEW', { meetUrl: undefined })],
    [
      'a past time',
      forceBody('TL_INTERVIEW', { scheduledAt: '2026-11-01T10:00:00Z' }),
    ],
  ])('answers 400 to %s', async (_, body) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      await refused(
        await s.force(s.application.id, body),
        400,
        'VALIDATION_FAILED',
      );
      await untouched(args, s);
    });
  });

  it('refuses a stale version, replays one key and refuses a reused key', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const id = s.application.id;
      await refused(
        await s.force(id, forceBody('POLYGRAPH', { expectedVersion: 2 })),
        409,
        'STALE_STATE',
      );
      await untouched(args, s);

      const key = randomUUID();
      const first = await s.force(id, forceBody('POLYGRAPH'), key);
      const again = await s.force(id, forceBody('POLYGRAPH'), key);
      expect([first.status, again.status]).toEqual([200, 200]);
      expect(await again.json()).toEqual(await first.json());
      expect(await eventsOf(args, id)).toHaveLength(1);
      expect(await auditsOf(args, id)).toHaveLength(1);
      await refused(
        await s.force(id, forceBody('OFFER'), key),
        409,
        'IDEMPOTENCY_KEY_REUSED',
      );
    });
  });
});
