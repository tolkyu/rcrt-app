import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { jobContext } from '../../server/jobs/drain-due';
import { rejectApplication } from '../../server/services/application-close';
import { expireDueOffer } from '../../server/services/offer-expire';
import {
  acceptOfferVersion,
  declineOfferVersion,
} from '../../server/services/offer-outcome';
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

interface Options {
  at?: number;
  version?: number;
  key?: string;
}

const accept = (
  actor: Actor,
  offerId: string,
  options: Options & { date?: string } = {},
) =>
  acceptOfferVersion(
    w.as(actor, options.at),
    w.app.id,
    {
      expectedVersion: options.version ?? 1,
      offerId,
      confirmedStartDate: options.date ?? '2026-12-03',
    },
    options.key ?? randomUUID(),
  );

const decline = (
  actor: Actor,
  offerId: string,
  options: Options & { reason?: string; comment?: string } = {},
) =>
  declineOfferVersion(
    w.as(actor, options.at),
    w.app.id,
    {
      expectedVersion: options.version ?? 1,
      offerId,
      reasonCode: options.reason ?? 'OFFER_DECLINED_BY_CANDIDATE',
      ...(options.comment === undefined ? {} : { comment: options.comment }),
    },
    options.key ?? randomUUID(),
  );

const answers = [
  ['accept', accept, 'ACCEPTED', 'offer.accepted'],
  ['decline', decline, 'DECLINED', 'offer.declined'],
] as const;

describe.each(answers)('%s [OFFER-03, D272]', (_name, answer, status, type) => {
  it.each(['admin', 'headHr', 'hr'] as const)(
    'is allowed for %s',
    async (actor) => {
      const id = await w.seed('SENT');
      await expect(answer(actor, id)).resolves.toMatchObject({
        stage: 'OFFER',
        version: 2,
      });
      expect(await w.offers()).toMatchObject([
        { status, answeredOn: '2026-11-16' },
      ]);
      const [event] = await w.events();
      expect(event).toMatchObject({ type, actorKind: 'USER' });
      expect(w.recipients(event!.payload)).toEqual(
        actor === 'headHr' ? ['lead', 'owner'] : ['headHr', 'lead', 'owner'],
      );
    },
  );

  it.each(['head', 'owner', 'sourcer', 'lead'] as const)(
    'is forbidden for %s',
    async (actor) => {
      const id = await w.seed('SENT');
      await expect(answer(actor, id)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await w.offers()).toMatchObject([{ status: 'SENT' }]);
    },
  );

  it.each(['finance', 'foreignHeadHr', 'foreignHr'] as const)(
    'is not found for %s',
    async (actor) => {
      const id = await w.seed('SENT');
      await expect(answer(actor, id)).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it.each(['DRAFT', 'ACCEPTED', 'DECLINED'] as const)(
    'refuses a %s version',
    async (state) => {
      const id = await w.seed(state);
      await expect(answer('headHr', id)).rejects.toBeInstanceOf(
        InvalidTransitionError,
      );
      expect(await w.events()).toEqual([]);
    },
  );

  it.each(['EXPIRED', 'LAPSED'] as const)(
    'answers OFFER_EXPIRED for a %s version',
    async (state) => {
      const id = await w.seed(state);
      await expect(answer('headHr', id)).rejects.toEqual(
        new ConflictError('OFFER_EXPIRED'),
      );
    },
  );

  it('ends exactly at valid_until, before the job runs', async () => {
    const id = await w.seed('SENT');
    await expect(answer('headHr', id, { at: TERM_END })).rejects.toEqual(
      new ConflictError('OFFER_EXPIRED'),
    );
    expect(await w.offers()).toMatchObject([{ status: 'SENT' }]);
    await expect(
      answer('headHr', id, { at: TERM_END - 1 }),
    ).resolves.toBeDefined();
  });

  it('writes once on a replay', async () => {
    const id = await w.seed('SENT');
    const key = randomUUID();
    const first = await answer('hr', id, { key });
    expect(await answer('hr', id, { key })).toEqual(first);
    expect(await w.events()).toHaveLength(1);
    const text = await w.trail(first);
    expect(text).not.toContain(String(OFFER_SECRETS.amount));
    expect(text).not.toContain(OFFER_SECRETS.terms);
    expect(text).toContain('offer_changed');
  });

  it('is not found for a deleted candidate, also on a replay', async () => {
    const id = await w.seed('SENT');
    const key = randomUUID();
    await answer('hr', id, { key });
    await w.deleteCandidate();
    await expect(answer('hr', id, { key })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(answer('hr', id, { version: 2 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('refuses the offer of another application', async () => {
    await w.seed('SENT');
    const foreign = await w.foreignOffer();
    await expect(answer('headHr', foreign)).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
  });

  it('refuses another version id, a stale version and another stage', async () => {
    const id = await w.seed('SENT');
    await expect(answer('headHr', randomUUID())).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await expect(answer('headHr', id, { version: 9 })).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await w.db.admin`update app.application set stage = 'POLYGRAPH'
        where id = ${w.app.id}`;
    await expect(answer('headHr', id)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it('lets one of it and the expiry job win', async () => {
    for (let round = 0; round < 5; round++) {
      await w.reset();
      const id = await w.seed('SENT');
      const system = jobContext(w.pooled('admin').db, {
        now: () => new Date(TERM_END),
      });
      const [answered, expired] = await Promise.allSettled([
        answer('headHr', id, { at: TERM_END - 1 }),
        expireDueOffer(system, { id, applicationId: w.app.id }),
      ]);
      const jobWon = expired!.status === 'fulfilled' && expired!.value;
      expect(answered!.status === 'fulfilled').toBe(!jobWon);
      expect((await w.offers())[0]!.status).toBe(jobWon ? 'EXPIRED' : status);
      expect(await w.events()).toHaveLength(1);
    }
  });

  it('lets one of it and a rejection win', async () => {
    const id = await w.seed('SENT');
    await w.oneWinner([
      answer('headHr', id),
      rejectApplication(
        w.pooled('admin'),
        w.app.id,
        { expectedVersion: 1, reasonCode: 'OTHER', comment: 'Причина' },
        randomUUID(),
      ),
    ]);
  });
});

describe('accept [D182, D270]', () => {
  it('refuses the same key with another date', async () => {
    const id = await w.seed('SENT');
    const key = randomUUID();
    await accept('hr', id, { key, date: '2026-12-01' });
    await expect(accept('hr', id, { key, date: '2026-12-02' })).rejects.toEqual(
      new ConflictError('IDEMPOTENCY_KEY_REUSED'),
    );
    expect(await w.offers()).toMatchObject([
      { confirmedStartDate: '2026-12-01' },
    ]);
  });

  it('stores the confirmed date, takes a place and requests the first day', async () => {
    const id = await w.seed('SENT');
    const before = await w.committedCount();
    await accept('hr', id, { date: '2026-11-16' });
    expect(await w.offers()).toMatchObject([
      { confirmedStartDate: '2026-11-16' },
    ]);
    expect(await w.committedCount()).toBe(before + 1);
    expect(await w.tasksOf('headHr')).toEqual(['PROBATION_FIRST_DAY']);
    expect(await w.tasksOf('hr')).toEqual(['PROBATION_FIRST_DAY']);
  });

  it('refuses a date before the letter date', async () => {
    const id = await w.seed('SENT');
    await expect(accept('hr', id, { date: '2026-11-15' })).rejects.toEqual(
      new ValidationError([
        { path: 'body.confirmedStartDate', code: 'before_letter_date' },
      ]),
    );
  });

  it('refuses a date before the acceptance day', async () => {
    const id = await w.seed('SENT');
    const at = Date.parse('2026-11-18T09:00:00Z');
    await expect(accept('hr', id, { at, date: '2026-11-17' })).rejects.toEqual(
      new ValidationError([
        { path: 'body.confirmedStartDate', code: 'date_in_past' },
      ]),
    );
    expect(await w.offers()).toMatchObject([{ status: 'SENT' }]);
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)('refuses a %s vacancy', async (vacancyStatus, code) => {
    const id = await w.seed('SENT');
    await w.setVacancy(vacancyStatus);
    await expect(accept('headHr', id)).rejects.toEqual(new ConflictError(code));
    expect(await w.offers()).toMatchObject([{ status: 'SENT' }]);
  });

  it('lets one of accept and decline win', async () => {
    const id = await w.seed('SENT');
    const [accepted] = await w.oneWinner([
      acceptOfferVersion(
        w.pooled('headHr'),
        w.app.id,
        { expectedVersion: 1, offerId: id, confirmedStartDate: '2026-12-01' },
        randomUUID(),
      ),
      declineOfferVersion(
        w.pooled('hr'),
        w.app.id,
        { expectedVersion: 1, offerId: id, reasonCode: 'SALARY_MISMATCH' },
        randomUUID(),
      ),
    ]);
    expect((await w.offers())[0]!.status).toBe(
      accepted ? 'ACCEPTED' : 'DECLINED',
    );
  });
});

describe('decline [D272]', () => {
  it('refuses the same key with another comment', async () => {
    const id = await w.seed('SENT');
    const key = randomUUID();
    await decline('hr', id, { key, comment: 'Перший' });
    await expect(decline('hr', id, { key, comment: 'Другий' })).rejects.toEqual(
      new ConflictError('IDEMPOTENCY_KEY_REUSED'),
    );
    expect(await w.offers()).toMatchObject([{ declineComment: 'Перший' }]);
  });

  it.each(['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'])(
    'works on a %s vacancy, takes no place and asks for a new version',
    async (vacancyStatus) => {
      const id = await w.seed('SENT');
      await w.setVacancy(vacancyStatus);
      const before = await w.committedCount();
      await decline('hr', id);
      expect(await w.offers()).toMatchObject([{ status: 'DECLINED' }]);
      expect(await w.committedCount()).toBe(before);
      expect(await w.tasksOf('headHr')).toEqual(['OFFER_RENEW']);
      expect(await w.tasksOf('hr')).toEqual([]);
    },
  );

  it.each(['OFFER_DECLINED_BY_CANDIDATE', 'SALARY_MISMATCH', 'OTHER'])(
    'stores the reason %s and keeps the comment out of the trail',
    async (reason) => {
      const id = await w.seed('SENT');
      const comment = OFFER_SECRETS.declineComment;
      const result = await decline('hr', id, { reason, comment });
      expect(await w.offers()).toMatchObject([
        { reasonCode: reason, declineComment: comment },
      ]);
      expect(await w.trail(result)).not.toContain(comment);
    },
  );

  it.each([undefined, '   '])(
    'needs a comment for OTHER (%j)',
    async (text) => {
      const id = await w.seed('SENT');
      await expect(
        decline('hr', id, {
          reason: 'OTHER',
          ...(text === undefined ? {} : { comment: text }),
        }),
      ).rejects.toEqual(
        new ValidationError([{ path: 'body.comment', code: 'required' }]),
      );
    },
  );

  it('refuses a reason of the pipeline list', async () => {
    const id = await w.seed('SENT');
    await expect(decline('hr', id, { reason: 'NOT_A_FIT' })).rejects.toEqual(
      new ValidationError([
        { path: 'body.reasonCode', code: 'unknown_reason' },
      ]),
    );
    expect(await w.offers()).toMatchObject([{ status: 'SENT' }]);
  });
});
