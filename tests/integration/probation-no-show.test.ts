import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { firstDayNoShowSchema } from '../../lib/schemas/probation-first-day';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../server/http/errors';
import { undoApplicationClose } from '../../server/services/application-undo';
import { getCandidateCard } from '../../server/services/candidate-card';
import { recordFirstDayNoShow } from '../../server/services/first-day-no-show';
import { passProbation } from '../../server/services/probation-close';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { addUser } from './comment-fixtures';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { Actor } from './offer-write-world';

let w: FirstDayWorld;

beforeAll(async () => {
  w = await firstDayWorld();
}, 300_000);
afterAll(() => w.close());
beforeEach(() => w.reset());

const PLANNED = Date.parse('2026-11-30T22:00:00Z');
const NOW = Date.parse('2026-12-01T09:00:00Z');
const COMMENT = 'Не відповідає на дзвінки';

interface Options {
  at?: number;
  version?: number;
  key?: string;
  comment?: string;
}

const noShow = (actor: Actor, options: Options = {}) =>
  recordFirstDayNoShow(
    w.as(actor, options.at ?? NOW),
    w.app.id,
    {
      expectedVersion: options.version ?? 1,
      ...(options.comment === undefined ? {} : { comment: options.comment }),
    },
    options.key ?? randomUUID(),
  );

const undo = (actor: Actor, at = NOW + 60_000) =>
  undoApplicationClose(
    w.as(actor, at),
    w.app.id,
    { expectedVersion: 2 },
    randomUUID(),
  );

describe('no-show: who [PROB-01]', () => {
  it.each(['admin', 'headHr', 'hr', 'head', 'mixed'] as const)(
    'is allowed for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(noShow(actor)).resolves.toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
    },
  );

  it.each(['owner', 'sourcer', 'lead'] as const)(
    'is forbidden for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(noShow(actor)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await w.application()).toMatchObject({ stage: 'OFFER' });
    },
  );

  it.each(['finance', 'foreignHeadHr', 'foreignHr'] as const)(
    'is not found for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      await expect(noShow(actor)).rejects.toBeInstanceOf(NotFoundError);
      expect(await w.application()).toMatchObject({ stage: 'OFFER' });
    },
  );
});

describe('no-show: effects [PROB-01, ROUTE-05]', () => {
  it('closes with the reason, keeps the offer and frees the place', async () => {
    await w.seed('ACCEPTED');
    const before = await w.counters();
    const places = await w.committedCount();
    const mark = await w.auditMark();
    await noShow('hr', { comment: COMMENT });

    expect(await w.application()).toEqual({
      stage: 'REJECTED',
      version: 2,
      closedFromStage: 'OFFER',
      reasonCode: 'FIRST_DAY_NO_SHOW',
      closed: true,
      closedBy: w.users.hr.id,
    });
    expect(await w.offerStatuses()).toEqual(['ACCEPTED']);
    expect(await w.probations()).toEqual([]);
    const after = await w.counters();
    expect(after('OFFER')).toBe(before('OFFER') - 1);
    expect(after('REJECTED')).toBe(before('REJECTED') + 1);
    expect(await w.committedCount()).toBe(places - 1);
    expect(await w.feed()).toEqual([{ kind: 'stage_changed' }]);

    const events = await w.history();
    expect(events).toEqual([
      expect.objectContaining({
        type: 'application.stage_changed',
        comment: COMMENT,
      }),
    ]);
    expect(events[0]!.payload).toMatchObject({
      from: 'OFFER',
      to: 'REJECTED',
      via: 'FIRST_DAY_NO_SHOW',
      reasonCode: 'FIRST_DAY_NO_SHOW',
    });
    expect(w.recipients(events[0]!.payload)).toEqual(['lead', 'owner']);

    const audit = await w.auditSince(mark);
    expect(audit).toEqual([
      {
        action: 'application.stage_changed',
        entityType: 'application',
        candidateId: w.app.candidateId,
        before: { stage: 'OFFER', version: 1 },
        after: {
          stage: 'REJECTED',
          version: 2,
          via: 'FIRST_DAY_NO_SHOW',
          reasonCode: 'FIRST_DAY_NO_SHOW',
        },
        details: null,
      },
    ]);
    const trail = JSON.stringify([audit, events.map((e) => e.payload)]);
    expect(trail).not.toContain(COMMENT);
    expect(trail).not.toContain(await w.candidateName());
  });

  it('does not tell the actor', async () => {
    await w.seed('ACCEPTED');
    await w.db.admin`update app.application set owner_id = ${w.users.head.id}
      where id = ${w.app.id}`;
    await noShow('head');
    const [event] = await w.history();
    expect(w.recipients(event!.payload)).toEqual(['lead']);
    await w.db.admin`update app.application set owner_id = ${w.users.owner.id}
      where id = ${w.app.id}`;
  });

  it('starts at Kyiv midnight of the planned day', async () => {
    await w.seed('ACCEPTED');
    await expect(noShow('hr', { at: PLANNED - 1 })).rejects.toEqual(
      new ConflictError('FIRST_DAY_NOT_REACHED'),
    );
    await expect(noShow('hr', { at: PLANNED })).resolves.toBeDefined();
  });

  it.each(['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'])(
    'works on a %s vacancy',
    async (status) => {
      await w.seed('ACCEPTED');
      await w.setVacancy(status);
      await expect(noShow('headHr')).resolves.toMatchObject({
        stage: 'REJECTED',
      });
    },
  );

  it.each(['SENT', 'DECLINED'] as const)(
    'needs an accepted offer, not %s',
    async (state) => {
      await w.seed(state);
      await expect(noShow('headHr')).rejects.toEqual(
        new ConflictError('OFFER_NOT_ACCEPTED'),
      );
    },
  );

  it('writes once, refuses a reused key and a stale version', async () => {
    await w.seed('ACCEPTED');
    await expect(noShow('hr', { version: 3 })).rejects.toEqual(
      new ConflictError('STALE_STATE'),
    );
    const key = randomUUID();
    const first = await noShow('hr', { key });
    expect(await noShow('hr', { key })).toEqual(first);
    await expect(noShow('hr', { key, comment: COMMENT })).rejects.toEqual(
      new ConflictError('IDEMPOTENCY_KEY_REUSED'),
    );
    await expect(noShow('hr', { version: 2 })).rejects.toEqual(
      new ConflictError('INVALID_TRANSITION'),
    );
    expect(await w.history()).toHaveLength(1);
  });

  it('lets one of it and a confirmation win', async () => {
    await w.seed('ACCEPTED');
    const [closed] = await w.oneWinner([
      recordFirstDayNoShow(
        w.pooled('headHr', NOW),
        w.app.id,
        { expectedVersion: 1 },
        randomUUID(),
      ),
      confirmFirstDay(
        w.pooled('hr', NOW),
        w.app.id,
        { expectedVersion: 1, startDate: '2026-12-01' },
        randomUUID(),
      ),
    ]);
    expect((await w.application()).stage).toBe(
      closed ? 'REJECTED' : 'PROBATION',
    );
    expect(await w.probations()).toHaveLength(closed ? 0 : 1);
  });

  it('accepts only the strict body', () => {
    const valid = { expectedVersion: 1, comment: COMMENT };
    expect(firstDayNoShowSchema.safeParse(valid).success).toBe(true);
    for (const wrong of [
      { ...valid, reasonCode: 'OTHER' },
      { ...valid, comment: 'а'.repeat(501) },
      {},
    ])
      expect(firstDayNoShowSchema.safeParse(wrong).success).toBe(false);
  });
});

describe('no-show: «Скасувати відмову» [PIPE-05]', () => {
  it.each(['head', 'admin'] as const)(
    'returns the offer stage for %s',
    async (actor) => {
      await w.seed('ACCEPTED');
      const places = await w.committedCount();
      await noShow('hr');
      const card = await getCandidateCard(
        w.as(actor, NOW + 60_000),
        w.app.candidateId,
      );
      expect(
        card.applications
          .find((row) => row.id === w.app.id)!
          .actions.map((action) => action.action),
      ).toContain('UNDO_REJECT');

      await expect(undo(actor)).resolves.toMatchObject({
        stage: 'OFFER',
        version: 3,
      });
      expect(await w.application()).toMatchObject({
        closed: false,
        closedFromStage: null,
        reasonCode: null,
      });
      expect(await w.offerStatuses()).toEqual(['ACCEPTED']);
      expect(await w.committedCount()).toBe(places);
      const events = await w.history();
      expect(events.at(-1)!.payload).toMatchObject({
        to: 'OFFER',
        via: 'UNDO_REJECT',
        window: '7D',
      });
    },
  );

  it.each(['hr', 'headHr'] as const)('is forbidden for %s', async (actor) => {
    await w.seed('ACCEPTED');
    await noShow('hr');
    await expect(undo(actor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('ends after 7 Kyiv days', async () => {
    await w.seed('ACCEPTED');
    await noShow('hr');
    await expect(undo('head', NOW + 9 * 86_400_000)).rejects.toEqual(
      new ConflictError('UNDO_WINDOW_EXPIRED'),
    );
  });
});

describe('no-show undone after the Team Lead changed [PIPE-06, D286]', () => {
  const vacancyLead = async () => {
    const [row] = await w.db.admin<{ teamLeadId: string }[]>`
      select team_lead_id as "teamLeadId" from app.vacancy
      where id = ${w.app.vacancyId}`;
    return row!.teamLeadId;
  };
  const setVacancyLead = (teamLeadId: string | null) =>
    w.db.admin`update app.vacancy set team_lead_id = ${teamLeadId}
      where id = ${w.app.vacancyId}`;
  const applicationLead = async () => {
    const [row] = await w.db.admin<{ teamLeadId: string | null }[]>`
      select team_lead_id as "teamLeadId" from app.application
      where id = ${w.app.id}`;
    return row!.teamLeadId;
  };

  it('gives the person to the new Team Lead and hides it from the old one', async () => {
    const original = await vacancyLead();
    const next = await addUser(
      w.db,
      'TEAM_LEAD',
      w.app.verticalId,
      'Новий тімлід',
    );
    const passAsNext = () => {
      const ctx = w.as('lead', NOW + 31 * 86_400_000);
      return passProbation(
        {
          ...ctx,
          auth: buildAuthContext({
            userId: next.id as UserId,
            roles: next.roles,
            aal: 'aal2',
            timezone: 'Europe/Kyiv',
          }),
        },
        w.app.id,
        { expectedVersion: 4 },
        randomUUID(),
      );
    };
    try {
      await w.seed('ACCEPTED');
      await noShow('hr');
      await setVacancyLead(next.id);
      await undo('head');
      expect(await applicationLead()).toBe(next.id);
      await confirmFirstDay(
        w.as('hr', NOW + 120_000),
        w.app.id,
        { expectedVersion: 3, startDate: '2026-12-01' },
        randomUUID(),
      );
      await expect(
        passProbation(
          w.as('lead', NOW + 31 * 86_400_000),
          w.app.id,
          { expectedVersion: 4 },
          randomUUID(),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(passAsNext()).resolves.toMatchObject({
        stage: 'PROBATION_PASSED',
      });
    } finally {
      await setVacancyLead(original);
    }
  });

  it('returns to the offer with no Team Lead when the vacancy has none', async () => {
    const original = await vacancyLead();
    try {
      await w.seed('ACCEPTED');
      await noShow('hr');
      await setVacancyLead(null);
      await expect(undo('head')).resolves.toMatchObject({ stage: 'OFFER' });
      expect(await applicationLead()).toBeNull();
      await expect(
        confirmFirstDay(
          w.as('hr', NOW + 120_000),
          w.app.id,
          { expectedVersion: 3, startDate: '2026-12-01' },
          randomUUID(),
        ),
      ).resolves.toMatchObject({ stage: 'PROBATION' });
    } finally {
      await setVacancyLead(original);
    }
  });
});
