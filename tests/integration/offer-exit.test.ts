import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import * as schema from '../../server/db/schema';
import * as offerRepository from '../../server/repositories/offer';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { addUser, type Args } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  closeRoutes,
  closeScenario,
  serialized,
  stored,
} from '../support/close-world';
import { decisionRoutes } from '../support/decision-world';
import {
  addOffer,
  OFFER_SECRETS,
  OFFER_STATES,
  offerAuditsOf,
  offerEventsOf,
  offersOf,
  type OfferState,
} from '../support/offer-exit-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

vi.mock('../../server/repositories/offer', async (importOriginal) => {
  const original = await importOriginal<typeof offerRepository>();
  return {
    ...original,
    lockOfferVersionsWithTerms: vi.fn(original.lockOfferVersionsWithTerms),
  };
});

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});
beforeEach(() => {
  vi.mocked(offerRepository.lockOfferVersionsWithTerms).mockClear();
});

type Exit = 'reject' | 'withdraw' | 'moveBack';
const EXITS: readonly Exit[] = ['reject', 'withdraw', 'moveBack'];

async function offerScenario(args: Args) {
  const s = await closeScenario(args);
  const headHr = await addUser(args, 'HEAD_HR', s.verticalId);
  const otherHeadHr = await addUser(args, 'HEAD_HR', s.verticalId);
  const id = s.application.id;
  await args.ctx.db
    .update(schema.application)
    .set({ stage: 'OFFER', maxStageReached: 6, teamLeadId: s.teamLead.id })
    .where(eq(schema.application.id, id));
  await recountStageCounts(args.ctx.db);
  const seed = {
    applicationId: id,
    verticalId: s.verticalId,
    userId: headHr.id,
    now: args.ctx.clock.now(),
  };
  return { ...s, id, headHr, otherHeadHr, seed };
}
type Scenario = Awaited<ReturnType<typeof offerScenario>>;

const actorOf = (s: Scenario, exit: Exit) =>
  exit === 'withdraw' ? s.head : s.headHr;

function leave(args: Args, s: Scenario, exit: Exit, expectedVersion = 1) {
  const routes = closeRoutes(args, actorOf(s, exit).identity);
  if (exit === 'reject')
    return routes.reject(s.id, {
      expectedVersion,
      reasonCode: 'SALARY_MISMATCH',
      comment: OFFER_SECRETS.closeComment,
    });
  if (exit === 'withdraw')
    return routes.withdraw(s.id, {
      expectedVersion,
      comment: OFFER_SECRETS.closeComment,
    });
  return routes.moveBack(s.id, {
    expectedVersion,
    comment: OFFER_SECRETS.closeComment,
  });
}

const isSent = (state: OfferState) => state !== 'DRAFT';

const recipientsOf = (event: { payload: unknown }) =>
  (event.payload as { recipientUserIds?: string[] }).recipientUserIds;

function expectNoSecrets(value: unknown) {
  const text = serialized(value);
  for (const secret of Object.values(OFFER_SECRETS))
    expect(text).not.toContain(String(secret));
}

describe('leaving «Офер» ends the offer versions [PIPE-06, OFFER-04, ADR-029 §6]', () => {
  it.each(
    EXITS.flatMap((exit) =>
      OFFER_STATES.map((state) => [exit, state] as const),
    ),
  )('%s with a %s version', async (exit, state) => {
    await fixture.run(async (args) => {
      const s = await offerScenario(args);
      const offerId = await addOffer(args.ctx.db, s.seed, state);
      const [before] = await offersOf(args.ctx.db, s.id);

      expect((await leave(args, s, exit)).status).toBe(200);

      const [after] = await offersOf(args.ctx.db, s.id);
      const events = await offerEventsOf(args.ctx.db, s.id);
      const audits = await offerAuditsOf(args.ctx.db, s.candidateId);
      if (state === 'ACCEPTED' && exit !== 'moveBack') {
        expect(after).toEqual(before);
        expect(events).toEqual([]);
        expect(audits).toEqual([]);
        return;
      }
      const lapsed = state === 'LAPSED';
      expect(after).toMatchObject({
        status: 'SUPERSEDED',
        supersededCause: exit === 'moveBack' ? 'MOVED_BACK' : 'CLOSED',
        supersededBy: actorOf(s, exit).id,
        supersededComment: null,
      });
      if (lapsed) expect(after!.expiredAt).toEqual(args.ctx.clock.now());

      const types = [...(lapsed ? ['offer.expired'] : []), 'offer.superseded'];
      expect(events.map((event) => event.type)).toEqual(types);
      expect(audits.map((audit) => audit.action)).toEqual(types);
      for (const event of events)
        expect(event).toMatchObject({
          subjectId: offerId,
          candidateId: s.candidateId,
          payload: { offerId, versionNo: 1 },
        });

      const superseded = events.at(-1)!;
      expect(superseded.actorId).toBe(actorOf(s, exit).id);
      expect(recipientsOf(superseded)).toEqual(
        isSent(state) ? [s.ownerId, s.teamLead.id].sort() : undefined,
      );
      if (lapsed) {
        expect(events[0]).toMatchObject({ actorId: null, actorKind: 'SYSTEM' });
        expect(audits[0]).toMatchObject({ actorId: null, actorKind: 'SYSTEM' });
        expect(recipientsOf(events[0]!)).toEqual(
          [s.ownerId, s.headHr.id, s.otherHeadHr.id]
            .filter((id) => id !== actorOf(s, exit).id)
            .sort(),
        );
      }
      for (const audit of audits)
        expect(audit).toMatchObject({ before: null, after: null });
      expectNoSecrets([events, audits]);
    });
  });

  it('ends every earlier version of the application in one close', async () => {
    await fixture.run(async (args) => {
      const s = await offerScenario(args);
      await addOffer(args.ctx.db, s.seed, 'DECLINED');
      await addOffer(args.ctx.db, s.seed, 'SENT');
      expect((await leave(args, s, 'reject')).status).toBe(200);
      const offers = await offersOf(args.ctx.db, s.id);
      expect(offers.map((offer) => offer.status)).toEqual([
        'SUPERSEDED',
        'SUPERSEDED',
      ]);
      const events = await offerEventsOf(args.ctx.db, s.id);
      expect(events.map((event) => event.type)).toEqual([
        'offer.superseded',
        'offer.superseded',
      ]);
    });
  });

  it.each(['SENT', 'ACCEPTED'] as const)(
    'undo of a rejection changes no offer (%s before the close)',
    async (state) => {
      await fixture.run(async (args) => {
        const s = await offerScenario(args);
        await addOffer(args.ctx.db, s.seed, state);
        expect((await leave(args, s, 'reject')).status).toBe(200);
        const closed = await offersOf(args.ctx.db, s.id);
        const events = await offerEventsOf(args.ctx.db, s.id);
        vi.mocked(offerRepository.lockOfferVersionsWithTerms).mockClear();

        const undone = await decisionRoutes(args, s.head.identity).undo(s.id, {
          expectedVersion: 2,
          comment: 'Помилка',
        });
        expect(undone.status).toBe(200);
        expect(await stored(args, s.id)).toMatchObject({ stage: 'OFFER' });
        expect(await offersOf(args.ctx.db, s.id)).toEqual(closed);
        expect(await offerEventsOf(args.ctx.db, s.id)).toEqual(events);
        expect(
          offerRepository.lockOfferVersionsWithTerms,
        ).not.toHaveBeenCalled();
      });
    },
  );

  it('leaves the offer alone when the close is refused as stale', async () => {
    await fixture.run(async (args) => {
      const s = await offerScenario(args);
      await addOffer(args.ctx.db, s.seed, 'SENT');
      const before = await offersOf(args.ctx.db, s.id);
      expect((await leave(args, s, 'reject', 7)).status).toBe(409);
      expect(await offersOf(args.ctx.db, s.id)).toEqual(before);
      expect(await offerEventsOf(args.ctx.db, s.id)).toEqual([]);
    });
  });

  it('reads no offer when the application is not at «Офер»', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      const response = await closeRoutes(args, s.head.identity).reject(
        s.application.id,
        { expectedVersion: 1, reasonCode: 'SALARY_MISMATCH' },
      );
      expect(response.status).toBe(200);
      expect(offerRepository.lockOfferVersionsWithTerms).not.toHaveBeenCalled();
    });
  });
});
