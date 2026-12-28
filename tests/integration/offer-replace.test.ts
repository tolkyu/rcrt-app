import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { createOfferVersion } from '../../server/services/offer-draft';
import { acceptOfferVersion } from '../../server/services/offer-outcome';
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

const COMMENT = 'СекретнаЗаміна';

const replace = (
  actor: Actor,
  options: { comment?: string; key?: string; at?: number } = {},
) =>
  createOfferVersion(
    w.as(actor, options.at),
    w.app.id,
    {
      expectedVersion: 1,
      ...(options.comment === undefined ? {} : { comment: options.comment }),
    },
    options.key ?? randomUUID(),
  );

describe.each(['SENT', 'ACCEPTED'] as const)(
  'new version over a %s offer [OFFER-04, D267, D268]',
  (state) => {
    it.each(['admin', 'headHr'] as const)(
      'is allowed for %s',
      async (actor) => {
        await w.seed(state);
        await expect(
          replace(actor, { comment: COMMENT }),
        ).resolves.toMatchObject({ stage: 'OFFER', version: 2 });
        expect(await w.offers()).toMatchObject([
          {
            versionNo: 1,
            status: 'SUPERSEDED',
            supersededCause: 'NEW_VERSION',
            supersededComment: state === 'ACCEPTED' ? COMMENT : null,
          },
          { versionNo: 2, status: 'DRAFT' },
        ]);
        const [superseded, drafted] = await w.events();
        expect(superseded!.type).toBe('offer.superseded');
        expect(drafted!.type).toBe('offer.drafted');
        expect(w.recipients(superseded!.payload)).toEqual(['lead', 'owner']);
      },
    );

    it.each(['head', 'owner', 'sourcer', 'lead', 'hr', 'mixed'] as const)(
      'is forbidden for %s',
      async (actor) => {
        await w.seed(state);
        await expect(
          replace(actor, { comment: COMMENT }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(await w.offers()).toMatchObject([{ status: state }]);
      },
    );

    it.each(['finance', 'foreignHeadHr', 'foreignHr'] as const)(
      'is not found for %s',
      async (actor) => {
        await w.seed(state);
        await expect(
          replace(actor, { comment: COMMENT }),
        ).rejects.toBeInstanceOf(NotFoundError);
      },
    );

    it('names the comment in the audit only when it is stored', async () => {
      await w.seed(state);
      await replace('headHr', { comment: COMMENT });
      const [audit] = await w.db.admin<{ details: { fields: string[] } }[]>`
        select details from app.audit_log
        where action = 'offer.superseded' order by id desc limit 1`;
      expect(audit!.details.fields.includes('superseded_comment')).toBe(
        state === 'ACCEPTED',
      );
      expect(JSON.stringify(audit)).not.toContain(COMMENT);
    });

    it('writes once on a replay and keeps comment and salary out of the trail', async () => {
      await w.seed(state);
      const key = randomUUID();
      const first = await replace('headHr', { comment: COMMENT, key });
      expect(await replace('headHr', { comment: COMMENT, key })).toEqual(first);
      expect(await w.offers()).toHaveLength(2);
      const text = await w.trail(first);
      expect(text).not.toContain(COMMENT);
      expect(text).not.toContain(String(OFFER_SECRETS.amount));
      expect(text).not.toContain(OFFER_SECRETS.terms);
    });
  },
);

describe('replacement guards [D268]', () => {
  it.each([undefined, '  '])(
    'needs a comment over an accepted offer (%j)',
    async (comment) => {
      await w.seed('ACCEPTED');
      await expect(
        replace('headHr', comment === undefined ? {} : { comment }),
      ).rejects.toEqual(
        new ValidationError([{ path: 'body.comment', code: 'required' }]),
      );
      expect(await w.offers()).toMatchObject([{ status: 'ACCEPTED' }]);
    },
  );

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', 'VACANCY_NOT_OPEN'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const)(
    'refuses an accepted offer on a %s vacancy',
    async (status, code) => {
      await w.seed('ACCEPTED');
      await w.setVacancy(status);
      await expect(replace('headHr', { comment: COMMENT })).rejects.toEqual(
        new ConflictError(code),
      );
    },
  );

  it.each(['ON_HOLD', 'FILLED'])(
    'replaces a sent offer on a %s vacancy',
    async (status) => {
      await w.seed('SENT');
      await w.setVacancy(status);
      await expect(replace('headHr')).resolves.toBeDefined();
    },
  );

  it('refuses a sent offer on a cancelled vacancy', async () => {
    await w.seed('SENT');
    await w.setVacancy('CANCELLED');
    await expect(replace('headHr')).rejects.toEqual(
      new ConflictError('VACANCY_NOT_OPEN'),
    );
  });

  it('treats a sent offer at valid_until as expired, so HR may renew it', async () => {
    await w.seed('SENT');
    await expect(replace('hr', { at: TERM_END - 1 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await replace('hr', { at: TERM_END });
    expect(await w.offers()).toMatchObject([
      { status: 'EXPIRED' },
      { status: 'DRAFT' },
    ]);
  });

  it('frees the place and hands the task back to sending', async () => {
    const before = await w.committedCount();
    await w.seed('ACCEPTED');
    expect(await w.committedCount()).toBe(before + 1);
    await replace('headHr', { comment: COMMENT });
    expect(await w.committedCount()).toBe(before);
    expect(await w.tasksOf('headHr')).toEqual(['OFFER_SEND']);
    expect(await w.tasksOf('hr')).toEqual([]);
  });

  it('lets one of accepting and replacing win', async () => {
    const id = await w.seed('SENT');
    const [accepted] = await w.oneWinner([
      acceptOfferVersion(
        w.pooled('hr'),
        w.app.id,
        { expectedVersion: 1, offerId: id, confirmedStartDate: '2026-12-01' },
        randomUUID(),
      ),
      createOfferVersion(
        w.pooled('headHr'),
        w.app.id,
        { expectedVersion: 1 },
        randomUUID(),
      ),
    ]);
    expect((await w.offers()).map((row) => row.status)).toEqual(
      accepted ? ['ACCEPTED'] : ['SUPERSEDED', 'DRAFT'],
    );
  });
});
