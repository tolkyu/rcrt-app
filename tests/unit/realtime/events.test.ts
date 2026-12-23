import { describe, expect, it } from 'vitest';
import {
  invalidationKeys,
  parseChangeEvent,
  type ChangeEvent,
} from '@/lib/realtime-events';
import { queryKeys } from '@/lib/query-keys';

const ID = '3f1c5c0e-7f55-4a54-9d0a-0d6f9c8b1a11';
const OTHER = '7a9b4a58-2f20-4c61-8d0c-6a3c1e5f2b22';

const event = (entityType: string, entityId = ID): ChangeEvent => ({
  entityType,
  entityId,
  verticalId: OTHER,
  kind: 'stage_changed',
  mutationId: null,
  at: '2026-12-22T10:00:00.000Z',
});

describe('change feed key mapping [ADR-007, ADR-024 §12]', () => {
  it.each([
    [
      'application',
      [
        ['applications'],
        ['application', ID],
        ['tasks', 'me'],
        ['timeline', 'application', ID],
        ['vacancy'],
        ['vacancies'],
        ['candidate'],
        ['candidates'],
        ['dashboard', 'kpi'],
        ['calendar'],
      ],
    ],
    [
      'vacancy',
      [
        ['vacancy', ID],
        ['vacancies'],
        ['dashboard', 'kpi'],
        ['applications', 'board'],
        ['calendar'],
      ],
    ],
    [
      'candidate',
      [
        ['candidate', ID],
        ['candidates'],
        ['applications', 'board'],
        ['calendar'],
      ],
    ],
    ['notification', []],
    ['unknown_entity', []],
  ])('maps %s to its cache keys', (entityType, expected) => {
    expect(invalidationKeys([event(entityType)])).toEqual(expected);
  });

  it('removes duplicate keys across a burst of events', () => {
    const keys = invalidationKeys([
      event('application'),
      event('application'),
      event('vacancy'),
    ]);
    expect(keys).toHaveLength(
      new Set(keys.map((key) => JSON.stringify(key))).size,
    );
    expect(keys).toContainEqual(queryKeys.vacancy(ID));
  });

  it('lowercases ids the same way the shared key factory does', () => {
    expect(
      invalidationKeys([event('application', ID.toUpperCase())]),
    ).toContainEqual(queryKeys.application(ID));
  });

  it('returns nothing for an empty burst', () => {
    expect(invalidationKeys([])).toEqual([]);
  });

  describe('parseChangeEvent', () => {
    const valid = {
      entityType: 'application',
      entityId: ID,
      verticalId: OTHER,
      kind: 'created',
      mutationId: null,
      at: '2026-12-22T10:00:00.000Z',
    };

    it('accepts the trigger payload, with and without ids that may be null', () => {
      expect(parseChangeEvent(valid)).toEqual(valid);
      expect(parseChangeEvent({ ...valid, verticalId: null })).toMatchObject({
        verticalId: null,
      });
      expect(parseChangeEvent({ ...valid, mutationId: ID })).toMatchObject({
        mutationId: ID,
      });
    });

    it.each([
      ['null', null],
      ['a string', 'application'],
      ['an array', []],
      ['a missing id', { ...valid, entityId: undefined }],
      ['a malformed id', { ...valid, entityId: 'not-a-uuid' }],
      ['an upper-case entity type', { ...valid, entityType: 'Application' }],
      ['a kind with a path', { ...valid, kind: '../x' }],
      ['a malformed vertical', { ...valid, verticalId: 'x' }],
      ['a malformed mutation id', { ...valid, mutationId: 'x' }],
      ['a missing timestamp', { ...valid, at: undefined }],
    ])('refuses %s', (_name, payload) => {
      expect(parseChangeEvent(payload)).toBeNull();
    });
  });
});
