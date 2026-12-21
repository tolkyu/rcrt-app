import { describe, expect, it } from 'vitest';
import {
  undoDecision,
  type UndoFacts,
  type UndoActor,
} from '../../../server/domain/pipeline/undo';

const closedAt = new Date('2027-01-11T12:00:00Z');
const due = new Date('2027-01-11T12:00:05Z');
const policy = { deciderGraceMs: 2000, headRecruiterDays: 7 } as const;
const facts: UndoFacts = {
  closedAt,
  closedBy: 'tl',
  closedFromStage: 'SUBMITTED_TO_TL',
  handoverDueAt: due,
  handoverAt: null,
  routed: false,
};
const decider: UndoActor = { id: 'tl', canClose: true, canUndo7d: false };
const head: UndoActor = { id: 'head', canClose: false, canUndo7d: true };

describe('undo matrix [PIPE-07, D179, D181, D194]', () => {
  it.each([
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
    'PROBATION',
  ] as const)(
    'supports a non-routed rejection from %s independently of the rejecting department',
    (closedFromStage) => {
      expect(
        undoDecision(
          { ...facts, closedFromStage, handoverDueAt: null },
          head,
          due,
          policy,
        ),
      ).toEqual({ ok: true, window: '7D', compensateHandover: false });
    },
  );
  for (const finalized of [false, true]) {
    for (const routed of [false, true]) {
      for (const actor of [decider, head]) {
        it(`finalized=${finalized} routed=${routed} actor=${actor.id}`, () => {
          const result = undoDecision(
            { ...facts, handoverAt: finalized ? due : null, routed },
            actor,
            due,
            policy,
          );
          expect(result).toEqual(
            routed
              ? { ok: false, code: 'PASSED_ON_TO_NEXT_TL' }
              : {
                  ok: true,
                  window: actor === head ? '7D' : '5S',
                  compensateHandover: finalized,
                },
          );
        });
      }
    }
  }
  it.each([4999, 5000, 5001, 6999, 7000, 7001])(
    'decider edge at %d ms including 2-second server grace',
    (elapsed) => {
      expect(
        undoDecision(
          facts,
          decider,
          new Date(closedAt.getTime() + elapsed),
          policy,
        ),
      ).toEqual(
        elapsed <= 7000
          ? { ok: true, window: '5S', compensateHandover: false }
          : { ok: false, code: 'UNDO_WINDOW_EXPIRED' },
      );
    },
  );
  it('can parameterize grace down to the exact 5-second tie', () => {
    expect(
      undoDecision(facts, decider, due, { ...policy, deciderGraceMs: 0 }).ok,
    ).toBe(true);
    expect(
      undoDecision(facts, decider, new Date(due.getTime() + 1), {
        ...policy,
        deciderGraceMs: 0,
      }),
    ).toEqual({ ok: false, code: 'UNDO_WINDOW_EXPIRED' });
  });
  it('permits a finalized rejection after 3 days without a successor', () => {
    expect(
      undoDecision(
        { ...facts, handoverAt: due },
        head,
        new Date('2027-01-14T12:00:00Z'),
        policy,
      ),
    ).toEqual({ ok: true, window: '7D', compensateHandover: true });
  });
  it.each([
    ['2027-01-18T21:59:59.999Z', true],
    ['2027-01-18T22:00:00.000Z', false],
  ] as const)(
    '11 -> 18 January 2027 until the end of Kyiv day 7: %s',
    (at, allowed) => {
      expect(undoDecision(facts, head, new Date(at), policy)).toEqual(
        allowed
          ? { ok: true, window: '7D', compensateHandover: false }
          : { ok: false, code: 'UNDO_WINDOW_EXPIRED' },
      );
    },
  );
  it.each([
    ['2027-01-10T21:59:59.999Z', '2027-01-17T21:59:59.999Z', true],
    ['2027-01-10T21:59:59.999Z', '2027-01-17T22:00:00.000Z', false],
    ['2027-01-10T22:00:00.000Z', '2027-01-18T21:59:59.999Z', true],
    ['2027-03-27T23:30:00.000Z', '2027-04-04T20:59:59.999Z', true],
    ['2027-03-27T23:30:00.000Z', '2027-04-04T21:00:00.000Z', false],
    ['2027-10-30T22:30:00.000Z', '2027-11-07T21:59:59.999Z', true],
    ['2027-10-30T22:30:00.000Z', '2027-11-07T22:00:00.000Z', false],
  ] as const)(
    'Kyiv midnight and DST: closed %s, now %s',
    (at, current, allowed) => {
      expect(
        undoDecision(
          { ...facts, closedAt: new Date(at), handoverDueAt: null },
          head,
          new Date(current),
          policy,
        ).ok,
      ).toBe(allowed);
    },
  );
  it('seven-day permission survives loss of the close permission and needs no handover window', () => {
    expect(
      undoDecision({ ...facts, handoverDueAt: null }, head, closedAt, policy),
    ).toEqual({ ok: true, window: '7D', compensateHandover: false });
    expect(
      undoDecision(
        { ...facts, closedBy: head.id },
        { ...head, canClose: true },
        new Date('2027-01-12T12:00:00Z'),
        policy,
      ).ok,
    ).toBe(true);
  });
  it.each([
    { ...decider, id: 'other' },
    { ...decider, canClose: false },
  ])('refuses an unauthorized decider %#', (actor) => {
    expect(undoDecision(facts, actor, due, policy)).toEqual({
      ok: false,
      code: 'UNDO_NOT_AVAILABLE',
    });
  });
  it('refuses a legacy missing source, absent short window and time before close', () => {
    expect(
      undoDecision({ ...facts, closedFromStage: null }, head, due, policy),
    ).toEqual({ ok: false, code: 'UNDO_NOT_AVAILABLE' });
    expect(
      undoDecision({ ...facts, handoverDueAt: null }, decider, due, policy),
    ).toEqual({ ok: false, code: 'UNDO_NOT_AVAILABLE' });
    expect(
      undoDecision(facts, head, new Date(closedAt.getTime() - 1), policy),
    ).toEqual({ ok: false, code: 'UNDO_NOT_AVAILABLE' });
  });
  it('keeps the seven Kyiv days across the new year', () => {
    const closed = { ...facts, closedAt: new Date('2026-12-28T12:00:00Z') };
    const at = (now: string) =>
      undoDecision(closed, head, new Date(now), policy).ok;
    expect(at('2027-01-04T21:59:59.999Z')).toBe(true);
    expect(at('2027-01-04T22:00:00Z')).toBe(false);
  });
});
