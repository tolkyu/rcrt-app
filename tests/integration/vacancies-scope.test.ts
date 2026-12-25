import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  vacancyDetailSchema,
  vacancyListQuerySchema,
} from '../../lib/schemas/vacancy';
import {
  buildAuthContext,
  type AuthAssurance,
  type RoleDefinitions,
} from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import {
  vacancyReadWhere,
  vacancyListWhere,
} from '../../server/authz/vacancy-scope';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { systemClock } from '../../server/domain/clock';
import { ForbiddenError, NotFoundError } from '../../server/http/errors';
import {
  assignVacancyRecruiters,
  claimVacancy,
} from '../../server/services/vacancy-assignment';
import {
  countVacancies,
  findVacancy,
  listVacancies,
} from '../../server/repositories/vacancy';
import { userHasOpenVacancyWork } from '../../server/repositories/open-work';
import {
  getVacancyDetail,
  listVacancyPage,
} from '../../server/services/vacancy';
import {
  WORLD_OPENED_AT,
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const vacancyData = (detail: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(detail).filter(
      ([key]) =>
        !/^can[A-Z]/.test(key) &&
        key !== 'statusActions' &&
        key !== 'needsMfa' &&
        key !== 'teamLeadApplications' &&
        key !== 'teamLeadPriority',
    ),
  );

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, { max: 2, prepare: false });
const db = drizzle(client, { schema });
const writerClient = postgres(urls.migration, { max: 1, prepare: false });
const writer = drizzle(writerClient, { schema });
let world: VacancyWorld;

beforeAll(async () => {
  world = await createVacancyWorld(admin);
  for (const name of ['recA', 'recB'] satisfies Name[])
    await admin`insert into app.user_role (user_id, role, vertical_id) values (${world.users[name]}, 'RECRUITER', ${world.verticals.v1})`;
});
afterAll(async () => {
  await admin`delete from app.user_role where user_id in ${admin([world.users.recA, world.users.recB])}`;
  await world.cleanup();
  await Promise.all([admin.end(), client.end(), writerClient.end()]);
});

type Name = keyof VacancyWorld['users'];
type Key = keyof VacancyWorld['v'];
type Roles = readonly { role: string; verticalId: string | null }[];

function isUserId(value: string): value is UserId {
  return z.uuid().safeParse(value).success;
}

function checkedUserId(value: string): UserId {
  if (!isUserId(value)) throw new Error('Invalid fixture user id');
  return value;
}

const auth = (userId: string, roles: Roles) =>
  buildAuthContext({
    userId: checkedUserId(userId),
    roles,
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });
const scopeFor = (userId: string, roles: Roles) =>
  vacancyReadWhere(auth(userId, roles));

async function visible(userId: string, roles: Roles): Promise<string[]> {
  const scope = scopeFor(userId, roles);
  const page = await listVacancies(
    db,
    scope,
    vacancyListQuerySchema.parse({ limit: 100, q: world.tag }),
  );
  const byId = new Map(Object.entries(world.v).map(([key, id]) => [id, key]));
  const keys = page.items.flatMap((item) => byId.get(item.id) ?? []);
  for (const [key, id] of Object.entries(world.v)) {
    const detail = await findVacancy(db, scope, id);
    expect(!!detail, `detail ${key}`).toBe(keys.includes(key));
  }
  return keys.sort();
}
const as = (name: Name) => visible(world.users[name], world.roles[name]);
const keys = (...list: Key[]) => [...list].sort();

describe('vacancy.read scope predicates [VIS-01..03, D1, D19, D53]', () => {
  it('GLOBAL: Admin reads every live vacancy and never a soft-deleted one', async () => {
    expect(await as('admin')).toEqual(
      keys(
        'assignedOpen',
        'unassignedOpen',
        'unassignedOnHold',
        'recruiterInitiated',
        'draft',
        'cancelled',
        'otherUnassigned',
        'otherAssigned',
      ),
    );
  });

  it('VERTICAL: Head Recruiter and HR read their verticals only, including closed rows but never a draft they did not write [D92]', async () => {
    expect(await as('head')).toEqual(
      keys(
        'assignedOpen',
        'unassignedOpen',
        'unassignedOnHold',
        'recruiterInitiated',
        'cancelled',
      ),
    );
    expect(await as('hr')).toEqual(
      keys(
        'assignedOpen',
        'unassignedOpen',
        'unassignedOnHold',
        'recruiterInitiated',
        'cancelled',
        'otherUnassigned',
        'otherAssigned',
      ),
    );
  });

  it('OWN: a Team Lead reads only vacancies currently led, in a vertical of the role', async () => {
    expect(await as('tlA')).toEqual(
      keys('assignedOpen', 'unassignedOpen', 'cancelled'),
    );
    expect(await as('tlB')).toEqual(keys('unassignedOnHold'));
    expect(await as('tlC')).toEqual(keys('otherUnassigned', 'otherAssigned'));
  });

  it('OWN: leading a vacancy grants nothing without the Team Lead role in its vertical', async () => {
    expect(
      await visible(world.users.tlA, [
        { role: 'TEAM_LEAD', verticalId: world.verticals.v2 },
      ]),
    ).toEqual([]);
    expect(
      await visible(world.users.tlA, [
        { role: 'RECRUITER', verticalId: world.verticals.v1 },
      ]),
    ).toEqual(keys('unassignedOpen'));
  });

  it('ASSIGNED + UNASSIGNED_OPEN: a recruiter reads assigned work of any status and OPEN vacancies nobody holds', async () => {
    expect(await as('recA')).toEqual(
      keys('assignedOpen', 'unassignedOpen', 'cancelled'),
    );
    expect(await as('recB')).toEqual(
      keys('unassignedOpen', 'recruiterInitiated'),
    );
    expect(await as('recC')).toEqual(keys('otherUnassigned', 'otherAssigned'));
    expect(await as('recD')).toEqual(keys('unassignedOpen', 'cancelled'));
  });

  it('UNASSIGNED_OPEN excludes ON_HOLD and DRAFT vacancies and ones that already have a recruiter', async () => {
    const shown = await as('recB');
    expect(shown).not.toContain('unassignedOnHold');
    expect(shown).not.toContain('draft');
    expect(shown).not.toContain('assignedOpen');
  });

  it('recruiter grants are bound to the role vertical', async () => {
    expect(
      await visible(world.users.recA, [
        { role: 'RECRUITER', verticalId: world.verticals.v2 },
      ]),
    ).toEqual(keys('otherUnassigned'));
  });

  it('mixed roles OR their grants and never widen a single scope', async () => {
    expect(
      await visible(world.users.tlA, [
        { role: 'TEAM_LEAD', verticalId: world.verticals.v1 },
        { role: 'RECRUITER', verticalId: world.verticals.v2 },
      ]),
    ).toEqual(
      keys('assignedOpen', 'unassignedOpen', 'cancelled', 'otherUnassigned'),
    );
  });

  it('Finance and users without roles read nothing', async () => {
    expect(await as('finance')).toEqual([]);
    expect(await as('nobody')).toEqual([]);
  });

  it('returns identities, position and participants with the visible rows', async () => {
    const scope = scopeFor(world.users.admin, world.roles.admin);
    const detail = await findVacancy(db, scope, world.v.cancelled);
    expect(detail).toMatchObject({
      status: 'CANCELLED',
      vertical: { id: world.verticals.v1 },
      position: { id: world.positions.p1, name: `Медіабаєр ${world.tag}` },
      teamLead: {
        id: world.users.tlA,
        fullName: 'Користувач tlA',
        isActive: true,
      },
      recruiterInitiated: false,
      headcount: 1,
      probationDays: 90,
      version: 1,
    });
    expect(detail!.recruiters.map((r) => r.id).sort()).toEqual(
      [world.users.recA, world.users.recD].sort(),
    );
    const initiated = await findVacancy(db, scope, world.v.recruiterInitiated);
    expect(initiated).toMatchObject({
      teamLead: null,
      recruiterInitiated: true,
    });
    expect(await findVacancy(db, scope, world.v.deleted)).toBeNull();
  });

  it('applies search and filters inside the scope', async () => {
    const scope = scopeFor(world.users.recA, world.roles.recA);
    const search = async (q: Record<string, unknown>) =>
      (
        await listVacancies(
          db,
          scope,
          vacancyListQuerySchema.parse({ limit: 100, ...q }),
        )
      ).items.map((i) => i.id);
    expect(await search({ status: 'CANCELLED' })).toEqual([world.v.cancelled]);
    expect(await search({ q: `Призначена Б ${world.tag}` })).toEqual([]);
    expect(await search({ q: `Призначена ${world.tag}` })).toEqual([
      world.v.assignedOpen,
    ]);
    const [outOfScope] =
      await admin`select public_no::text as no from app.vacancy where id = ${world.v.otherAssigned}`;
    expect(await search({ q: `V-${outOfScope!.no}` })).toEqual([]);
    const [inScope] =
      await admin`select public_no::text as no from app.vacancy where id = ${world.v.assignedOpen}`;
    expect(await search({ q: `v-${inScope!.no}` })).toEqual([
      world.v.assignedOpen,
    ]);
  });
});

describe('vacancy ownership through a readable application [STORY-VIS-03-1, D53, D157]', () => {
  const context = (
    name: Name = 'recB',
    roles: Roles = world.roles[name],
    aal: AuthAssurance = 'aal2',
    definitions?: RoleDefinitions,
  ): RequestContext => ({
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext(
      {
        userId: checkedUserId(world.users[name]),
        roles,
        aal,
        timezone: 'Europe/Kyiv',
      },
      definitions,
    ),
    db,
    clock: systemClock,
  });

  async function withApplication(
    options: {
      vacancyId?: string;
      candidateVerticalId?: string;
      routed?: boolean;
      values?: Partial<typeof schema.application.$inferInsert>;
    },
    run: (id: string) => Promise<void>,
  ) {
    const vacancyId = options.vacancyId ?? world.v.assignedOpen;
    const row = await writer
      .select()
      .from(schema.vacancy)
      .where(sql`${schema.vacancy.id} = ${vacancyId}`);
    const vacancy = row[0];
    if (!vacancy) throw new Error('Missing fixture vacancy');
    const candidateId = randomUUID();
    const id = randomUUID();
    const previousId = options.routed ? randomUUID() : null;
    await writer.insert(schema.candidate).values({
      id: candidateId,
      verticalId: vacancy.verticalId,
      fullName: `D53 ${world.tag}`,
      sourcerId: world.users.recB,
      ownerId: world.users.recB,
      createdBy: world.users.recB,
      sourcerSince: WORLD_OPENED_AT,
      lastActivityAt: WORLD_OPENED_AT,
    });
    try {
      const values = {
        candidateId,
        verticalId: vacancy.verticalId,
        positionId: vacancy.positionId,
        ownerId: world.users.recB,
        sourcerId: world.users.recB,
        createdBy: world.users.recB,
        stageEnteredAt: WORLD_OPENED_AT,
        lastActivityAt: WORLD_OPENED_AT,
      };
      if (previousId)
        await writer.insert(schema.application).values({
          ...values,
          id: previousId,
          vacancyId: world.v.recruiterInitiated,
          sourceType: 'DIRECT',
          stage: 'REJECTED',
          closedAt: WORLD_OPENED_AT,
          closedReasonCode: 'TL_DECLINED_PROFILE',
          routed: true,
          handoverDueAt: WORLD_OPENED_AT,
          handoverAt: WORLD_OPENED_AT,
        });
      await writer.insert(schema.application).values({
        ...values,
        id,
        vacancyId,
        sourceType: previousId ? 'ROUTED' : 'DIRECT',
        routedFromApplicationId: previousId,
        ...(options.candidateVerticalId
          ? { stage: 'WITHDRAWN', closedAt: WORLD_OPENED_AT }
          : {}),
        ...options.values,
      });
      if (options.candidateVerticalId)
        await writer
          .update(schema.candidate)
          .set({ verticalId: options.candidateVerticalId })
          .where(sql`${schema.candidate.id} = ${candidateId}`);
      await run(id);
    } finally {
      await admin`delete from app.application where id = ${id}`;
      if (previousId)
        await admin`delete from app.application where id = ${previousId}`;
      await admin`delete from app.candidate where id = ${candidateId}`;
    }
  }

  async function parity(ctx: RequestContext, id: string, allowed: boolean) {
    const page = await listVacancyPage(ctx, { limit: 100 });
    expect(page.items.some((item) => item.id === id)).toBe(allowed);
    expect(await countVacancies(db, vacancyListWhere(ctx.auth))).toBe(
      page.items.length,
    );
    if (allowed) expect((await getVacancyDetail(ctx, id)).id).toBe(id);
    else
      await expect(getVacancyDetail(ctx, id)).rejects.toBeInstanceOf(
        NotFoundError,
      );
  }

  it.each(['NEW', 'WITHDRAWN'] satisfies NonNullable<
    typeof schema.application.$inferInsert.stage
  >[])(
    'lists and opens an otherwise assigned vacancy through an owned %s application',
    async (stage) => {
      await withApplication(
        {
          values: {
            stage,
            ...(stage === 'WITHDRAWN' ? { closedAt: WORLD_OPENED_AT } : {}),
          },
        },
        async () => {
          await parity(context(), world.v.assignedOpen, true);
          const detail = await getVacancyDetail(
            context(),
            world.v.assignedOpen,
          );
          expect(detail).toMatchObject({
            canChangeUrgency: false,
            canSelfAssign: false,
            canAssignRecruiters: false,
            canSetTeamLead: false,
            statusActions: [],
          });
          await parity(context('recA'), world.v.assignedOpen, true);
        },
      );
    },
  );

  it('opens the routed next vacancy without assigning the owner', async () => {
    await withApplication({ routed: true }, async () => {
      await parity(context(), world.v.assignedOpen, true);
    });
  });

  it('does not widen access for a sourcer who is not the owner', async () => {
    await withApplication(
      { values: { ownerId: world.users.recA } },
      async () => {
        await parity(context(), world.v.assignedOpen, false);
        await parity(context(), world.v.recruiterInitiated, true);
      },
    );
  });

  it('does not use a soft-deleted application or an application outside its current candidate vertical', async () => {
    await withApplication(
      {
        values: {
          deletedAt: WORLD_OPENED_AT,
          deletedBy: world.users.admin,
          deleteReason: 'D53 fixture',
        },
      },
      async () => {
        await parity(context(), world.v.assignedOpen, false);
      },
    );
    await withApplication(
      { candidateVerticalId: world.verticals.v2 },
      async () => {
        await parity(context(), world.v.assignedOpen, false);
      },
    );
  });

  it('keeps ownership bound to effective grants and role verticals', async () => {
    await withApplication({}, async () => {
      await parity(
        context('recB', [
          { role: 'RECRUITER', verticalId: world.verticals.v2 },
        ]),
        world.v.assignedOpen,
        false,
      );
      await expect(
        listVacancyPage(context('recB', []), { limit: 100 }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        getVacancyDetail(context('recB', []), world.v.assignedOpen),
      ).rejects.toBeInstanceOf(NotFoundError);
      const definitions = {
        'custom:d53': [
          { permission: 'vacancy.read', scope: { kind: 'ASSIGNED' } },
        ],
      } satisfies RoleDefinitions;
      const readOnlyGrant = context(
        'recB',
        [{ role: 'custom:d53', verticalId: world.verticals.v1 }],
        'aal2',
        definitions,
      );
      await parity(readOnlyGrant, world.v.assignedOpen, false);
      for (const name of ['finance', 'nobody'] satisfies Name[])
        await expect(
          getVacancyDetail(context(name), world.v.assignedOpen),
        ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        getVacancyDetail(
          context('admin', world.roles.admin, 'aal1'),
          world.v.assignedOpen,
        ),
      ).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    });
  });

  it('does not cross vacancy verticals or private and deleted vacancy boundaries', async () => {
    for (const vacancyId of [
      world.v.otherAssigned,
      world.v.draft,
      world.v.deleted,
    ])
      await withApplication({ vacancyId }, async () => {
        await parity(context(), vacancyId, false);
      });
    const cancelledDraft = await world.addVacancy({
      status: 'CANCELLED',
      opened_at: null,
      closed_at: WORLD_OPENED_AT,
      cancelled_at: WORLD_OPENED_AT,
    });
    await withApplication({ vacancyId: cancelledDraft }, async () => {
      await parity(context(), cancelledDraft, false);
    });
  });

  it('does not grant assignment, claim or other write controls through the read arm', async () => {
    await withApplication({}, async () => {
      await expect(
        assignVacancyRecruiters(context(), world.v.assignedOpen, {
          expectedVersion: 1,
          recruiterIds: [world.users.recB],
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        claimVacancy(context(), world.v.assignedOpen, {}),
      ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
      const assignments =
        await admin`select user_id from app.vacancy_recruiter where vacancy_id = ${world.v.assignedOpen}`;
      expect(assignments.map((row) => row.user_id)).toEqual([world.users.recA]);
    });
  });
});

describe('title search matches wildcards and backslashes literally [SEC-VAC-01]', () => {
  const titles = (suffix: string) => ({
    percent: `Знижка 100% ${suffix}`,
    plain: `Знижка 100 ${suffix}`,
    underscore: `Ключ a_b ${suffix}`,
    letter: `Ключ aXb ${suffix}`,
    backslash: `Шлях c:\\tmp ${suffix}`,
    slash: `Шлях c:/tmp ${suffix}`,
  });

  it('never lets %, _ or \\ in the query act as a pattern', async () => {
    const closed = {
      status: 'CANCELLED',
      closed_at: WORLD_OPENED_AT,
      cancelled_at: WORLD_OPENED_AT,
    };
    const added = titles(world.tag);
    const ids = Object.fromEntries(
      await Promise.all(
        Object.entries(added).map(
          async ([key, title]): Promise<[string, string]> => [
            key,
            await world.addVacancy({ title, ...closed }),
          ],
        ),
      ),
    );
    const scope = scopeFor(world.users.admin, world.roles.admin);
    const search = async (q: string) =>
      (
        await listVacancies(
          db,
          scope,
          vacancyListQuerySchema.parse({ limit: 100, q }),
        )
      ).items
        .map((item) => item.id)
        .sort();

    expect(await search(`100% ${world.tag}`)).toEqual([ids.percent]);
    expect(await search(`a_b ${world.tag}`)).toEqual([ids.underscore]);
    expect(await search(`c:\\tmp ${world.tag}`)).toEqual([ids.backslash]);
    expect(await search(`%${world.tag}`)).toEqual([]);
    expect(await search(`_${world.tag}`)).toEqual([]);
    expect(await search(`\\${world.tag}`)).toEqual([]);
    expect(await search(`Знижка 100 ${world.tag}`)).toEqual([ids.plain]);
    expect(await search(`Шлях c:/tmp ${world.tag}`)).toEqual([ids.slash]);
  });
});

describe('vacancy salary response snapshot by role [Q-161, DG-10, VIS-01..03]', () => {
  const SALARY = {
    salaryMinMinor: '250000',
    salaryMaxMinor: '400000',
    salaryCurrency: 'USD',
  };
  const SALARY_KEYS = Object.keys(SALARY);

  const ctxFor = (userId: string, roles: Roles): RequestContext => ({
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: auth(userId, roles),
    db,
    clock: systemClock,
  });
  const named = (name: Name) => ctxFor(world.users[name], world.roles[name]);
  const headHr = () =>
    ctxFor(randomUUID(), [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }]);

  beforeAll(async () => {
    await admin`update app.vacancy set salary_min_minor = ${SALARY.salaryMinMinor}, salary_max_minor = ${SALARY.salaryMaxMinor}, salary_currency = ${SALARY.salaryCurrency}
      where id in ${admin([world.v.assignedOpen, world.v.unassignedOpen, world.v.otherAssigned])}`;
  });

  it('detail exposes the salary range identically to every role that can see the vacancy', async () => {
    const baseline = await getVacancyDetail(
      named('admin'),
      world.v.assignedOpen,
    );
    expect(vacancyDetailSchema.safeParse(baseline).success).toBe(true);
    expect(baseline).toMatchObject(SALARY);

    const readers = {
      'head recruiter': named('head'),
      'head HR': headHr(),
      HR: named('hr'),
      'owning team lead': named('tlA'),
      'assigned recruiter': named('recA'),
    };
    for (const [label, ctx] of Object.entries(readers))
      expect(
        vacancyData(await getVacancyDetail(ctx, world.v.assignedOpen)),
        label,
      ).toEqual(vacancyData(baseline));
  });

  it('detail exposes the salary range to a recruiter who is not assigned to an OPEN unassigned vacancy', async () => {
    const baseline = await getVacancyDetail(
      named('admin'),
      world.v.unassignedOpen,
    );
    expect(baseline).toMatchObject(SALARY);
    expect(baseline.recruiters).toEqual([]);

    const readers = {
      'unassigned recruiter': named('recB'),
      'other unassigned recruiter': named('recD'),
      'head recruiter': named('head'),
      'head HR': headHr(),
      HR: named('hr'),
      'owning team lead': named('tlA'),
    };
    for (const [label, ctx] of Object.entries(readers))
      expect(
        vacancyData(await getVacancyDetail(ctx, world.v.unassignedOpen)),
        label,
      ).toEqual(vacancyData(baseline));
  });

  it('out-of-scope roles get 404 and never receive the salary range', async () => {
    const denied: [string, RequestContext, string][] = [
      ['recruiter of another vertical', named('recC'), world.v.assignedOpen],
      ['team lead of another vertical', named('tlC'), world.v.assignedOpen],
      ['team lead of another vacancy', named('tlB'), world.v.assignedOpen],
      ['recruiter on an assigned vacancy', named('recB'), world.v.assignedOpen],
      ['Finance', named('finance'), world.v.assignedOpen],
      ['user without roles', named('nobody'), world.v.assignedOpen],
      [
        'head recruiter of another vertical',
        named('head'),
        world.v.otherAssigned,
      ],
      ['team lead of the first vertical', named('tlA'), world.v.otherAssigned],
    ];
    for (const [label, ctx, id] of denied)
      await expect(getVacancyDetail(ctx, id), label).rejects.toBeInstanceOf(
        NotFoundError,
      );

    for (const name of ['finance', 'nobody'] satisfies Name[])
      await expect(
        listVacancyPage(named(name), { limit: 100 }),
        name,
      ).rejects.toBeInstanceOf(NotFoundError);
    const recC = await listVacancyPage(named('recC'), {
      vertical: world.verticals.v1,
      limit: 100,
    });
    expect(recC.items).toEqual([]);
  });

  it('the list DTO carries no salary field for any role; the range is a detail-only contract', async () => {
    const page = await listVacancyPage(named('admin'), {
      vertical: world.verticals.v1,
      limit: 100,
    });
    const salaried = page.items.filter((item) =>
      [world.v.assignedOpen, world.v.unassignedOpen].includes(item.id),
    );
    expect(salaried).toHaveLength(2);
    for (const item of page.items)
      for (const key of SALARY_KEYS) expect(item).not.toHaveProperty(key);

    const asRecruiter = await listVacancyPage(named('recB'), {
      vertical: world.verticals.v1,
      limit: 100,
    });
    expect(asRecruiter.items.length).toBeGreaterThan(0);
    for (const item of asRecruiter.items)
      for (const key of SALARY_KEYS) expect(item).not.toHaveProperty(key);
  });
});

describe('open vacancy work [ROLE-06, D24, D43, STORY-ROLE-06-1]', () => {
  const open = (name: Name, remaining?: Roles) =>
    userHasOpenVacancyWork(db, world.users[name], remaining);

  it('detects led and assigned OPEN/ON_HOLD work and ignores closed, deleted or draft work', async () => {
    expect(await open('tlA')).toBe(true);
    expect(await open('tlB')).toBe(true);
    expect(await open('recA')).toBe(true);
    expect(await open('recB')).toBe(true);
    expect(await open('recD')).toBe(false);
    expect(await open('admin')).toBe(false);
    expect(await open('nobody')).toBe(false);
  });

  it('does not treat a cancelled vacancy led by a Team Lead as open work [D98]', async () => {
    const rolledBack = Symbol('rollback');
    await db
      .transaction(async (tx) => {
        await tx.execute(
          sql`update app.vacancy set status = 'CANCELLED', closed_at = now(), cancelled_at = now() where id = ${world.v.unassignedOnHold}`,
        );
        expect(await userHasOpenVacancyWork(tx, world.users.tlB)).toBe(false);
        throw rolledBack;
      })
      .catch((error: unknown) => {
        if (error !== rolledBack) throw error;
      });
    expect(await open('tlB')).toBe(true);
  });

  it('evaluates the proposed remaining roles per vertical and per responsibility', async () => {
    const v1 = world.verticals.v1;
    const v2 = world.verticals.v2;
    const role = (name: string, verticalId: string | null = v1) => ({
      role: name,
      verticalId,
    });
    expect(await open('tlA', [role('TEAM_LEAD')])).toBe(false);
    expect(await open('tlA', [role('TEAM_LEAD'), role('HR', v2)])).toBe(false);
    expect(await open('tlA', [role('TEAM_LEAD', v2)])).toBe(true);
    expect(await open('tlA', [role('RECRUITER')])).toBe(true);
    expect(await open('tlA', [])).toBe(true);
    expect(await open('recA', [role('RECRUITER')])).toBe(false);
    expect(await open('recA', [role('HEAD_RECRUITER')])).toBe(false);
    expect(
      await open('recA', [role('RECRUITER'), role('HEAD_RECRUITER')]),
    ).toBe(false);
    expect(await open('recA', [role('TEAM_LEAD')])).toBe(true);
    expect(await open('recA', [role('RECRUITER', v2)])).toBe(true);
    expect(await open('recA', [])).toBe(true);
    expect(await open('recD', [])).toBe(false);
  });
});
