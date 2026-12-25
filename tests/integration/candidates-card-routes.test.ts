import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rateLimitSecret } from '../../server/config/runtime';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { describeError } from '../../server/observability/logger';
import { sealCandidateCursor } from '../../server/security/candidate-cursor';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
  candidateHistoryQuerySchema,
  candidateIdParamsSchema,
  type CandidateCard,
  type CandidateHistoryPage,
} from '../../lib/schemas/candidate-card';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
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

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Identity = Args['identity'] | null;

const AT = new Date('2026-11-14T09:00:00.000Z');
const SECRET_NAME = 'Незвичайнийпошукрядок';
const PHONE = '+380991112233';

function routes(args: Args, identity: Identity) {
  const logs: string[] = [];
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: ({ error, ...entry }) =>
      logs.push(
        JSON.stringify({
          ...entry,
          ...(error === undefined ? {} : { err: describeError(error) }),
        }),
      ),
  });
  const getCard = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}',
      operationId: 'getCandidate',
      permission: 'candidate.read',
      summary: 'Card',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      response: candidateCardSchema,
      errors: [404],
    },
    (ctx, { params }) => getCandidateCard(ctx, params.candidateId),
  );
  const getHistory = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}/history',
      operationId: 'getCandidateHistory',
      permission: 'candidate.read',
      summary: 'History',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      query: candidateHistoryQuerySchema,
      response: candidateHistoryPageSchema,
      errors: [404],
    },
    (ctx, { params, query }) =>
      getCandidateHistory(ctx, params.candidateId, query),
  );
  const request = (path: string) =>
    new Request(`${TEST_APP_URL}/api/v1${path}`, { method: 'GET' });
  return {
    logs,
    card: (id: string, query = '') =>
      getCard(request(`/candidates/${id}${query}`), {
        params: Promise.resolve({ candidateId: id }),
      }),
    history: (id: string, query = '') =>
      getHistory(request(`/candidates/${id}/history${query}`), {
        params: Promise.resolve({ candidateId: id }),
      }),
  };
}

async function candidate(
  args: Args,
  over: Partial<typeof schema.candidate.$inferInsert> = {},
) {
  const [row] = await args.ctx.db
    .insert(schema.candidate)
    .values({
      verticalId: args.user.verticalId,
      fullName: 'Алла Тестова',
      searchName: 'алла тестова',
      sourcerId: args.user.id,
      ownerId: args.user.id,
      sourcerSince: AT,
      lastActivityAt: AT,
      sourceChannel: 'OTHER',
      ...over,
    })
    .returning({ id: schema.candidate.id });
  return row!.id;
}

async function event(args: Args, candidateId: string, at: Date, n = 0) {
  await args.ctx.db.insert(schema.entityEvent).values({
    occurredAt: new Date(at.getTime() - n),
    actorKind: 'USER',
    actorId: args.user.id,
    type: 'candidate.updated',
    verticalId: args.user.verticalId,
    candidateId,
    subjectType: 'candidate',
    subjectId: candidateId,
    payload: { v: 1, fields: ['location'] },
  });
}

async function asFinance(args: Args) {
  await args.ctx.db
    .delete(schema.userRole)
    .where(eq(schema.userRole.userId, args.user.id));
  await args.ctx.db
    .insert(schema.userRole)
    .values({ userId: args.user.id, role: 'FINANCE' });
}

const stripId = async (response: Response) => {
  const body = (await response.json()) as Record<string, unknown>;
  delete body.requestId;
  return body;
};

describe('candidate card routes over HTTP: transport and 404 equality [SEC-ADR-021 B-1, F]', () => {
  it('answers 401 without a session on both routes', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args);
      const api = routes(args, null);
      for (const response of [await api.card(id), await api.history(id)]) {
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({
          code: 'UNAUTHENTICATED',
        });
      }
    });
  });

  it('gives an unknown id, a malformed id, another vertical, a deleted candidate and Finance one 404 body, with private no-store on 200 and 404', async () => {
    await fixture.run(async (args) => {
      const own = await candidate(args);
      await event(args, own, AT);
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Вертикаль ${otherVertical}` });
      const foreign = await candidate(args, { verticalId: otherVertical });
      await event(args, foreign, AT);
      const deleted = await candidate(args, {
        deletedAt: AT,
        deletedBy: args.user.id,
        deleteReason: 'Запит на видалення',
      });
      const api = routes(args, args.identity);

      const ok = [await api.card(own), await api.history(own)];
      for (const response of ok) {
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
      }
      const unknown = await api.card(randomUUID());
      expect(unknown.status).toBe(404);
      const expected = await stripId(unknown);
      expect(expected).toMatchObject({ code: 'NOT_FOUND' });
      const refused = [
        await api.card('not-a-uuid'),
        await api.history('not-a-uuid'),
        await api.history(randomUUID()),
        await api.card(foreign),
        await api.history(foreign),
        await api.history(foreign, '?filter=stages'),
        await api.history(foreign, '?cursor=garbage'),
        await api.card(deleted),
        await api.history(deleted),
      ];
      await asFinance(args);
      const finance = routes(args, args.identity);
      refused.push(
        await finance.card(own),
        await finance.history(own),
        await finance.history(own, '?cursor=garbage'),
      );
      for (const response of refused) {
        expect(response.status).toBe(404);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await stripId(response)).toEqual(expected);
      }
    });
  });

  it('ignores `?app=` and any other query on the card: a hidden application id is not acknowledged', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args);
      const api = routes(args, args.identity);
      const hidden = randomUUID();
      const plain = await stripId(await api.card(id));
      const withHidden = await stripId(await api.card(id, `?app=${hidden}`));
      expect(withHidden).toEqual(plain);
      expect(JSON.stringify(withHidden)).not.toContain(hidden);
    });
  });

  it('ignores `?app=` carrying the id of a real application the Team Lead may not open [pre-review 21]', async () => {
    await fixture.run(async (args) => {
      const db = args.ctx.db;
      await db
        .delete(schema.userRole)
        .where(eq(schema.userRole.userId, args.user.id));
      await db.insert(schema.userRole).values({
        userId: args.user.id,
        role: 'TEAM_LEAD',
        verticalId: args.user.verticalId,
      });
      const otherLead = randomUUID();
      await db.insert(schema.appUser).values({
        id: otherLead,
        email: `${otherLead}@fixture.test`,
        fullName: 'Інший тімлід',
      });
      const addApplication = async (leadId: string, candidateId: string) => {
        const [position] = await db
          .insert(schema.position)
          .values({
            verticalId: args.user.verticalId,
            name: `Позиція ${randomUUID()}`,
            nameKey: randomUUID(),
            createdBy: args.user.id,
          })
          .returning({ id: schema.position.id });
        const [vacancy] = await db
          .insert(schema.vacancy)
          .values({
            verticalId: args.user.verticalId,
            positionId: position!.id,
            title: `Вакансія ${randomUUID()}`,
            status: 'OPEN',
            openedAt: AT,
            createdBy: args.user.id,
            teamLeadId: leadId,
          })
          .returning({ id: schema.vacancy.id });
        const [row] = await db
          .insert(schema.application)
          .values({
            candidateId,
            vacancyId: vacancy!.id,
            verticalId: args.user.verticalId,
            positionId: position!.id,
            teamLeadId: leadId,
            stage: 'SUBMITTED_TO_TL',
            maxStageReached: 3,
            ownerId: args.user.id,
            sourcerId: args.user.id,
            sourceType: 'DIRECT',
            stageEnteredAt: AT,
            lastActivityAt: AT,
          })
          .returning({ id: schema.application.id });
        return row!.id;
      };
      const id = await candidate(args, { sourcerId: otherLead });
      const mine = await addApplication(args.user.id, id);
      const hidden = await addApplication(otherLead, id);
      const api = routes(args, args.identity);
      const plain = await stripId(await api.card(id));
      const withHidden = await stripId(await api.card(id, `?app=${hidden}`));
      expect(withHidden).toEqual(plain);
      expect(
        (plain as unknown as CandidateCard).applications.map((a) => a.id),
      ).toEqual([mine]);
      expect(JSON.stringify(withHidden)).not.toContain(hidden);
    });
  });
});

describe('candidate card routes over HTTP: output rules [SEC-ADR-021 F]', () => {
  it('returns the raw key set of the own Recruiter, with contacts and status and no history values', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args, { phone: PHONE, phoneE164: PHONE });
      const response = await routes(args, args.identity).card(id);
      const body = (await response.json()) as CandidateCard;
      expect(Object.keys(body).sort()).toEqual(
        [
          'applications',
          'canEdit',
          'canTransfer',
          'photoFileId',
          'canDelete',
          'canAddToVacancy',
          'canSubmitToPosition',
          'verticalId',
          'contacts',
          'currentCompany',
          'currentTitle',
          'expectedSalary',
          'formerEmployee',
          'formerEmployeeLeftOn',
          'canSetFormerEmployee',
          'canClearFormerEmployee',
          'canMerge',
          'fullName',
          'id',
          'lastActivityAt',
          'linkedinUrl',
          'location',
          'owner',
          'portfolioUrls',
          'publicNo',
          'sourceChannel',
          'status',
          'tags',
          'version',
        ].sort(),
      );
      expect(body.contacts?.phone).toBe(PHONE);
      expect(body.status).toBe('POOL');
    });
  });

  it('refuses a bad filter and a cursor it did not issue with 400, without echoing the input or logging it', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args);
      const api = routes(args, args.identity);
      const forged = 'ZGVmaW5pdGVseS1ub3QtYS1jdXJzb3ItdG9rZW4';
      const foreign = sealCandidateCursor(
        { lastActivityAt: AT, id: randomUUID() },
        rateLimitSecret(),
      );
      for (const [query, echo] of [
        [`?filter=${SECRET_NAME}`, SECRET_NAME],
        ['?filter=fields&filter=files', 'files'],
        [`?cursor=${forged}`, forged],
        [`?cursor=${foreign}`, foreign],
        [`?cursor=${encodeURIComponent(`${SECRET_NAME} x`)}`, SECRET_NAME],
        [`?cursor=${'a'.repeat(161)}`, 'a'.repeat(161)],
      ] as const) {
        const response = await api.history(id, query);
        const text = await response.text();
        expect(response.status, query).toBe(400);
        expect(text, query).not.toContain(echo);
        expect(JSON.parse(text), query).toMatchObject({
          code: 'VALIDATION_FAILED',
        });
      }
      expect(api.logs.join('\n')).not.toContain(SECRET_NAME);
    });
  });

  it('pages 30 events and no page, error or log names a value of the profile', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args, {
        fullName: SECRET_NAME,
        phone: PHONE,
        phoneE164: PHONE,
      });
      for (let n = 0; n < 31; n += 1) await event(args, id, AT, n);
      const api = routes(args, args.identity);
      const first = (await (
        await api.history(id)
      ).json()) as CandidateHistoryPage;
      expect(first.items).toHaveLength(30);
      expect(first.nextCursor).not.toBeNull();
      const second = (await (
        await api.history(id, `?cursor=${first.nextCursor}`)
      ).json()) as CandidateHistoryPage;
      expect(second.items).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      expect(JSON.stringify([first, second])).not.toContain(SECRET_NAME);
      expect(JSON.stringify([first, second])).not.toContain(PHONE);
      expect(api.logs.join('\n')).not.toContain(SECRET_NAME);
      expect(api.logs.join('\n')).not.toContain(PHONE);
      expect(api.logs.join('\n')).not.toContain(id);
    });
  });

  it('keeps the schema honest: the response parses against the published schemas', async () => {
    await fixture.run(async (args) => {
      const id = await candidate(args);
      await event(args, id, AT);
      const api = routes(args, args.identity);
      expect(
        candidateCardSchema.safeParse(await (await api.card(id)).json())
          .success,
      ).toBe(true);
      expect(
        candidateHistoryPageSchema.safeParse(
          await (await api.history(id)).json(),
        ).success,
      ).toBe(true);
      expect(z.uuid().safeParse(id).success).toBe(true);
    });
  });
});
