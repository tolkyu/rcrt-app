import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { GET as PREVIEW } from '../../app/api/v1/settings/offer-template/preview/route';
import { GET, PUT } from '../../app/api/v1/settings/offer-template/route';
import {
  OFFER_PREVIEW_RATE_LIMIT,
  OFFER_TEMPLATE_WRITE_RATE_LIMIT,
} from '../../lib/offer-options';
import {
  OFFER_TEMPLATE_MAX_FIELDS,
  offerTemplateToken,
} from '../../lib/offer-template';
import { offerTemplateSchema } from '../../lib/schemas/offer-template';
import * as schema from '../../server/db/schema';
import { TEST_APP_URL } from '../support/auth-fakes';
import { readPdf } from '../support/pdf-text';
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
let pool: ReturnType<typeof postgres>;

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

const BASE = '/settings/offer-template';
const none = { params: Promise.resolve({}) };
const read = () => GET(request('GET', BASE), none);
const preview = () => PREVIEW(request('GET', `${BASE}/preview`), none);
const save = (body: unknown, key: string = randomUUID()) =>
  PUT(request('PUT', BASE, body, key), none);

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const input = (expectedVersion: number, over: object = {}) => ({
  expectedVersion,
  body: doc(`Вітаємо, ${offerTemplateToken('candidateName')}!`),
  companyName: 'Перевірочна компанія',
  signerTitle: 'Перевірочна посада',
  ...over,
});
const stored = async (response: Response) =>
  offerTemplateSchema.parse(await response.json());
const problem = async (response: Response) =>
  (await response.json()) as {
    code: string;
    errors?: { path: string; code: string }[];
  };
const count = async (table: 'offer_template' | 'audit') =>
  (
    await (table === 'audit'
      ? db.admin<{ n: number }[]>`select count(*)::int as n from app.audit_log
          where action = 'offer_template.changed'`
      : db.admin<
          { n: number }[]
        >`select count(*)::int as n from app.offer_template`)
  )[0]!.n;
const version = async () => {
  await admin();
  return (await stored(await read())).version;
};

beforeAll(async () => {
  process.env.APP_URL = TEST_APP_URL;
  db = await createRouteDatabase();
  pool = postgres(db.source.DATABASE_URL, { max: 4, prepare: false });
  holder.db = drizzle(pool, { schema });
}, 300_000);
afterAll(async () => {
  await pool.end();
  await db.drop();
});
beforeEach(async () => {
  await db.admin`delete from app.rate_limit_bucket`;
});

describe('offer letter template API [OFFER-02, ADR-029 §8, §10]', () => {
  it('has no template at first and refuses the preview', async () => {
    await admin();
    const empty = await read();
    expect(empty.status).toBe(200);
    expect(await empty.json()).toBeNull();
    const missing = await preview();
    expect(missing.status).toBe(409);
    expect((await problem(missing)).code).toBe('OFFER_TEMPLATE_MISSING');
    expect((await save(input(1))).status).toBe(409);
    expect(await count('offer_template')).toBe(0);
  });

  it('gives one row and one conflict for two concurrent first saves', async () => {
    await admin();
    const responses = await Promise.all([save(input(0)), save(input(0))]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const lost = responses.find(({ status }) => status === 409)!;
    expect((await problem(lost)).code).toBe('OFFER_TEMPLATE_CHANGED');
    expect(await count('offer_template')).toBe(1);
    expect(await count('audit')).toBe(1);
  });

  it('answers two concurrent sends of one key with the same saved template', async () => {
    const before = await version();
    const audited = await count('audit');
    const key = randomUUID();
    const change = input(before, { signerTitle: 'Посада після повтору' });
    const [first, second] = await Promise.all([
      save(change, key).then(stored),
      save(change, key).then(stored),
    ]);
    expect(first).toMatchObject({
      version: before + 1,
      signerTitle: 'Посада після повтору',
    });
    expect(second).toEqual(first);
    expect(await count('audit')).toBe(audited + 1);
  });

  it('saves by version, replays a key and audits field names only', async () => {
    const before = await version();
    const audited = await count('audit');
    const key = randomUUID();
    const change = input(before, {
      companyName: '  Інша   компанія ',
      signerTitle: 'Посада після повтору',
    });
    const first = await stored(await save(change, key));
    expect(first).toMatchObject({
      version: before + 1,
      companyName: 'Інша компанія',
    });
    expect(await stored(await save(change, key))).toEqual(first);
    const reused = await save(input(before + 1), key);
    expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
    const stale = await save(change);
    expect(stale.status).toBe(409);
    expect((await problem(stale)).code).toBe('OFFER_TEMPLATE_CHANGED');
    const same = await stored(
      await save(
        input(first.version, {
          companyName: 'Інша компанія',
          signerTitle: 'Посада після повтору',
        }),
      ),
    );
    expect(same).toEqual(first);
    expect(await count('audit')).toBe(audited + 1);
    const [row] = await db.admin<
      { before: unknown; after: unknown; details: unknown }[]
    >`select before, after, details from app.audit_log
      where action = 'offer_template.changed' order by id desc limit 1`;
    expect(row).toEqual({
      before: null,
      after: null,
      details: { changedFields: ['company_name'] },
    });
  });

  it.each([
    ['an empty text', { body: doc('   ') }, 'body.body', 'required'],
    [
      'an unknown field',
      { body: doc('{{бонус}}') },
      'body.body',
      'unknown_field',
    ],
    [
      'one field over the limit',
      {
        body: doc(
          offerTemplateToken('additionalTerms').repeat(
            OFFER_TEMPLATE_MAX_FIELDS + 1,
          ),
        ),
      },
      'body.body',
      'too_many_fields',
    ],
    [
      'an unprintable text',
      { body: doc('Вітаємо 中') },
      'body.body',
      'unsupported_char',
    ],
    [
      'an unprintable company',
      { companyName: 'Компанія 中' },
      'body.companyName',
      'unsupported_char',
    ],
    [
      'an unprintable title',
      { signerTitle: 'Посада 😀' },
      'body.signerTitle',
      'unsupported_char',
    ],
  ])('refuses %s with a field code', async (_, over, path, code) => {
    const current = await version();
    const response = await save(input(current, over));
    expect(response.status).toBe(400);
    expect((await problem(response)).errors).toEqual([{ path, code }]);
    expect(await version()).toBe(current);
  });

  it('stores an empty company name unless the text uses it', async () => {
    const current = await version();
    const saved = await stored(
      await save(input(current, { companyName: '  ' })),
    );
    expect(saved.companyName).toBe('');
    const response = await save(
      input(saved.version, {
        companyName: '',
        body: doc(offerTemplateToken('companyName')),
      }),
    );
    expect(response.status).toBe(400);
    expect((await problem(response)).errors).toEqual([
      { path: 'body.companyName', code: 'required' },
    ]);
    expect(await version()).toBe(saved.version);
  });

  it('accepts exactly the field limit', async () => {
    const current = await version();
    const body = doc(
      offerTemplateToken('position').repeat(OFFER_TEMPLATE_MAX_FIELDS),
    );
    expect((await save(input(current, { body }))).status).toBe(200);
  });

  it('refuses extra keys, empty names and oversized input', async () => {
    const current = await version();
    for (const over of [
      { name: 'x' },
      { signerTitle: ' ' },
      { signerTitle: 'а'.repeat(201) },
      { body: doc('а'.repeat(5001)) },
      { expectedVersion: -1 },
    ])
      expect((await save(input(current, over))).status).toBe(400);
    expect(await version()).toBe(current);
  });

  it('previews the saved template with field names and no store', async () => {
    const current = await version();
    await save(input(current));
    const response = await preview();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Content-Disposition')).toBe(
      'inline; filename="offer-template-preview.pdf"',
    );
    const pdf = readPdf(Buffer.from(await response.arrayBuffer()));
    const text = pdf.text.replace(/\s/g, '');
    for (const part of [
      'Вітаємо,«ПІБкандидата»!',
      'Перевірочнапосада',
      '«ПІБкерівникаHR»',
    ])
      expect(text).toContain(part);
    expect(pdf.missingGlyphs).toBe(0);
  });

  it('limits previews and writes per user', async () => {
    const current = await version();
    for (let i = 0; i < OFFER_PREVIEW_RATE_LIMIT.perUser; i++)
      expect((await preview()).status).toBe(200);
    expect((await preview()).status).toBe(429);
    for (let i = 0; i < OFFER_TEMPLATE_WRITE_RATE_LIMIT.perUser; i++)
      expect((await save(input(current + 100))).status).toBe(409);
    expect((await save(input(current + 100))).status).toBe(429);
  });

  it('lets only an Admin with the second factor in', async () => {
    const current = await version();
    holder.identity = null;
    for (const response of [
      await read(),
      await save(input(current)),
      await preview(),
    ])
      expect(response.status).toBe(401);

    await signIn('admin@demo', 'aal1');
    for (const response of [
      await read(),
      await save(input(current)),
      await preview(),
    ]) {
      expect(response.status).toBe(401);
      expect((await problem(response)).code).toBe('MFA_REQUIRED');
    }

    for (const email of [
      'head.hr@demo',
      'hr@demo',
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'recruiter2.gambling@demo',
      'recruiter.crypto@demo',
      'vasyl.tl@demo',
      'taras.tl@demo',
      'tl.crypto@demo',
    ]) {
      await signIn(email);
      expect((await read()).status, email).toBe(403);
      expect((await save(input(current))).status, email).toBe(403);
      expect((await save({})).status, email).toBe(403);
      expect((await preview()).status, email).toBe(403);
    }

    await signIn('finance@demo', 'aal2');
    for (const response of [
      await read(),
      await save(input(current)),
      await preview(),
    ])
      expect(response.status).toBe(404);
    expect(await version()).toBe(current);
  });
});
