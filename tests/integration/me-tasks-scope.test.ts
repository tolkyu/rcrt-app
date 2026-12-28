import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildAuthContext,
  type RoleDefinitions,
} from '../../server/authz/context';
import { applicationTaskScopes } from '../../server/authz/task-scope';
import type { UserId } from '../../server/authz/types';
import { candidate } from '../../server/db/schema';
import { taskDates } from '../../server/domain/tasks/task-dates';
import { listTaskRows } from '../../server/repositories/tasks';
import { addCandidate } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { at, tasksWorld } from '../support/tasks-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

const NOW = '2026-11-20T09:00:00Z';

type Run = Parameters<Parameters<typeof fixture.run>[0]>[0];

async function taskIds(args: Run, definitions?: RoleDefinitions) {
  await at(args, NOW);
  const ctx = buildAuthContext(
    {
      userId: args.user.id as UserId,
      roles: [{ role: 'RECRUITER', verticalId: args.user.verticalId }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    },
    definitions,
  );
  const rows = await listTaskRows(
    args.ctx.db,
    applicationTaskScopes(ctx),
    args.user.id,
    taskDates(new Date(NOW)),
  );
  return rows.map((row) => row.application_id).sort();
}

const reading = (
  application: 'OWN' | 'VERTICAL',
  candidate: 'OWN' | 'VERTICAL',
): RoleDefinitions => ({
  RECRUITER: [
    { permission: 'application.read', scope: { kind: application } },
    { permission: 'candidate.read', scope: { kind: candidate } },
    {
      permission: 'application.tl_decision.on_behalf',
      scope: { kind: 'VERTICAL' },
    },
  ],
});

async function silentDecisions(args: Run) {
  const w = await tasksWorld(args);
  const colleague = w.colleague.id;
  const own = await w.pending();
  const ownCandidate = await w.pending({
    ownerId: colleague,
    candidate: { ownerId: args.user.id },
  });
  const foreign = await w.pending({ ownerId: colleague });
  return { own, ownCandidate, foreign };
}

describe('my tasks candidate scope with unequal read grants [UI-01, SEC-CORE-05]', () => {
  it('a wider application.read does not widen the candidates', async () => {
    await fixture.run(async (args) => {
      const { own, ownCandidate } = await silentDecisions(args);
      expect(await taskIds(args, reading('VERTICAL', 'OWN'))).toEqual(
        [own.id, ownCandidate.id].sort(),
      );
    });
  });

  it('a wider candidate.read does not widen the applications', async () => {
    await fixture.run(async (args) => {
      const { own } = await silentDecisions(args);
      expect(await taskIds(args, reading('OWN', 'VERTICAL'))).toEqual([own.id]);
    });
  });
});

describe('my tasks leaves out hidden candidates [UI-01, PERF-02]', () => {
  it('shows no task of a merged, purged or deleted candidate', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const hidden = new Date('2026-11-18T09:00:00Z');
      const target = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      const visible = await w.place('NEW');
      const merged = await w.place('NEW');
      const purged = await w.place('NEW');
      const deleted = await w.place('NEW');
      expect(await taskIds(args)).toEqual(
        [visible.id, merged.id, purged.id, deleted.id].sort(),
      );
      const hide = (
        id: string,
        values: Partial<typeof candidate.$inferInsert>,
      ) =>
        args.ctx.db.update(candidate).set(values).where(eq(candidate.id, id));
      await hide(merged.candidateId, { mergedIntoId: target });
      await hide(purged.candidateId, {
        purgedAt: hidden,
        fullName: null,
        searchName: '',
        searchContacts: '',
        email: null,
        emailNormalized: null,
        phone: null,
        phoneE164: null,
      });
      await hide(deleted.candidateId, {
        deletedAt: hidden,
        deletedBy: args.user.id,
        deleteReason: 'Дублікат',
      });
      expect(await taskIds(args)).toEqual([visible.id]);
    });
  });
});
