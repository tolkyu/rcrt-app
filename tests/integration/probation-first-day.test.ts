import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { confirmFirstDaySchema } from '../../lib/schemas/probation-first-day';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { rejectApplication } from '../../server/services/application-close';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { Actor } from './offer-write-world';

let w: FirstDayWorld;

beforeAll(async () => {
  w = await firstDayWorld();
}, 300_000);
afterAll(() => w.close());
beforeEach(() => w.reset());

const NOW = Date.parse('2026-12-03T09:00:00Z');

interface Options {
  date?: string;
  at?: number;
  version?: number;
  key?: string;
}

const body = (options: Options) => ({
  expectedVersion: options.version ?? 1,
  startDate: options.date ?? '2026-12-02',
});

const confirm = (actor: Actor, options: Options = {}) =>
  confirmFirstDay(
    w.as(actor, options.at ?? NOW),
    w.app.id,
    body(options),
    options.key ?? randomUUID(),
  );

const refusedDate = (code: 'DATE_IN_FUTURE' | 'DATE_BEFORE_ACCEPTANCE') =>
  new ValidationError([{ path: 'body.startDate', code }], code);

const untouched = async () => {
  expect(await w.application()).toMatchObject({ stage: 'OFFER', version: 1 });
  expect(await w.probations()).toEqual([]);
  expect(await w.history()).toEqual([]);
};

describe('confirm first day: who [PROB-01]', () => {
  it.each(['admin', 'headHr', 'hr', 'mixed'] as const)(
    'is allowed for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(confirm(actor)).resolves.toMatchObject({
        stage: 'PROBATION',
        version: 2,
      });
      expect(await w.probations()).toMatchObject([
        { createdBy: w.users[actor].id },
      ]);
    },
  );

  it.each(['head', 'owner', 'sourcer', 'lead'] as const)(
    'is forbidden for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(confirm(actor)).rejects.toBeInstanceOf(ForbiddenError);
      await untouched();
    },
  );

  it.each(['finance', 'foreignHeadHr', 'foreignHr'] as const)(
    'is not found for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(confirm(actor)).rejects.toBeInstanceOf(NotFoundError);
      await untouched();
    },
  );

  it('is not found for a deleted candidate', async () => {
    await w.seed('ACCEPTED');
    await w.deleteCandidate();
    await expect(confirm('admin')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('confirm first day: effects [PROB-01, PROB-02]', () => {
  it('starts the probation from the accepted offer and keeps the offer', async () => {
    const offerId = await w.seed('ACCEPTED');
    const before = await w.counters();
    const places = await w.committedCount();
    const mark = await w.auditMark();
    await confirm('hr');

    expect(await w.probations()).toEqual([
      expect.objectContaining({
        offerId,
        startDate: '2026-12-02',
        days: 90,
        plannedEndDate: '2027-03-01',
        status: 'ACTIVE',
      }),
    ]);
    expect(await w.offerStatuses()).toEqual(['ACCEPTED']);
    const after = await w.counters();
    expect(after('OFFER')).toBe(before('OFFER') - 1);
    expect(after('PROBATION')).toBe(before('PROBATION') + 1);
    expect(await w.committedCount()).toBe(places);
    expect(await w.feed()).toEqual([{ kind: 'stage_changed' }]);

    const [probation] = await w.probations();
    const [changed, started] = await w.history();
    expect(changed).toMatchObject({
      type: 'application.stage_changed',
      payload: { from: 'OFFER', to: 'PROBATION', via: 'CONFIRM_FIRST_DAY' },
    });
    expect(changed!.payload.recipientUserIds).toBeUndefined();
    expect(started).toMatchObject({
      type: 'probation.started',
      comment: null,
      payload: {
        probationId: probation!.id,
        offerId,
        offerVersionNo: 1,
        startDate: '2026-12-02',
        days: 90,
        plannedEndDate: '2027-03-01',
        ownerId: w.users.owner.id,
        sourcerId: w.users.sourcer.id,
      },
    });
    expect(w.recipients(started!.payload)).toEqual(['lead', 'owner']);

    const audit = await w.auditSince(mark);
    expect(audit).toEqual([
      {
        action: 'probation.started',
        entityType: 'application',
        candidateId: w.app.candidateId,
        before: { stage: 'OFFER', version: 1 },
        after: {
          stage: 'PROBATION',
          version: 2,
          probationId: probation!.id,
          startDate: '2026-12-02',
          days: 90,
          plannedEndDate: '2027-03-01',
        },
        details: null,
      },
    ]);
    expect(JSON.stringify([audit, await w.history()])).not.toContain(
      await w.candidateName(),
    );
  });

  it('writes once on a replay and refuses the key with another date', async () => {
    await w.seed('ACCEPTED');
    const key = randomUUID();
    const first = await confirm('hr', { key });
    expect(await confirm('hr', { key })).toEqual(first);
    await expect(confirm('hr', { key, date: '2026-12-01' })).rejects.toEqual(
      new ConflictError('IDEMPOTENCY_KEY_REUSED'),
    );
    expect(await w.probations()).toHaveLength(1);
    expect(await w.history()).toHaveLength(2);
  });

  it('refuses a stale version and a second confirmation', async () => {
    await w.seed('ACCEPTED');
    await expect(confirm('hr', { version: 2 })).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    await confirm('hr');
    await expect(confirm('headHr', { version: 2 })).rejects.toEqual(
      new ConflictError('INVALID_TRANSITION'),
    );
    await expect(confirm('headHr')).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    expect(await w.probations()).toHaveLength(1);
  });
});

describe('confirm first day: offer, stage and vacancy [D284]', () => {
  it.each(['DRAFT', 'SENT', 'DECLINED', 'EXPIRED'] as const)(
    'needs an accepted offer, not %s',
    async (state) => {
      await w.seed(state);
      await expect(confirm('headHr')).rejects.toEqual(
        new ConflictError('OFFER_NOT_ACCEPTED'),
      );
      await untouched();
    },
  );

  it('refuses another stage', async () => {
    await w.seed('ACCEPTED');
    await w.db.admin`update app.application set stage = 'POLYGRAPH'
      where id = ${w.app.id}`;
    await expect(confirm('headHr')).rejects.toEqual(
      new ConflictError('INVALID_TRANSITION'),
    );
  });

  it.each(['OPEN', 'FILLED'])('works on a %s vacancy', async (status) => {
    await w.seed('ACCEPTED');
    await w.setVacancy(status);
    await expect(confirm('hr')).resolves.toMatchObject({ stage: 'PROBATION' });
  });

  it.each([
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
    ['DRAFT', 'VACANCY_NOT_OPEN'],
  ] as const)('refuses a %s vacancy', async (status, code) => {
    await w.seed('ACCEPTED');
    await w.setVacancy(status);
    await expect(confirm('hr')).rejects.toEqual(new ConflictError(code));
    await untouched();
  });
});

describe('confirm first day: dates [PROB-01, D185]', () => {
  it('takes the acceptance day and today', async () => {
    await w.seed('ACCEPTED');
    await expect(confirm('hr', { date: '2026-11-16' })).resolves.toBeDefined();
    await w.reset();
    await w.seed('ACCEPTED');
    await expect(confirm('hr', { date: '2026-12-03' })).resolves.toBeDefined();
  });

  it.each([
    ['2026-12-04', 'DATE_IN_FUTURE'],
    ['2026-11-15', 'DATE_BEFORE_ACCEPTANCE'],
  ] as const)('refuses %s', async (date, code) => {
    await w.seed('ACCEPTED');
    await expect(confirm('hr', { date })).rejects.toEqual(refusedDate(code));
    await untouched();
  });

  it('turns the day at Kyiv midnight', async () => {
    await w.seed('ACCEPTED');
    const midnight = Date.parse('2026-12-01T22:00:00Z');
    await expect(
      confirm('hr', { date: '2026-12-02', at: midnight - 1 }),
    ).rejects.toEqual(refusedDate('DATE_IN_FUTURE'));
    await expect(
      confirm('hr', { date: '2026-12-02', at: midnight }),
    ).resolves.toBeDefined();
  });

  it('accepts only the strict body', () => {
    const valid = { expectedVersion: 1, startDate: '2026-12-02' };
    expect(confirmFirstDaySchema.safeParse(valid).success).toBe(true);
    for (const wrong of [
      { ...valid, probationDays: 30 },
      { expectedVersion: 1 },
      { ...valid, startDate: '02.12.2026' },
    ])
      expect(confirmFirstDaySchema.safeParse(wrong).success).toBe(false);
  });
});

describe('confirm first day: races and locks [ADR-030 §4.2]', () => {
  const race = (actor: Actor, key = randomUUID()) =>
    confirmFirstDay(w.pooled(actor, NOW), w.app.id, body({}), key);

  it('keeps one probation for two confirmations', async () => {
    await w.seed('ACCEPTED');
    await w.oneWinner([race('headHr'), race('hr')]);
    expect(await w.probations()).toHaveLength(1);
    expect(await w.history()).toHaveLength(2);
    expect((await w.counters())('PROBATION')).toBeGreaterThan(0);
  });

  it('answers a rejection sent from the old stage as stale', async () => {
    await w.seed('ACCEPTED');
    await confirm('headHr');
    const reject = (expectedVersion: number) =>
      rejectApplication(
        w.as('hr', NOW),
        w.app.id,
        { expectedVersion, reasonCode: 'OTHER', comment: 'Причина' },
        randomUUID(),
      );
    await expect(reject(1)).rejects.toMatchObject({ code: 'STALE_STATE' });
    await expect(reject(2)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets one of it and a rejection win', async () => {
    await w.seed('ACCEPTED');
    const [confirmed] = await w.oneWinner([
      race('headHr'),
      rejectApplication(
        w.pooled('hr', NOW),
        w.app.id,
        { expectedVersion: 1, reasonCode: 'OTHER', comment: 'Причина' },
        randomUUID(),
      ),
    ]);
    expect((await w.application()).stage).toBe(
      confirmed ? 'PROBATION' : 'REJECTED',
    );
    expect(await w.probations()).toHaveLength(confirmed ? 1 : 0);
  });

  it('waits for a shared lock of the vacancy, so it can fill it', async () => {
    await w.seed('ACCEPTED');
    let done = false;
    let running: Promise<unknown> | undefined;
    await w.db.admin.begin(async (tx) => {
      await tx`select id from app.vacancy where id = ${w.app.vacancyId}
        for share`;
      running = race('hr').then(() => {
        done = true;
      });
      await sleep(750);
      expect(done).toBe(false);
    });
    await running;
    expect(done).toBe(true);
  });
});
