import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { WriteContext } from '@/server/context/request-context';
import type { DbExecutor } from '@/server/db';
import { appendEvent, EVENT_PAYLOADS, type EventDraft } from '@/server/events';
import { BONUS_EVENT_PAYLOADS } from '@/server/events/bonus';

const changeId = randomUUID();
const targetId = randomUUID();
const recipientUserIds = [randomUUID()];
const part = {
  partId: randomUUID(),
  kind: 'DAY_30',
  amountMinor: '30030',
  recipientUserIds,
} as const;
const change = { changeId, targetType: 'VACANCY', targetId } as const;

const payloads = {
  'position.bonus_changed': {
    changeId,
    from: { amountMinor: null, scheme: null },
    to: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
  },
  'vacancy.bonus_changed': {
    changeId,
    from: { override: false, amountMinor: null },
    to: { override: true, amountMinor: '150000' },
  },
  'bonus.change_requested': { ...change, mode: 'SET', amountMinor: '100100' },
  'bonus.change_approved': change,
  'bonus.change_declined': change,
  'bonus.change_withdrawn': change,
  'bonus.parts_created': {
    parts: [
      {
        partId: part.partId,
        kind: 'PASS',
        amountMinor: '70070',
        expectedOn: '2027-01-30',
      },
    ],
    recipientUserIds,
  },
  'bonus.earned': { ...part, earnedOn: '2026-12-02' },
  'bonus.cancelled': part,
  'bonus.restored': part,
  'bonus.paid': { ...part, payoutMonth: '2026-12' },
  'bonus.payment_undone': { ...part, payoutMonth: '2026-12' },
  'bonus.launch_applied': { applicationCount: 0 },
} as const;
type Type = keyof typeof payloads;
const types = Object.keys(payloads) as Type[];
const reasoned = new Set<Type>([
  'position.bonus_changed',
  'vacancy.bonus_changed',
  'bonus.change_requested',
  'bonus.change_declined',
  'bonus.payment_undone',
]);
const piiOf = (type: Type) => (reasoned.has(type) ? { reason: 'x' } : null);
const draft = (type: Type, extra: Partial<EventDraft> = {}) =>
  ({
    type,
    subjectType: 'bonus_part',
    subjectId: part.partId,
    payload: payloads[type],
    sensitivity: 'BONUS',
    pii: piiOf(type),
    ...extra,
  }) as EventDraft<Type>;

function recorder() {
  const rows: unknown[] = [];
  const tx = {
    insert: () => ({
      values: (value: unknown) => {
        rows.push(value);
        return { returning: () => Promise.resolve([{ id: 1n }]) };
      },
    }),
  } as unknown as DbExecutor;
  return { rows, tx };
}
const ctx = {
  auth: null,
  requestId: randomUUID(),
  clock: { now: () => new Date('2026-12-29T10:00:00Z') },
} as unknown as WriteContext;

describe('bonus events [BONUS-13..21, ADR-032 §8.3]', () => {
  it('lists every bonus event', () => {
    expect(Object.keys(BONUS_EVENT_PAYLOADS).sort()).toEqual([...types].sort());
    for (const type of types) expect(EVENT_PAYLOADS).toHaveProperty([type]);
  });

  it.each(types)('%s accepts its payload and no extra key', (type) => {
    const schema = EVENT_PAYLOADS[type];
    expect(schema.parse(payloads[type])).toEqual(payloads[type]);
    for (const extra of [{ fullName: 'x' }, { reason: 'x' }])
      expect(schema.safeParse({ ...payloads[type], ...extra }).success).toBe(
        false,
      );
  });

  it.each(types)('%s is stored with sensitivity BONUS', async (type) => {
    const { rows, tx } = recorder();
    await appendEvent(tx, ctx, draft(type));
    expect(rows[0]).toMatchObject({ type, sensitivity: 'BONUS' });
    expect(rows).toHaveLength(reasoned.has(type) ? 2 : 1);
  });

  it.each(types)('%s refuses any other sensitivity', async (type) => {
    for (const sensitivity of [
      undefined,
      'GENERAL',
      'SALARY',
      'POLYGRAPH',
    ] as const)
      await expect(
        appendEvent(
          undefined as never,
          undefined as never,
          draft(type, { sensitivity }),
        ),
      ).rejects.toThrow(`${type} is BONUS`);
  });

  it.each(types)('%s holds only the reason it needs', async (type) => {
    const refused: EventDraft['pii'][] = reasoned.has(type)
      ? [
          ...(type === 'vacancy.bonus_changed' ? [] : [null]),
          { reason: '' },
          { reason: ' \n\t ' },
          { reason: 'x'.repeat(501) },
          { reason: 'x', fullName: 'x' },
        ]
      : [{ reason: 'x' }];
    for (const pii of refused)
      await expect(
        appendEvent(
          undefined as never,
          undefined as never,
          draft(type, { pii }),
        ),
      ).rejects.toThrow('holds only a reason');
  });

  it.each([
    ['position.bonus_changed', { to: { amountMinor: '150', scheme: 'FULL' } }],
    [
      'position.bonus_changed',
      { to: { amountMinor: '100000100', scheme: 'FULL' } },
    ],
    [
      'vacancy.bonus_changed',
      { to: { override: false, amountMinor: '100000' } },
    ],
    ['bonus.change_requested', { amountMinor: null }],
    ['bonus.change_requested', { mode: 'REMOVE' }],
    [
      'bonus.change_requested',
      { mode: 'INHERIT', amountMinor: null, targetType: 'POSITION' },
    ],
    ['bonus.paid', { payoutMonth: '2026-13' }],
    ['bonus.earned', { amountMinor: '0' }],
    ['bonus.earned', { recipientUserIds: [] }],
    ['bonus.parts_created', { parts: [] }],
    ['bonus.launch_applied', { applicationCount: -1 }],
  ] as const)('%s refuses %o', (type, patch) => {
    expect(
      EVENT_PAYLOADS[type].safeParse({ ...payloads[type], ...patch }).success,
    ).toBe(false);
  });
});
