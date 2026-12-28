import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
} from '../../server/http/errors';
import { rejectApplication } from '../../server/services/application-close';
import { editOfferDraft } from '../../server/services/offer-draft';
import { markOfferVersionSent } from '../../server/services/offer-sent';
import { OFFER_SECRETS } from '../support/offer-exit-world';
import {
  offerWriteWorld,
  START,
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

  it.each([
    'head',
    'owner',
    'sourcer',
    'lead',
    'hr',
    'foreignHr',
    'mixed',
  ] as const)('is forbidden for %s', async (actor) => {
    const id = await w.seedFormed();
    await expect(send(actor, id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await w.offers()).toMatchObject([{ status: 'DRAFT' }]);
  });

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

  it('marks a formed letter after its template changed and its signer left [D263]', async () => {
    const id = await w.seedFormed();
    await w.db.admin`update app.offer_template set version = version + 1,
      company_name = 'Інша компанія'`;
    await w.db.admin`update app.app_user set is_active = false,
      deactivated_at = ${new Date(START)}
      where id = ${w.users.headHr.id}`;
    try {
      await expect(send('admin', id)).resolves.toMatchObject({
        stage: 'OFFER',
      });
      expect(
        await w.db.admin`select status, signer_name as "signerName",
          template_version as "templateVersion" from app.offer where id = ${id}`,
      ).toMatchObject([
        { status: 'SENT', signerName: 'Олена Тестова', templateVersion: 1 },
      ]);
    } finally {
      await w.db
        .admin`update app.app_user set is_active = true, deactivated_at = null
        where id = ${w.users.headHr.id}`;
    }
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

  it('refuses before the letter date and allows it from Kyiv midnight', async () => {
    const id = await w.seedFormed();
    const midnight = Date.parse('2026-11-15T22:00:00Z');
    await expect(send('headHr', id, { at: midnight - 1 })).rejects.toEqual(
      new ConflictError('OFFER_LETTER_NOT_DUE'),
    );
    expect(await w.offers()).toMatchObject([{ status: 'DRAFT' }]);
    await expect(send('headHr', id, { at: midnight })).resolves.toBeDefined();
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

  it('refuses the same key with another version id', async () => {
    const id = await w.seedFormed();
    const key = randomUUID();
    await send('headHr', id, { key });
    await expect(send('headHr', randomUUID(), { key })).rejects.toEqual(
      new ConflictError('IDEMPOTENCY_KEY_REUSED'),
    );
  });

  it('is not found for a deleted candidate, also on a replay', async () => {
    const id = await w.seedFormed();
    const key = randomUUID();
    await send('headHr', id, { key });
    await w.deleteCandidate();
    await expect(send('headHr', id, { key })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(send('headHr', id, { version: 2 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('refuses the offer of another application', async () => {
    await w.seedFormed();
    const foreign = await w.foreignOffer();
    await expect(send('headHr', foreign)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
  });

  it('lets one of marking and editing the draft win', async () => {
    for (let round = 0; round < 5; round++) {
      await w.reset();
      const id = await w.seedFormed();
      const [marked] = await w.oneWinner([
        markOfferVersionSent(
          w.pooled('headHr'),
          w.app.id,
          { expectedVersion: 1, offerId: id },
          randomUUID(),
        ),
        editOfferDraft(
          w.pooled('admin'),
          w.app.id,
          {
            expectedVersion: 1,
            offerId: id,
            terms: {
              amountMinor: '111000',
              currency: 'USD',
              grossNet: 'NET',
              period: 'MONTH',
              startDate: '2026-12-01',
              probationDays: 90,
            },
          },
          randomUUID(),
        ),
      ]);
      expect((await w.offers())[0]!.status).toBe(marked ? 'SENT' : 'DRAFT');
      expect(await w.events()).toHaveLength(1);
    }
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
