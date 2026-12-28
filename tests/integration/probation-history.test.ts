import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { HistoryFilter } from '../../lib/candidate-history';
import type { CandidateHistoryPage } from '../../lib/schemas/candidate-card';
import * as schema from '../../server/db/schema';
import { appendEvent } from '../../server/events';
import { NotFoundError } from '../../server/http/errors';
import { insertProbations } from '../../server/repositories/probation';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { recordFirstDayNoShow } from '../../server/services/first-day-no-show';
import {
  failProbation,
  passProbation,
} from '../../server/services/probation-close';
import { confirmFirstDay } from '../../server/services/probation-first-day';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { firstDayWorld, type FirstDayWorld } from './first-day-world';
import type { Actor } from './offer-write-world';

let w: FirstDayWorld;

beforeAll(async () => {
  w = await firstDayWorld();
}, 300_000);
afterAll(() => w.close());
beforeEach(async () => {
  await w.reset();
  await w.db.admin`delete from app.rate_limit_bucket`;
});

const START = '2026-12-01';
const FIRST_DAY = Date.parse('2026-12-01T09:00:00Z');
const DAY_10 = Date.parse('2026-12-10T09:00:00Z');
const DAY_40 = Date.parse('2027-01-09T09:00:00Z');
const AFTER_END = Date.parse('2027-04-01T09:00:00Z');
const COMMENT = 'Коментар для історії';

async function started() {
  await w.seed('ACCEPTED');
  await confirmFirstDay(
    w.as('hr', FIRST_DAY),
    w.app.id,
    { expectedVersion: 1, startDate: START },
    randomUUID(),
  );
}

const history = (
  actor: Actor,
  filter: HistoryFilter = 'stages',
  cursor?: string,
) =>
  getCandidateHistory(w.as(actor), w.app.candidateId, {
    filter,
    ...(cursor ? { cursor } : {}),
  });

const rowsOf = (page: CandidateHistoryPage) =>
  page.items.filter((item) => item.applicationId === w.app.id);

const probationRows = async (actor: Actor = 'admin') =>
  rowsOf(await history(actor)).filter(
    (item) =>
      item.type.startsWith('probation.') ||
      item.type === 'application.stage_changed',
  );

const vacancyRows = async () =>
  (
    await listVacancyHistoryPage(w.as('admin'), w.app.vacancyId, {})
  ).items.filter(
    (item) => 'candidate' in item && item.candidate?.id === w.app.candidateId,
  );

const insertEvent = (type: string, payload: object, at = FIRST_DAY) =>
  w.db.admin`insert into app.entity_event (occurred_at, actor_kind, type,
      vertical_id, vacancy_id, candidate_id, application_id, subject_type,
      subject_id, payload)
    values (${new Date(at).toISOString()}, 'SYSTEM', ${type},
      ${w.app.verticalId}, ${w.app.vacancyId}, ${w.app.candidateId},
      ${w.app.id}, 'application', ${w.app.id},
      ${w.db.admin.json({ v: 1, ...payload })})`;

describe('probation history rows [HIST-02, HIST-03, PROB-01..04]', () => {
  it('shows one row for the first day, in both histories', async () => {
    await started();
    const [row, ...rest] = await probationRows();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      type: 'probation.started',
      actor: { id: w.users.hr.id },
      occurredAt: new Date(FIRST_DAY).toISOString(),
      data: { startDate: START, endDate: expect.any(String) },
    });
    const vacancy = await vacancyRows();
    expect(vacancy.map((item) => item.type)).toEqual(['probation.started']);
    expect(JSON.stringify(vacancy)).not.toContain('recipientUserIds');
  });

  it.each([
    ['early', DAY_40, true, false],
    ['late', AFTER_END, false, false],
    ['override', DAY_10, true, true],
  ] as const)('marks an %s pass', async (_, at, early, override) => {
    await started();
    await passProbation(
      w.as('admin', at),
      w.app.id,
      { expectedVersion: 2, comment: COMMENT },
      randomUUID(),
    );
    const rows = await probationRows();
    expect(rows.map((item) => item.type)).toEqual([
      'probation.passed',
      'probation.started',
    ]);
    expect(rows[0]).toMatchObject({
      data: { early, override },
      comment: COMMENT,
    });
    expect(JSON.stringify(rows)).not.toContain('recipientUserIds');
  });

  it('shows the fail reason and comment to every reader of the card only', async () => {
    await started();
    await failProbation(
      w.as('admin', DAY_40),
      w.app.id,
      { expectedVersion: 2, reasonCode: 'OTHER', comment: COMMENT },
      randomUUID(),
    );
    for (const actor of [
      'admin',
      'head',
      'owner',
      'sourcer',
      'headHr',
      'hr',
      'lead',
    ] as const) {
      const [row] = await probationRows(actor);
      expect(row).toMatchObject({
        type: 'probation.failed',
        reason: 'Інше',
        comment: COMMENT,
      });
      expect(JSON.stringify(row)).not.toContain('recipientUserIds');
    }
    for (const actor of ['finance', 'foreignHeadHr', 'foreignHr'] as const)
      await expect(history(actor)).rejects.toBeInstanceOf(NotFoundError);
    expect(JSON.stringify(await vacancyRows())).not.toContain(COMMENT);
  });

  it('gives a no-show its stage row with the comment', async () => {
    await w.seed('ACCEPTED');
    await recordFirstDayNoShow(
      w.as('hr', FIRST_DAY),
      w.app.id,
      { expectedVersion: 1, comment: COMMENT },
      randomUUID(),
    );
    const [row] = await probationRows('lead');
    expect(row).toMatchObject({
      type: 'application.stage_changed',
      data: { via: 'FIRST_DAY_NO_SHOW' },
      comment: COMMENT,
    });
    expect((await vacancyRows())[0]).toMatchObject({ data: { noShow: true } });
  });

  it('shows correction and undo, and hides the undo stage row', async () => {
    await started();
    const [probation] = await w.probations();
    const orm = drizzle(w.db.runtime, { schema });
    const event = {
      subjectType: 'probation',
      subjectId: probation!.id,
      verticalId: w.app.verticalId,
      vacancyId: w.app.vacancyId,
      candidateId: w.app.candidateId,
      applicationId: w.app.id,
      pii: { comment: COMMENT },
    };
    await orm.transaction(async (tx) => {
      await appendEvent(tx, w.as('admin', DAY_10), {
        ...event,
        type: 'probation.corrected',
        payload: {
          probationId: probation!.id,
          previousStartDate: START,
          startDate: '2026-11-30',
          previousPlannedEndDate: '2027-02-28',
          plannedEndDate: '2027-02-27',
        },
      });
      await appendEvent(tx, w.as('admin', DAY_40), {
        ...event,
        type: 'probation.reopened',
        payload: {
          probationId: probation!.id,
          previousStatus: 'PASSED',
          previousActualEndDate: '2027-01-08',
        },
      });
    });
    await insertEvent(
      'application.stage_changed',
      { from: 'PROBATION_PASSED', to: 'PROBATION', via: 'PROBATION_UNDO' },
      DAY_40,
    );
    const rows = await probationRows();
    expect(rows.map((item) => item.type)).toEqual([
      'probation.reopened',
      'probation.corrected',
      'probation.started',
    ]);
    expect(rows[1]).toMatchObject({
      comment: COMMENT,
      data: { previousStartDate: START, startDate: '2026-11-30' },
    });
    expect((await vacancyRows()).map((item) => item.type)).toEqual(
      rows.map((item) => item.type),
    );
  });

  it('keeps old stage rows of a backfilled person and reads events without offer ids', async () => {
    await insertProbations(drizzle(w.db.runtime, { schema }), [
      {
        applicationId: w.app.id,
        startDate: START,
        probationDays: 90,
        createdBy: w.users.hr.id,
      },
    ]);
    await insertEvent('application.stage_changed', {
      from: 'OFFER',
      to: 'PROBATION',
    });
    expect((await probationRows()).map((item) => item.type)).toEqual([
      'application.stage_changed',
    ]);
    await insertEvent(
      'probation.started',
      { startDate: START, plannedEndDate: '2027-02-28', days: 90 },
      DAY_10,
    );
    expect((await probationRows())[0]).toMatchObject({
      data: { startDate: START, endDate: '2027-02-28' },
    });
    expect((await vacancyRows())[0]).toMatchObject({
      data: { startDate: START },
    });
  });

  it('skips an unknown event and keeps a bare row for a broken payload', async () => {
    await insertEvent('probation.extended', {});
    await insertEvent('probation.passed', { nonsense: true }, DAY_10);
    const rows = await probationRows();
    expect(rows.map((item) => item.type)).toEqual(['probation.passed']);
    expect(rows[0]).not.toHaveProperty('data');
  });

  it('pages without the hidden stage rows', async () => {
    for (let index = 0; index < 31; index += 1) {
      const at = FIRST_DAY + index * 60_000;
      await insertEvent(
        'probation.started',
        { startDate: START, plannedEndDate: '2027-02-28' },
        at,
      );
      await insertEvent(
        'application.stage_changed',
        { from: 'OFFER', to: 'PROBATION', via: 'CONFIRM_FIRST_DAY' },
        at,
      );
    }
    const first = await history('admin');
    expect(rowsOf(first)).toHaveLength(30);
    const second = await history('admin', 'stages', first.nextCursor!);
    const all = [...rowsOf(first), ...rowsOf(second)];
    expect(all).toHaveLength(31);
    expect(all.every((item) => item.type === 'probation.started')).toBe(true);
    expect(second.nextCursor).toBeNull();
  });
});
