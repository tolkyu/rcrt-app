import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '../../server/http/errors';
import { rejectApplication } from '../../server/services/application-close';
import { markOfferVersionSent } from '../../server/services/offer-sent';
import { OFFER_SECRETS } from '../support/offer-exit-world';
import {
  offerWriteWorld,
  TERM_END,
  type Actor,
  type OfferWriteWorld,
} from './offer-write-world';

let w: OfferWriteWorld;

beforeAll(async () => {
  w = await offerWriteWorld();
}, 300_000);
afterAll(() => w.close());
beforeEach(() => w.reset());

const send = (
  actor: Actor,
  offerId: string,
  options: { at?: number; version?: number; key?: string } = {},
) =>
  markOfferVersionSent(
    w.as(actor, options.at),
    w.app.id,
    { expectedVersion: options.version ?? 1, offerId },
    options.key ?? randomUUID(),
  );

describe('mark sent [OFFER-02, D263, D209]', () => {
  it.each(['admin', 'headHr'] as const)('is allowed for %s', async (actor) => {
    const id = await w.seedFormed();
    await expect(send(actor, id)).resolves.toMatchObject({
      stage: 'OFFER',
      version: 2,
    });
    expect(await w.offers()).toMatchObject([
      { status: 'SENT', sentBy: w.users[actor].id },
    ]);
    const [event] = await w.events();
    expect(event).toMatchObject({ type: 'offer.sent', actorKind: 'USER' });
    expect(w.recipients(event!.payload)).toEqual(['lead', 'owner']);
  });

  it.each(['head', 'owner', 'sourcer', 'lead', 'hr', 'foreignHr'] as const)(
    'is forbidden for %s',
    async (actor) => {
      const id = await w.seedFormed();
      await expect(send(actor, id)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await w.offers()).toMatchObject([{ status: 'DRAFT' }]);
    },
  );

  it.each(['finance', 'foreignHeadHr'] as const)(
    'is not found for %s',
    async (actor) => {
      const id = await w.seedFormed();
      await expect(send(actor, id)).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it('keeps salary and terms out of the response and trail and replays once', async () => {
    const id = await w.seedFormed();
    const key = randomUUID();
    const first = await send('headHr', id, { key });
    expect(await send('headHr', id, { key })).toEqual(first);
    expect(await w.events()).toHaveLength(1);
    const text = await w.trail(first);
    expect(text).not.toContain(String(OFFER_SECRETS.amount));
    expect(text).not.toContain(OFFER_SECRETS.terms);
    expect(text).toContain('offer_changed');
    expect(text).toContain('sent_at');
  });

  it('turns the send task into the answer task', async () => {
    const id = await w.seedFormed();
    expect(await w.tasksOf('headHr')).toEqual(['OFFER_SEND']);
    await send('headHr', id);
    expect(await w.tasksOf('headHr')).toEqual(['OFFER_ANSWER']);
    expect(await w.tasksOf('hr')).toEqual(['OFFER_ANSWER']);
  });

  it('refuses a draft without a letter', async () => {
    const id = await w.seed('DRAFT');
    await expect(send('headHr', id)).rejects.toEqual(
      new ConflictError('OFFER_LETTER_MISSING'),
    );
  });

  it.each(['SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'LAPSED'] as const)(
    'refuses a %s version',
    async (state) => {
      const id = await w.seed(state);
      await expect(send('headHr', id)).rejects.toBeInstanceOf(
        InvalidTransitionError,
      );
      expect(await w.events()).toEqual([]);
    },
  );

  it('accepts the last instant of the last day and refuses the next', async () => {
    const id = await w.seedFormed();
    await expect(send('headHr', id, { at: TERM_END })).rejects.toEqual(
      new ConflictError('OFFER_LETTER_OUTDATED'),
    );
    await expect(
      send('headHr', id, { at: TERM_END - 1 }),
    ).resolves.toBeDefined();
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)('refuses a %s vacancy', async (status, code) => {
    const id = await w.seedFormed();
    await w.setVacancy(status);
    await expect(send('headHr', id)).rejects.toEqual(new ConflictError(code));
    expect(await w.offers()).toMatchObject([{ status: 'DRAFT' }]);
  });

  it('refuses another stage, another version id and a stale version', async () => {
    const id = await w.seedFormed();
    await expect(send('headHr', randomUUID())).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await expect(send('headHr', id, { version: 9 })).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await w.db.admin`update app.application set stage = 'POLYGRAPH'
      where id = ${w.app.id}`;
    await expect(send('headHr', id)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it('lets one of marking and rejecting win', async () => {
    const id = await w.seedFormed();
    const [marked] = await w.oneWinner([
      markOfferVersionSent(
        w.pooled('headHr'),
        w.app.id,
        { expectedVersion: 1, offerId: id },
        randomUUID(),
      ),
      rejectApplication(
        w.pooled('admin'),
        w.app.id,
        { expectedVersion: 1, reasonCode: 'OTHER', comment: 'Причина' },
        randomUUID(),
      ),
    ]);
    expect((await w.offers())[0]!.status).toBe(marked ? 'SENT' : 'SUPERSEDED');
  });
});
