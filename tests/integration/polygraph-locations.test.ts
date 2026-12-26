import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as AUDIT } from '../../app/api/v1/audit/route';
import { GET as OPTIONS } from '../../app/api/v1/polygraph-locations/route';
import { PATCH } from '../../app/api/v1/settings/polygraph-locations/[locationId]/route';
import { GET, POST } from '../../app/api/v1/settings/polygraph-locations/route';
import { POLYGRAPH_PLACE_WRITE_RATE_LIMIT } from '../../lib/polygraph-options';
import {
  polygraphLocationListSchema,
  polygraphLocationOptionsSchema,
  polygraphLocationSchema,
} from '../../lib/schemas/polygraph-location';
import * as schema from '../../server/db/schema';
import { demoId } from '../../server/db/seed/index';
import { TEST_APP_URL } from '../support/auth-fakes';
import {
  apiRequest as request,
  createRouteDatabase,
  signInIdentity,
} from './route-session';

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  identity: null as unknown,
}));

vi.mock('../../server/context/app', () => ({
  appContextDependencies: {
    db: () => holder.db,
    clock: { now: () => new Date('2026-11-16T08:00:00Z') },
    verifyIdentity: async () => holder.identity,
  },
}));

let db: Awaited<ReturnType<typeof createRouteDatabase>>;

const identities = new Map<
  string,
  Awaited<ReturnType<typeof signInIdentity>>
>();

async function signIn(email: string, aal: 'aal1' | 'aal2' = 'aal1') {
  let identity = identities.get(email);
  if (!identity) {
    identity = await signInIdentity(db, email);
    identities.set(email, identity);
    await db.admin`update app.user_session set mfa_verified_at = now()
      where session_id = ${identity.sessionId}`;
  }
  holder.identity = { ...identity, aal };
}
const admin = () => signIn('admin@demo', 'aal2');

const BASE = '/settings/polygraph-locations';
const on = (locationId: string) => ({
  params: Promise.resolve({ locationId }),
});
const none = { params: Promise.resolve({}) };
const list = () => GET(request('GET', BASE), none);
const picker = () => OPTIONS(request('GET', '/polygraph-locations'), none);
const create = (body: unknown, key: string = randomUUID()) =>
  POST(request('POST', BASE, body, key), none);
const patch = (id: string, body: unknown, key: string = randomUUID()) =>
  PATCH(request('PATCH', `${BASE}/${id}`, body, key), on(id));

const fields = (name: string) => ({
  name,
  city: 'Київ',
  address: 'вул. Тестова, 1',
});
const stored = async (response: Response) =>
  polygraphLocationSchema.parse(await response.json());
const made = async (name: string) => stored(await create(fields(name)));
const codeOf = async (response: Response) =>
  ((await response.json()) as { code: string }).code;
const auditRows = (id: string) =>
  db.admin<
    { action: string; before: unknown; after: unknown }[]
  >`select action, before, after from app.audit_log
    where entity_type = 'polygraph_location' and entity_id = ${id} order by id`;
const count = async (name: string) =>
  (
    await db.admin<{ n: number }[]>`select count(*)::int as n
      from app.polygraph_location where lower(name) = lower(${name})`
  )[0]!.n;
const clearLimit = () => db.admin`delete from app.rate_limit_bucket`;

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createRouteDatabase();
  holder.db = drizzle(db.runtime, { schema });
}, 300_000);
afterAll(async () => {
  await db.drop();
});

describe('polygraph places permissions [POLY-02, D250, ADR-028 §6]', () => {
  it('lets only an Admin with the second factor manage places', async () => {
    holder.identity = null;
    expect((await list()).status).toBe(401);
    expect((await create(fields('Без сесії'))).status).toBe(401);

    await admin();
    const place = await made('Права доступу');
    expect((await list()).status).toBe(200);

    await signIn('admin@demo', 'aal1');
    for (const response of [
      await list(),
      await create(fields('Без другого фактора')),
      await patch(place.id, { expectedVersion: 1, isActive: false }),
    ]) {
      expect(response.status).toBe(401);
      expect(await codeOf(response)).toBe('MFA_REQUIRED');
    }

    for (const email of [
      'head.hr@demo',
      'hr@demo',
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'recruiter.crypto@demo',
      'vasyl.tl@demo',
      'tl.crypto@demo',
    ]) {
      await signIn(email);
      expect((await list()).status, email).toBe(403);
      expect((await create(fields(email))).status, email).toBe(403);
      expect((await create({})).status, email).toBe(403);
      expect(
        (await patch(place.id, { expectedVersion: 1, isActive: false })).status,
        email,
      ).toBe(403);
    }

    await signIn('finance@demo', 'aal2');
    expect((await list()).status).toBe(404);
    expect((await create(fields('Фінанси'))).status).toBe(404);
    expect(
      (await patch(place.id, { expectedVersion: 1, isActive: false })).status,
    ).toBe(404);
    expect(await auditRows(place.id)).toHaveLength(1);
  });

  it('serves the picker to Admin, Head HR and HR of any vertical, active places only', async () => {
    await admin();
    const kept = await made('Пікер активне');
    const off = await made('Пікер вимкнене');
    await patch(off.id, { expectedVersion: 1, isActive: false });
    const names = async () => {
      const response = await picker();
      expect(response.status).toBe(200);
      return polygraphLocationOptionsSchema
        .parse(await response.json())
        .items.map((item) => item.name);
    };
    for (const email of ['head.hr@demo', 'hr@demo']) {
      await signIn(email);
      expect(await names(), email).toContain(kept.name);
      expect(await names(), email).not.toContain(off.name);
    }
    await admin();
    expect(await names()).toContain(kept.name);

    await db.admin`insert into app.user_role (user_id, role, vertical_id)
      select ${demoId('user:recruiter.crypto@demo')}, 'HR', id
      from app.vertical where name = 'Крипто'`;
    await signIn('recruiter.crypto@demo');
    expect(await names()).toContain(kept.name);

    for (const email of [
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'vasyl.tl@demo',
    ]) {
      await signIn(email);
      expect((await picker()).status, email).toBe(403);
    }
    await signIn('finance@demo', 'aal2');
    expect((await picker()).status).toBe(404);
    await signIn('admin@demo', 'aal1');
    expect(await codeOf(await picker())).toBe('MFA_REQUIRED');
  });
});

describe('polygraph places writes [POLY-02, D250, D258]', () => {
  it('normalises, audits, replays and refuses a reused key', async () => {
    await admin();
    await clearLimit();
    const key = randomUUID();
    const body = {
      name: '  Офіс   на Подолі ',
      city: ' Київ ',
      address: 'вул. Верхній  Вал, 4',
      directions: '',
    };
    const first = await create(body, key);
    expect(first.status).toBe(201);
    const place = await stored(first);
    expect(place).toMatchObject({
      name: 'Офіс на Подолі',
      city: 'Київ',
      address: 'вул. Верхній Вал, 4',
      directions: null,
      isActive: true,
      version: 1,
    });
    expect(await stored(await create(body, key))).toEqual(place);
    const reused = await create({ ...body, city: 'Львів' }, key);
    expect(reused.status).toBe(409);
    expect(await codeOf(reused)).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await count(place.name)).toBe(1);
    expect(await auditRows(place.id)).toEqual([
      {
        action: 'polygraph_location.changed',
        before: null,
        after: {
          name: place.name,
          city: place.city,
          address: place.address,
          directions: null,
          enabled: true,
        },
      },
    ]);
  });

  it('refuses the same name in any letter case, on create and rename', async () => {
    await admin();
    await clearLimit();
    await made('Кабінет Один');
    const other = await made('Кабінет Два');
    for (const response of [
      await create(fields('кАБІНЕТ оДИН')),
      await patch(other.id, { expectedVersion: 1, name: 'КАБІНЕТ ОДИН' }),
    ]) {
      expect(response.status).toBe(409);
      expect(await codeOf(response)).toBe('LOCATION_NAME_TAKEN');
    }
    expect(await auditRows(other.id)).toHaveLength(1);
  });

  it('edits only the sent fields, refuses a stale version and writes nothing on a no-op', async () => {
    await admin();
    await clearLimit();
    const place = await made('Редагування');
    const key = randomUUID();
    const change = { expectedVersion: 1, directions: 'Вхід з двору\n2 поверх' };
    const edited = await stored(await patch(place.id, change, key));
    expect(edited).toMatchObject({
      version: 2,
      city: place.city,
      directions: change.directions,
    });
    expect(await stored(await patch(place.id, change, key))).toEqual(edited);

    const stale = await patch(place.id, { expectedVersion: 1, city: 'Львів' });
    expect(stale.status).toBe(409);
    expect(await codeOf(stale)).toBe('STALE_STATE');

    const same = await stored(
      await patch(place.id, {
        expectedVersion: 2,
        city: place.city,
        isActive: true,
      }),
    );
    expect(same.version).toBe(2);

    const cleared = await stored(
      await patch(place.id, { expectedVersion: 2, directions: '  ' }),
    );
    expect(cleared).toMatchObject({ version: 3, directions: null });
    const rows = await auditRows(place.id);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({
      before: { directions: null },
      after: { directions: change.directions },
    });
  });

  it('switches a place off and on and keeps it in the settings list', async () => {
    await admin();
    await clearLimit();
    const place = await made('Перемикач');
    const off = await stored(
      await patch(place.id, { expectedVersion: 1, isActive: false }),
    );
    expect(off).toMatchObject({ isActive: false, version: 2 });
    const all = polygraphLocationListSchema.parse(await (await list()).json());
    expect(all.items).toContainEqual(off);
    const on_ = await stored(
      await patch(place.id, { expectedVersion: 2, isActive: true }),
    );
    expect(on_).toMatchObject({ isActive: true, version: 3 });
    expect((await auditRows(place.id)).at(-1)).toMatchObject({
      before: { enabled: false },
      after: { enabled: true },
    });
  });

  it('answers 400 for bad input, 404 for an unknown place and names it in the audit view', async () => {
    await admin();
    await clearLimit();
    for (const body of [
      {},
      fields(''),
      fields('Н'.repeat(101)),
      { ...fields('Довге місто'), city: 'М'.repeat(101) },
      { ...fields('Довга адреса'), address: 'а'.repeat(201) },
      { ...fields('Довгий опис'), directions: 'д'.repeat(501) },
      { ...fields('Зайве поле'), isActive: false },
      fields('Приховані\u200bсимволи'),
    ])
      expect((await create(body)).status, JSON.stringify(body)).toBe(400);
    expect((await create(fields('Без ключа'), 'short')).status).toBe(400);
    const place = await made('Журнал місця');
    expect((await patch(place.id, { expectedVersion: 1 })).status).toBe(400);
    expect(
      (await patch(randomUUID(), { expectedVersion: 1, isActive: false }))
        .status,
    ).toBe(404);

    const audit = await AUDIT(
      request(
        'GET',
        `/audit?entityType=polygraph_location&entityId=${place.id}`,
      ),
      none,
    );
    expect(audit.status).toBe(200);
    expect(await audit.json()).toMatchObject({
      items: [
        {
          action: 'polygraph_location.changed',
          entity: { type: 'polygraph_location', label: place.name },
        },
      ],
    });
  });

  it('lets one of two parallel writers win', async () => {
    await admin();
    await clearLimit();
    const creates = await Promise.all([
      create(fields('Гонка назв')),
      create(fields('гонка назв')),
    ]);
    expect(creates.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await count('Гонка назв')).toBe(1);

    const key = randomUUID();
    const replays = await Promise.all([
      create(fields('Гонка повтору'), key),
      create(fields('Гонка повтору'), key),
    ]);
    const [a, b] = await Promise.all(replays.map(stored));
    expect(a).toEqual(b);
    expect(await count('Гонка повтору')).toBe(1);
    expect(await auditRows(a!.id)).toHaveLength(1);

    const edits = await Promise.all([
      patch(a!.id, { expectedVersion: 1, city: 'Львів' }),
      patch(a!.id, { expectedVersion: 1, city: 'Одеса' }),
    ]);
    expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await auditRows(a!.id)).toHaveLength(2);
  });

  it('limits the writes of one user per minute', async () => {
    await admin();
    await clearLimit();
    const place = await made('Ліміт');
    for (let i = 1; i < POLYGRAPH_PLACE_WRITE_RATE_LIMIT.perUser; i += 1)
      await patch(place.id, { expectedVersion: 1, city: place.city });
    const limited = await patch(place.id, {
      expectedVersion: 1,
      city: 'Львів',
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBeTruthy();
  });
});
