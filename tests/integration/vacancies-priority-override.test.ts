import { and, eq } from 'drizzle-orm';
import postgres from 'postgres';
import { ZodError } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { getVacancyDetail } from '../../server/services/vacancy';
import { patchVacancyDraft } from '../../server/services/vacancy-draft';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { setVacancyTeamLeadPriority } from '../../server/services/vacancy-priority-override';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import {
  addUser,
  createScenarioRunner,
  problem,
  rolesOf,
} from '../support/vacancy-write-harness';
import {
  createVacancyWorld,
  WORLD_OPENED_AT,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 8, prepare: false });
let world: VacancyWorld;
let scenario: ReturnType<typeof createScenarioRunner>;
let filled: string;

beforeAll(async () => {
  world = await createVacancyWorld(admin);
  scenario = createScenarioRunner(client);
  filled = await world.addVacancy({
    title: `Закрита ${world.tag}`,
    status: 'FILLED',
    closed_at: WORLD_OPENED_AT,
    team_lead_id: world.users.tlA,
  });
});
afterAll(async () => {
  await world.cleanup();
  await Promise.all([admin.end(), client.end()]);
});

const roles = () => rolesOf(world);
type Scenario = Parameters<Parameters<typeof scenario>[0]>[0];

const stored = async (s: Scenario, id: string) =>
  (
    await s.tx
      .select({
        override: schema.vacancy.tlPriorityOverride,
        version: schema.vacancy.version,
      })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, id))
  )[0];
const eventsOf = (s: Scenario, id: string) =>
  s.tx
    .select({
      payload: schema.entityEvent.payload,
      verticalId: schema.entityEvent.verticalId,
    })
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.vacancyId, id),
        eq(schema.entityEvent.type, 'vacancy.priority_override_changed'),
      ),
    )
    .orderBy(schema.entityEvent.id);
const auditsOf = (s: Scenario, id: string) =>
  s.tx
    .select({ before: schema.auditLog.before, after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entityId, id),
        eq(schema.auditLog.action, 'vacancy.priority_override_changed'),
      ),
    );
const preset = (s: Scenario, id: string, override: number) =>
  s.tx
    .update(schema.vacancy)
    .set({ tlPriorityOverride: override })
    .where(eq(schema.vacancy.id, id));

describe('Team Lead priority of one vacancy [ROUTE-01, ADR-026]', () => {
  it('Admin sets 0, then clears it: version, event and audit per change, nothing for the stored value', async () => {
    await scenario(async (s) => {
      const id = world.v.assignedOpen;
      const ctx = await s.as(roles().admin);
      expect((await getVacancyDetail(ctx, id)).teamLeadPriority).toMatchObject({
        override: null,
        state: 'EDITABLE',
      });
      const set = await setVacancyTeamLeadPriority(ctx, id, {
        priority: 0,
        expectedVersion: 1,
      });
      expect(set.teamLeadPriority?.override).toBe(0);
      expect(set.version).toBe(2);
      await setVacancyTeamLeadPriority(ctx, id, {
        priority: 0,
        expectedVersion: 2,
      });
      await setVacancyTeamLeadPriority(ctx, id, {
        priority: null,
        expectedVersion: 2,
      });
      expect(await stored(s, id)).toEqual({ override: null, version: 3 });
      expect((await eventsOf(s, id)).map((row) => row.payload)).toEqual([
        { v: 1, from: null, to: 0 },
        { v: 1, from: 0, to: null },
      ]);
      expect((await eventsOf(s, id))[0]?.verticalId).toBe(world.verticals.v1);
      expect(await auditsOf(s, id)).toEqual(
        expect.arrayContaining([
          { before: { priority: null }, after: { priority: 0 } },
          { before: { priority: 0 }, after: { priority: null } },
        ]),
      );
    });
  });

  it('shows the Team Lead priority of the vertical next to the override', async () => {
    await scenario(async (s) => {
      await s.tx
        .insert(schema.teamLeadPriority)
        .values({
          verticalId: world.verticals.v1,
          userId: world.users.tlA,
          priority: 4,
        })
        .onConflictDoNothing();
      const detail = await getVacancyDetail(
        await s.as(roles().admin),
        world.v.assignedOpen,
      );
      expect(detail.teamLeadPriority?.leadPriority).toBe(4);
    });
  });

  it.each([
    'head',
    'headOther',
    'recruiter',
    'teamLead',
    'headHr',
    'hr',
    'finance',
    'none',
  ] as const)('%s cannot set it and sees no field', async (who) => {
    await scenario(async (s) => {
      const id = world.v.assignedOpen;
      const ctx = await s.as(roles()[who], {
        userId: who === 'teamLead' ? world.users.tlA : undefined,
      });
      const result = await problem(
        setVacancyTeamLeadPriority(ctx, id, {
          priority: 1,
          expectedVersion: 1,
        }),
      );
      expect([403, 404]).toContain(result.status);
      expect(await stored(s, id)).toEqual({ override: null, version: 1 });
      expect(await eventsOf(s, id)).toEqual([]);
      const detail = await getVacancyDetail(ctx, id).catch(() => null);
      expect(detail?.teamLeadPriority).toBeUndefined();
    });
  });

  it('asks an Admin without the second factor to verify and writes nothing', async () => {
    await scenario(async (s) => {
      const id = world.v.assignedOpen;
      const ctx = await s.as([...roles().admin, ...roles().head], {
        aal: 'aal1',
      });
      expect(
        await problem(
          setVacancyTeamLeadPriority(ctx, id, {
            priority: 1,
            expectedVersion: 1,
          }),
        ),
      ).toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
      expect((await getVacancyDetail(ctx, id)).teamLeadPriority?.state).toBe(
        'MFA',
      );
    });
  });

  it('refuses values outside 0-99, stale versions and vacancies that cannot take it', async () => {
    await scenario(async (s) => {
      const ctx = await s.as(roles().admin);
      const call = (id: string, priority: number, expectedVersion = 1) =>
        problem(
          setVacancyTeamLeadPriority(ctx, id, { priority, expectedVersion }),
        );
      for (const bad of [-1, 100, 1.5])
        await expect(
          setVacancyTeamLeadPriority(ctx, world.v.assignedOpen, {
            priority: bad,
            expectedVersion: 1,
          }),
        ).rejects.toBeInstanceOf(ZodError);
      expect(await call(world.v.assignedOpen, 1, 9)).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      expect(await call(filled, 1)).toMatchObject({
        status: 409,
        code: 'VACANCY_CLOSED',
      });
      expect(await call(world.v.cancelled, 1)).toMatchObject({
        status: 409,
        code: 'VACANCY_CLOSED',
      });
      expect((await getVacancyDetail(ctx, filled)).teamLeadPriority).toEqual(
        expect.objectContaining({ state: 'CLOSED' }),
      );
      expect(await call(world.v.deleted, 1)).toMatchObject({ status: 404 });
      const owner = await s.as(roles().admin, { userId: world.users.admin });
      expect(
        await problem(
          setVacancyTeamLeadPriority(owner, world.v.draft, {
            priority: 1,
            expectedVersion: 1,
          }),
        ),
      ).toMatchObject({ status: 409, code: 'VACANCY_NOT_OPEN' });
      expect(
        (await getVacancyDetail(owner, world.v.draft)).teamLeadPriority,
      ).toBeUndefined();
      await s.tx
        .update(schema.vacancy)
        .set({ teamLeadId: null })
        .where(eq(schema.vacancy.id, world.v.otherUnassigned));
      expect(await call(world.v.otherUnassigned, 1)).toMatchObject({
        status: 409,
        code: 'VACANCY_WITHOUT_TEAM_LEAD',
      });
      expect(
        (await getVacancyDetail(ctx, world.v.otherUnassigned)).teamLeadPriority
          ?.state,
      ).toBe('NO_TEAM_LEAD');
    });
  });
});

describe('A Team Lead change clears the override [D218]', () => {
  it('replacing the Team Lead clears it with its own event and audit', async () => {
    await scenario(async (s) => {
      const id = world.v.unassignedOpen;
      await preset(s, id, 7);
      const lead = await addUser(s.tx, { roles: roles().teamLead });
      await setVacancyTeamLead(await s.as(roles().admin), id, {
        teamLeadId: lead,
        expectedVersion: 1,
      });
      expect(await stored(s, id)).toEqual({ override: null, version: 2 });
      expect((await eventsOf(s, id)).map((row) => row.payload)).toEqual([
        { v: 1, from: 7, to: null },
      ]);
      expect(await auditsOf(s, id)).toEqual([
        { before: { priority: 7 }, after: { priority: null } },
      ]);
    });
  });

  it('removing the Team Lead clears it', async () => {
    await scenario(async (s) => {
      const id = world.v.unassignedOpen;
      await preset(s, id, 0);
      await setVacancyTeamLead(await s.as(roles().admin), id, {
        teamLeadId: null,
        expectedVersion: 1,
      });
      expect(await stored(s, id)).toEqual({ override: null, version: 2 });
    });
  });

  it('a draft edit that removes the Team Lead clears it', async () => {
    await scenario(async (s) => {
      const id = world.v.draft;
      await preset(s, id, 5);
      const ctx = await s.as(roles().admin, { userId: world.users.admin });
      await patchVacancyDraft(ctx, id, {
        teamLeadId: null,
        expectedVersion: 1,
      });
      expect((await stored(s, id))?.override).toBeNull();
    });
  });

  it('other edits keep it', async () => {
    await scenario(async (s) => {
      const id = world.v.draft;
      await preset(s, id, 5);
      const ctx = await s.as(roles().admin, { userId: world.users.admin });
      await patchVacancyDraft(ctx, id, {
        title: 'Нова назва',
        expectedVersion: 1,
      });
      expect((await stored(s, id))?.override).toBe(5);
    });
  });
});

describe('Override in the vacancy history [ROUTE-01, D188]', () => {
  it('shows the change to routing readers and hides it from the Team Lead and HR', async () => {
    await scenario(async (s) => {
      const id = world.v.assignedOpen;
      await setVacancyTeamLeadPriority(await s.as(roles().admin), id, {
        priority: 2,
        expectedVersion: 1,
      });
      const rows = async (
        who: 'admin' | 'head' | 'teamLead' | 'hr',
        userId?: string,
      ) =>
        (
          await listVacancyHistoryPage(
            await s.as(roles()[who], { userId }),
            id,
            {},
          )
        ).items.filter(
          (item) => item.type === 'vacancy.priority_override_changed',
        );
      for (const who of ['admin', 'head'] as const)
        expect((await rows(who))[0]).toMatchObject({
          data: { from: null, to: 2 },
        });
      expect(await rows('teamLead', world.users.tlA)).toEqual([]);
      expect(await rows('hr')).toEqual([]);
    });
  });
});
