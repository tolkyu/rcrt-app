import { describe, expect, it } from 'vitest';
import type { Stage } from '@/server/authz/types';
import {
  stageEntries,
  type StageEventFact,
} from '@/server/domain/pipeline/stage-entries';

type Fact = StageEventFact<string>;

const day = (n: number) =>
  new Date(`2026-11-${String(n).padStart(2, '0')}T09:00:00Z`);
const created = (n: number, sourceType = 'DIRECT'): Fact => ({
  id: BigInt(n),
  occurredAt: day(n),
  type: 'application.created',
  to: null,
  sourceType,
  actor: `actor-${n}`,
});
const moved = (n: number, to: Stage, id = n): Fact => ({
  id: BigInt(id),
  occurredAt: day(n),
  type: 'application.stage_changed',
  to,
  sourceType: null,
  actor: `actor-${id}`,
});
const read = (stage: Stage, reachedStage: Stage, events: Fact[]) =>
  stageEntries({ stage, reachedStage }, events).map(
    (entry) => [entry.stage, entry.enteredAt.getUTCDate()] as const,
  );

describe('stage entries of the stage bar [HIST-02, D281]', () => {
  const forward = [
    created(1),
    moved(2, 'IN_WORK'),
    moved(3, 'SUBMITTED_TO_TL'),
    moved(4, 'TL_INTERVIEW'),
    moved(5, 'POLYGRAPH'),
  ];

  it('dates every passed stage and the current one', () => {
    expect(read('POLYGRAPH', 'POLYGRAPH', forward)).toEqual([
      ['NEW', 1],
      ['IN_WORK', 2],
      ['SUBMITTED_TO_TL', 3],
      ['TL_INTERVIEW', 4],
      ['POLYGRAPH', 5],
    ]);
  });

  it('takes the date of the move back and drops the stage left behind', () => {
    expect(
      read('TL_INTERVIEW', 'TL_INTERVIEW', [
        ...forward,
        moved(6, 'TL_INTERVIEW'),
      ]),
    ).toEqual([
      ['NEW', 1],
      ['IN_WORK', 2],
      ['SUBMITTED_TO_TL', 3],
      ['TL_INTERVIEW', 6],
    ]);
  });

  it('takes the newest date of a stage entered again', () => {
    expect(
      read('POLYGRAPH', 'POLYGRAPH', [
        ...forward,
        moved(6, 'TL_INTERVIEW'),
        moved(7, 'POLYGRAPH'),
      ]).slice(-2),
    ).toEqual([
      ['TL_INTERVIEW', 6],
      ['POLYGRAPH', 7],
    ]);
  });

  it('breaks an equal time by the event id', () => {
    const [entry] = stageEntries(
      { stage: 'IN_WORK', reachedStage: 'IN_WORK' },
      [moved(2, 'IN_WORK', 9), moved(2, 'IN_WORK', 8)],
    );
    expect(entry?.actor).toBe('actor-9');
  });

  it.each(['REJECTED', 'WITHDRAWN'] as const)(
    'dates the closing of %s and not the reached stage',
    (closing) => {
      expect(
        read(closing, 'IN_WORK', [
          created(1),
          moved(2, 'IN_WORK'),
          moved(8, closing),
        ]),
      ).toEqual([
        ['NEW', 1],
        [closing, 8],
      ]);
    },
  );

  it('shows the undone rejection as the new entry and hides the old closing', () => {
    expect(
      read('IN_WORK', 'IN_WORK', [
        created(1),
        moved(2, 'IN_WORK'),
        moved(3, 'REJECTED'),
        moved(4, 'IN_WORK'),
      ]),
    ).toEqual([
      ['NEW', 1],
      ['IN_WORK', 4],
    ]);
  });

  it('starts a routed application at the Team Lead submission', () => {
    expect(
      read('SUBMITTED_TO_TL', 'SUBMITTED_TO_TL', [created(1, 'ROUTED')]),
    ).toEqual([['SUBMITTED_TO_TL', 1]]);
  });

  it('gives nothing for a stage without an event and nothing without events', () => {
    expect(read('OFFER', 'OFFER', [moved(9, 'OFFER')])).toEqual([['OFFER', 9]]);
    expect(read('OFFER', 'OFFER', [])).toEqual([]);
  });

  it('keeps the system actor empty', () => {
    const [entry] = stageEntries({ stage: 'NEW', reachedStage: 'NEW' }, [
      { ...created(1), actor: null },
    ]);
    expect(entry?.actor).toBeNull();
  });
});
