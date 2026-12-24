import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { lockUser } from '../../server/repositories/auth';
import { setInviteRightColumns } from '../../server/repositories/invite-delegation';
import {
  completeInviteGoogle,
  createInvite,
  inspectInvite,
} from '../../server/services/auth/invite';
import {
  reinviteAny,
  resendAnyInvite,
  revokeAnyInvite,
  sendNewInvite,
} from '../../server/services/auth/invite-actions';
import { listOwnInvitePage } from '../../server/services/auth/invite-delegated';
import {
  changeInviteeEmail,
  reinviteUser,
  resendInvite,
  revokeInvite,
} from '../../server/services/auth/invite-manage';
import { getUserDetail } from '../../server/services/user';
import { deactivateUser } from '../../server/services/user-activation';
import { setInviteRight } from '../../server/services/user-invite-right';
import { updateUserRoles } from '../../server/services/user-roles';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { createTemporaryDatabase } from './temporary-database';

const HOUR = 3_600_000;
let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: postgres.Sql;
let db: ReturnType<typeof drizzle<typeof schema>>;
let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let now = new Date('2026-12-24T08:00:00Z');
const clock = { now: () => new Date(now) };
const gambling = randomUUID();
const crypto = randomUUID();

beforeAll(async () => {
  database = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz, created_at timestamptz not null default now())`;
    await admin`create table auth.mfa_factors (id uuid primary key, user_id uuid not null, factor_type text not null, status text not null, secret text)`;
  });
  client = postgres(database.source.DATABASE_URL, { max: 6, prepare: false });
  db = drizzle(client, { schema });
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  await db.insert(schema.vertical).values([
    { id: gambling, name: 'Гемблінг' },
    { id: crypto, name: 'Крипто' },
  ]);
}, 120_000);
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), client.end()]);
  await database.drop();
});

type Roles = { role: string; verticalId: string | null }[];
const headRecruiter: Roles = [{ role: 'HEAD_RECRUITER', verticalId: gambling }];
const recruiter: Roles = [{ role: 'RECRUITER', verticalId: gambling }];

async function person(roles: Roles, fullName = 'Ольга Керівниця') {
  const id = randomUUID();
  await db.insert(schema.appUser).values({
    id,
    email: `${id}@fixture.test`,
    fullName,
    activatedAt: clock.now(),
  });
  if (roles.length)
    await db
      .insert(schema.userRole)
      .values(roles.map((role) => ({ ...role, userId: id })));
  return { id, roles };
}

type Person = Awaited<ReturnType<typeof person>>;

async function contextOf(
  who: Person,
  canInvite = true,
  aal: 'aal1' | 'aal2' = 'aal2',
): Promise<RequestContext> {
  const roles = await db
    .select({
      role: schema.userRole.role,
      verticalId: schema.userRole.verticalId,
    })
    .from(schema.userRole)
    .where(eq(schema.userRole.userId, who.id));
  return {
    auth: buildAuthContext({
      userId: who.id as UserId,
      roles,
      aal,
      canInvite,
      timezone: 'Europe/Kyiv',
    }),
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: 'Invite delegation QA',
    mutationId: null,
  };
}

const sentMail: { to: string; text: string }[] = [];
const mailDeps = {
  appUrl: () => 'https://hiring.fixture.test',
  sendEmail: async (message: { to: string; text: string }) => {
    sentMail.push(message);
    return true;
  },
  setBanned: async () => true,
  rateLimitSecret: () => 'x'.repeat(40),
  admin: () => ({ setBanned: async () => true }),
} as unknown as Parameters<typeof createInvite>[0];
const mailer = () => mailDeps;

const versionOf = async (userId: string) =>
  (
    await db
      .select({ version: schema.appUser.version })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, userId))
  )[0]!.version;

async function switchRight(admin: Person, head: Person, enabled: boolean) {
  return setInviteRight(await contextOf(admin), head.id, {
    enabled,
    expectedVersion: await versionOf(head.id),
  });
}

async function setup(roles: Roles = headRecruiter, enabled = true) {
  const admin = await person([{ role: 'ADMIN', verticalId: null }], 'Адмін');
  const head = await person(roles);
  if (enabled) await switchRight(admin, head, true);
  return { admin, head };
}

const newInvite = (roles: Roles = recruiter, email?: string) => ({
  email: email ?? `${randomUUID()}@fixture.test`,
  fullName: 'Марія Запрошена',
  roles,
});

const send = async (head: Person, input = newInvite()) =>
  sendNewInvite(mailer(), await contextOf(head), input);

const invitesOf = (userId: string) =>
  db
    .select()
    .from(schema.userInvite)
    .where(eq(schema.userInvite.userId, userId))
    .orderBy(schema.userInvite.createdAt, schema.userInvite.id);

const denials = async (actorId: string) =>
  (
    await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, actorId),
          eq(schema.auditLog.action, 'user.invite_denied'),
          eq(schema.auditLog.result, 'DENIED'),
        ),
      )
      .orderBy(schema.auditLog.id)
  ).map((row) => (row.details as { reason: string }).reason);

const userByEmail = (email: string) =>
  db
    .select({ id: schema.appUser.id })
    .from(schema.appUser)
    .where(eq(schema.appUser.email, email));

const lastToken = () =>
  /#t=([A-Za-z0-9_-]{43})/.exec(sentMail.at(-1)!.text)![1]!;

const accept = (token: string, email: string) =>
  completeInviteGoogle(
    {
      auth: null,
      db,
      clock,
      requestId: randomUUID(),
      ip: null,
      userAgent: null,
      mutationId: null,
    },
    token,
    { authUserId: randomUUID(), sessionId: randomUUID(), aal: 'aal1' },
    { email, verified: true },
  );

describe('Invite right switch [ROLE-05, D210]', () => {
  it('is granted and removed by an Admin with event and audit on the head', async () => {
    const { admin, head } = await setup();
    const detail = await getUserDetail(await contextOf(admin), head.id);
    expect(detail.inviteRight).toEqual({
      enabled: true,
      pendingCount: 0,
      pendingRoles: [],
      pairs: [
        {
          role: 'RECRUITER',
          vertical: { id: gambling, name: 'Гемблінг' },
          pendingCount: 0,
        },
      ],
    });
    expect(await switchRight(admin, head, false)).toMatchObject({
      enabled: false,
      revokedInvitations: 0,
    });
    const events = await db
      .select({ type: schema.entityEvent.type })
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.subjectId, head.id))
      .orderBy(schema.entityEvent.id);
    expect(events.map((e) => e.type)).toEqual([
      'user.invite_right_granted',
      'user.invite_right_removed',
    ]);
  });

  it('refuses a person without a head role and changes nothing', async () => {
    const { admin } = await setup();
    const plain = await person(recruiter);
    await expect(switchRight(admin, plain, true)).rejects.toMatchObject({
      code: 'INVITE_RIGHT_NOT_ELIGIBLE',
    });
    expect(
      (await getUserDetail(await contextOf(admin), plain.id)).inviteRight,
    ).toBeNull();
    expect(await versionOf(plain.id)).toBe(1);
  });

  it('answers 404 to a head, MFA_REQUIRED to an aal1 Admin, conflict on a stale card', async () => {
    const { admin, head } = await setup();
    const input = { enabled: false, expectedVersion: await versionOf(head.id) };
    await expect(
      setInviteRight(await contextOf(head), head.id, input),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      setInviteRight(await contextOf(admin, true, 'aal1'), head.id, input),
    ).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    await expect(
      setInviteRight(await contextOf(admin), head.id, {
        enabled: false,
        expectedVersion: 1,
      }),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
    await expect(
      setInviteRight(await contextOf(admin), head.id, {
        ...input,
        enabled: true,
      }),
    ).rejects.toMatchObject({ code: 'INVITE_RIGHT_UNCHANGED' });
  });
});

describe('Admin and Finance never act as inviters [ROLE-05, D210]', () => {
  const extras = [
    { role: 'ADMIN', verticalId: null },
    { role: 'FINANCE', verticalId: null },
  ];

  it.each(extras)(
    'refuses the switch to a head who also holds $role',
    async (extra) => {
      const { admin } = await setup();
      const mixed = await person([...headRecruiter, extra]);
      await expect(switchRight(admin, mixed, true)).rejects.toMatchObject({
        code: 'INVITE_RIGHT_NOT_ELIGIBLE',
      });
      expect(
        (await getUserDetail(await contextOf(admin), mixed.id)).inviteRight,
      ).toBeNull();
    },
  );

  it.each(extras)('adding $role ends the right and revokes', async (extra) => {
    const { admin, head } = await setup();
    const pending = await send(head);
    await updateUserRoles(await contextOf(admin), head.id, {
      roles: [...headRecruiter, extra],
      expectedVersion: await versionOf(head.id),
    });
    expect((await invitesOf(pending.userId))[0]?.status).toBe('REVOKED');
    const [row] = await db
      .select({ at: schema.appUser.inviteRightGrantedAt })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, head.id));
    expect(row?.at).toBeNull();
  });

  it.each(extras)(
    'ignores a stored switch once $role is held',
    async (extra) => {
      const { head } = await setup();
      await db.insert(schema.userRole).values({ ...extra, userId: head.id });
      const input = newInvite();
      const code = extra.role === 'ADMIN' ? 'MFA_REQUIRED' : 'NOT_FOUND';
      await expect(
        sendNewInvite(mailer(), await contextOf(head, true, 'aal1'), input),
      ).rejects.toMatchObject({ code });
      expect(await userByEmail(input.email)).toHaveLength(0);
    },
  );
});

describe('Delegated invite scope [ROLE-05, D210]', () => {
  it('invites the allowed pair, names the inviter in the letter and returns no link', async () => {
    const { head } = await setup();
    const input = newInvite();
    const created = await send(head, input);
    expect(Object.keys(created).sort()).toEqual([
      'delivered',
      'expiresAt',
      'inviteId',
      'userId',
    ]);
    const [invite] = await invitesOf(created.userId);
    expect(invite).toMatchObject({ delegated: true, invitedBy: head.id });
    expect(sentMail.at(-1)!.text).toContain(
      'Ольга Керівниця запрошує вас до системи рекрутингу Hiring.',
    );
    expect(sentMail.at(-1)!.text).not.toContain('Адміністратор');
  });

  it.each([
    ['another vertical', [{ role: 'RECRUITER', verticalId: crypto }]],
    ['another role', [{ role: 'HR', verticalId: gambling }]],
    ['Admin', [{ role: 'ADMIN', verticalId: null }]],
    ['Finance', [{ role: 'FINANCE', verticalId: null }]],
    ['a Head', headRecruiter],
    ['a Team Lead', [{ role: 'TEAM_LEAD', verticalId: gambling }]],
    [
      'one allowed and one forbidden pair',
      [...recruiter, { role: 'HR', verticalId: gambling }],
    ],
  ])('refuses %s as a whole and audits it', async (_name, roles) => {
    const { head } = await setup();
    const input = newInvite(roles);
    const sent = sentMail.length;
    await expect(send(head, input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await userByEmail(input.email)).toHaveLength(0);
    expect(sentMail).toHaveLength(sent);
    expect(await denials(head.id)).toEqual(['OUT_OF_SCOPE']);
  });

  it('gives each head role only its own pair', async () => {
    const { head } = await setup([
      ...headRecruiter,
      { role: 'HEAD_HR', verticalId: crypto },
    ]);
    await send(head, newInvite(recruiter));
    await send(head, newInvite([{ role: 'HR', verticalId: crypto }]));
    for (const roles of [
      [{ role: 'RECRUITER', verticalId: crypto }],
      [{ role: 'HR', verticalId: gambling }],
    ])
      await expect(send(head, newInvite(roles))).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
  });

  it('answers 404 without the switch and to a recruiter', async () => {
    const { head } = await setup(headRecruiter, false);
    const plain = await person(recruiter);
    for (const who of [head, plain])
      await expect(
        sendNewInvite(mailer(), await contextOf(who, false), newInvite()),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const stale = newInvite();
    await expect(send(head, stale)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await userByEmail(stale.email)).toHaveLength(0);
    expect(await denials(head.id)).toEqual(['NO_RIGHT']);
  });

  it('answers one neutral code for a taken address and INVITE_OWN for an own one', async () => {
    const { admin, head } = await setup();
    const active = await person([{ role: 'HR', verticalId: crypto }]);
    const adminInvited = newInvite();
    await createInvite(mailer(), await contextOf(admin), adminInvited);
    for (const email of [`${active.id}@fixture.test`, adminInvited.email]) {
      const failure = await send(head, newInvite(recruiter, email)).catch(
        (error: unknown) => error,
      );
      expect(failure).toMatchObject({
        code: 'INVITE_EMAIL_UNAVAILABLE',
        details: {},
        errors: [],
      });
    }
    const own = newInvite();
    const created = await send(head, own);
    await expect(send(head, own)).rejects.toMatchObject({
      code: 'INVITE_OWN',
      details: { userId: created.userId },
    });
  });

  it('limits an inviter to 20 sends in 24 hours, duplicates included', async () => {
    const { head } = await setup();
    const taken = await person(recruiter);
    const first = await send(head);
    await expect(
      send(head, newInvite(recruiter, `${taken.id}@fixture.test`)),
    ).rejects.toMatchObject({ code: 'INVITE_EMAIL_UNAVAILABLE' });
    for (let sends = 0; sends < 18; sends += 1)
      await resendAnyInvite(mailer(), await contextOf(head), first.userId);
    const results = await Promise.allSettled([send(head), send(head)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(
      resendAnyInvite(mailer(), await contextOf(head), first.userId),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    now = new Date(now.getTime() + 24 * HOUR + 1000);
    await expect(send(head)).resolves.toMatchObject({ delivered: true });
  });
});

describe('Own invitations only [ROLE-05, D210]', () => {
  it('lets the inviter resend, revoke and invite again', async () => {
    const { head } = await setup();
    const { userId } = await send(head);
    await resendAnyInvite(mailer(), await contextOf(head), userId);
    await revokeAnyInvite(await contextOf(head), userId);
    now = new Date(now.getTime() + 1000);
    await reinviteAny(mailer(), await contextOf(head), userId);
    const rows = await invitesOf(userId);
    expect(rows.map((r) => [r.status, r.delegated])).toEqual([
      ['REVOKED', true],
      ['PENDING', true],
    ]);
  });

  it('hides another inviter and Admin invitations', async () => {
    const { admin, head } = await setup();
    const other = await person(headRecruiter);
    await switchRight(admin, other, true);
    const theirs = await send(other);
    const admins = await createInvite(
      mailer(),
      await contextOf(admin),
      newInvite(),
    );
    for (const userId of [theirs.userId, admins.userId, randomUUID()]) {
      const ctx = await contextOf(head);
      for (const action of [
        () => resendAnyInvite(mailer(), ctx, userId),
        () => revokeAnyInvite(ctx, userId),
        () => reinviteAny(mailer(), ctx, userId),
      ])
        await expect(action()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect((await invitesOf(theirs.userId))[0]).toMatchObject({
      status: 'PENDING',
      version: 1,
    });
  });

  it('keeps an Admin revocation final and an extended invitee Admin-only', async () => {
    const { admin, head } = await setup();
    const revoked = await send(head);
    await revokeInvite(await contextOf(admin), revoked.userId);
    await expect(
      reinviteAny(mailer(), await contextOf(head), revoked.userId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const extended = await send(head);
    await updateUserRoles(await contextOf(admin), extended.userId, {
      roles: [...recruiter, { role: 'HR', verticalId: crypto }],
      expectedVersion: await versionOf(extended.userId),
    });
    const ctx = await contextOf(head);
    await expect(
      resendAnyInvite(mailer(), ctx, extended.userId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(revokeAnyInvite(ctx, extended.userId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await denials(head.id)).toEqual([
      'REVOKED_BY_ADMIN',
      'BEYOND_SCOPE',
      'BEYOND_SCOPE',
    ]);
    const page = await listOwnInvitePage(ctx, {});
    expect(page.items.map((i) => [i.status, i.managedByAdmin])).toEqual(
      expect.arrayContaining([
        ['REVOKED', true],
        ['INVITED', true],
      ]),
    );
  });

  it('stops being own after the Admin changes the email, and Admin resend keeps the inviter name', async () => {
    const { admin, head } = await setup();
    const kept = await send(head);
    await resendInvite(mailer(), await contextOf(admin), kept.userId);
    expect(sentMail.at(-1)!.text).toContain('Ольга Керівниця');

    const moved = await send(head);
    await changeInviteeEmail(mailer(), await contextOf(admin), moved.userId, {
      email: `${randomUUID()}@fixture.test`,
      expectedVersion: await versionOf(moved.userId),
    });
    expect(sentMail.at(-1)!.text).toContain('Адміністратор');
    await expect(
      resendAnyInvite(mailer(), await contextOf(head), moved.userId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const page = await listOwnInvitePage(await contextOf(head), {});
    expect(page.items.map((i) => i.userId)).toEqual([kept.userId]);
    expect(
      (await getUserDetail(await contextOf(admin), kept.userId)).invitedBy,
    ).toMatchObject({ id: head.id });
  });

  it('lists own invitations with a cursor and shows accepted ones without actions', async () => {
    const { head } = await setup();
    const input = newInvite();
    const first = await send(head, input);
    expect(await accept(lastToken(), input.email)).toBe(true);
    now = new Date(now.getTime() + 1000);
    const second = await send(head);
    const ctx = await contextOf(head);
    const one = await listOwnInvitePage(ctx, { limit: 1 });
    expect(one.items.map((i) => i.userId)).toEqual([second.userId]);
    const two = await listOwnInvitePage(ctx, {
      limit: 1,
      cursor: one.nextCursor!,
    });
    expect(two.nextCursor).toBeNull();
    expect(two.items).toMatchObject([
      {
        userId: first.userId,
        status: 'ACCEPTED',
        managedByAdmin: false,
        actions: { resend: false, revoke: false, reinvite: false },
      },
    ]);
  });
});

describe('Losing the right revokes pending invitations [ROLE-05, D210 G1]', () => {
  it('switch-off revokes pending delegated invites only', async () => {
    const { admin, head } = await setup();
    const acceptedInput = newInvite();
    const accepted = await send(head, acceptedInput);
    await accept(lastToken(), acceptedInput.email);
    const pendingInput = newInvite();
    const pending = await send(head, pendingInput);
    const token = lastToken();
    expect(await switchRight(admin, head, false)).toMatchObject({
      revokedInvitations: 1,
    });
    expect((await invitesOf(pending.userId))[0]).toMatchObject({
      status: 'REVOKED',
      revokedBy: admin.id,
    });
    expect((await invitesOf(accepted.userId))[0]?.status).toBe('ACCEPTED');
    expect(await accept(token, pendingInput.email)).toBe(false);
    await switchRight(admin, head, true);
    await expect(
      reinviteAny(mailer(), await contextOf(head), pending.userId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      reinviteUser(mailer(), await contextOf(admin), pending.userId),
    ).resolves.toMatchObject({ delivered: true });
  });

  it('refuses acceptance when the right is gone but the invite is still pending', async () => {
    const { head } = await setup();
    const input = newInvite();
    await send(head, input);
    const token = lastToken();
    await setInviteRightColumns(db, head.id, null);
    expect(await accept(token, input.email)).toBe(false);
    expect(
      await inspectInvite(
        mailer(),
        {
          auth: null,
          db,
          clock,
          requestId: randomUUID(),
          ip: null,
          userAgent: null,
          mutationId: null,
        },
        { token },
      ),
    ).toEqual({ state: 'INVALID' });
  });

  it('narrowing the head roles revokes only the lost pair; the last head role ends the right', async () => {
    const { admin, head } = await setup([
      ...headRecruiter,
      { role: 'HEAD_HR', verticalId: crypto },
    ]);
    const kept = await send(head, newInvite(recruiter));
    const lost = await send(
      head,
      newInvite([{ role: 'HR', verticalId: crypto }]),
    );
    await updateUserRoles(await contextOf(admin), head.id, {
      roles: headRecruiter,
      expectedVersion: await versionOf(head.id),
    });
    expect((await invitesOf(kept.userId))[0]?.status).toBe('PENDING');
    expect((await invitesOf(lost.userId))[0]?.status).toBe('REVOKED');
    await updateUserRoles(await contextOf(admin), head.id, {
      roles: recruiter,
      expectedVersion: await versionOf(head.id),
    });
    expect((await invitesOf(kept.userId))[0]?.status).toBe('REVOKED');
    const [row] = await db
      .select({ at: schema.appUser.inviteRightGrantedAt })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, head.id));
    expect(row?.at).toBeNull();
  });

  it('deactivation ends the right and revokes', async () => {
    const { admin, head } = await setup();
    const pending = await send(head);
    await deactivateUser(mailer(), await contextOf(admin), head.id, {
      expectedVersion: await versionOf(head.id),
    });
    expect((await invitesOf(pending.userId))[0]?.status).toBe('REVOKED');
    const [row] = await db
      .select({ at: schema.appUser.inviteRightGrantedAt })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, head.id));
    expect(row?.at).toBeNull();
  });
});

describe('Switch-off races [ROLE-05, D210]', () => {
  it('a create that waits for the switch-off saves nothing', async () => {
    const { head } = await setup();
    const input = newInvite();
    const ctx = await contextOf(head);
    let settled = false;
    let creating: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await lockUser(tx, head.id);
      creating = sendNewInvite(mailer(), ctx, input)
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      await new Promise((done) => setTimeout(done, 300));
      expect(settled).toBe(false);
      await setInviteRightColumns(tx, head.id, null);
    });
    expect(await creating).toMatchObject({ code: 'NOT_FOUND' });
    expect(await userByEmail(input.email)).toHaveLength(0);
  });

  it('never leaves a pending delegated invite after a concurrent switch-off', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { admin, head } = await setup();
      const existing = await send(head);
      const ctx = await contextOf(head);
      const off = () => switchRight(admin, head, false);
      const actions = [
        sendNewInvite(mailer(), ctx, newInvite()),
        resendAnyInvite(mailer(), ctx, existing.userId),
      ];
      const [switched] = await Promise.allSettled([off(), ...actions]);
      expect(switched.status).toBe('fulfilled');
      const pending = await db
        .select({ id: schema.userInvite.id })
        .from(schema.userInvite)
        .where(
          and(
            eq(schema.userInvite.invitedBy, head.id),
            eq(schema.userInvite.status, 'PENDING'),
          ),
        );
      expect(pending).toEqual([]);
    }
  });

  it('serialises acceptance with switch-off without a deadlock', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { admin, head } = await setup();
      const input = newInvite();
      const { userId } = await send(head, input);
      const token = lastToken();
      const [accepted, switched] = await Promise.all([
        accept(token, input.email),
        switchRight(admin, head, false),
      ]);
      const [invite] = await invitesOf(userId);
      expect(invite?.status).toBe(accepted ? 'ACCEPTED' : 'REVOKED');
      expect(switched.revokedInvitations).toBe(accepted ? 0 : 1);
    }
  });
});

describe('Delegation through the request context [ROLE-05, D210]', () => {
  it('grants the invite permission only while the switch is on', async () => {
    const { loadAuthContext } =
      await import('../../server/context/request-context');
    await fixture.run(async ({ ctx, user, identity }) => {
      await ctx.db.insert(schema.userRole).values({
        userId: user.id,
        role: 'HEAD_HR',
        verticalId: user.verticalId,
      });
      const load = () => loadAuthContext(ctx.db, identity, ctx.clock);
      expect((await load()).grants.has('user.invite.hr')).toBe(false);
      await setInviteRightColumns(ctx.db, user.id, {
        by: user.id,
        at: ctx.clock.now(),
      });
      const auth = await load();
      expect(auth.grants.get('user.invite.hr')).toEqual([
        { scope: { kind: 'VERTICAL' }, verticalIds: [user.verticalId] },
      ]);
      expect(auth.grants.has('user.invite.recruiter')).toBe(false);
      expect(auth.grants.has('settings.users.manage')).toBe(false);
    });
  });
});
