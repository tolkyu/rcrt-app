import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { parseChangeEvent, type ChangeEvent } from '@/lib/realtime-events';
import { invalidationFilters } from '@/lib/realtime-invalidation';
import { queryKeys } from '@/lib/query-keys';

const ID = '3f1c5c0e-7f55-4a54-9d0a-0d6f9c8b1a11';
const OTHER = '7a9b4a58-2f20-4c61-8d0c-6a3c1e5f2b22';

const event = (
  entityType: string,
  entityId = ID,
  kind = 'stage_changed',
): ChangeEvent => ({
  entityType,
  entityId,
  verticalId: OTHER,
  kind,
  mutationId: null,
  at: '2026-12-22T10:00:00.000Z',
});

describe('change feed key mapping [ADR-007, ADR-024 §12]', () => {
  const keysOf = (...events: ChangeEvent[]) =>
    invalidationFilters(events).map(({ queryKey, predicate }) => {
      if (!queryKey) return ['routing-groups'];
      return predicate ? [...queryKey, 'candidate-lists'] : queryKey;
    });
  const card = [['candidate', ID]];
  const candidate = [
    ['candidate', ID],
    ['candidates'],
    ['global-search'],
    ['applications'],
    ['tasks', 'me'],
    ['calendar'],
    ['vacancy', 'candidate-lists'],
  ];
  const own = [
    ['vacancy', ID],
    ['vacancies'],
    ['bonus', 'vacancy', ID],
    ['bonus', 'requests'],
    ['bonus', 'positions'],
    ['routing-groups'],
  ];
  const counted = [...own, ['dashboard', 'kpi'], ['global-search']];
  const opened = [...counted, ['positions']];
  const vacancy = [
    ...opened,
    ['candidates'],
    ['candidate'],
    ['applications'],
    ['tasks', 'me'],
    ['calendar'],
  ];

  it.each([
    [
      'application',
      'stage_changed',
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
        ['cancellation-text', ID],
      ],
    ],
    ['candidate', 'created', candidate],
    ['candidate', 'updated', candidate],
    ['candidate', 'files_changed', card],
    ['vacancy', 'created', opened],
    [
      'vacancy',
      'team_changed',
      [...counted, ['applications', 'board'], ['calendar']],
    ],
    ['vacancy', 'updated', vacancy],
    ['vacancy', 'content_changed', own],
    ['vacancy', 'urgency_changed', own],
    ['vacancy', 'draft_changed', own],
    ['notification', 'created', []],
    ['unknown_entity', 'created', []],
  ])('maps %s %s to its cache keys', (entityType, kind, expected) => {
    expect(keysOf(event(entityType, ID, kind))).toEqual(expected);
  });

  it('removes duplicate keys across a burst of events', () => {
    const keys = keysOf(
      event('candidate', ID, 'updated'),
      event('candidate', ID, 'updated'),
    );
    expect(keys).toEqual(candidate);
  });

  it('keeps the candidate lists filter apart from the whole vacancy prefix', () => {
    const keys = keysOf(
      event('application'),
      event('candidate', ID, 'updated'),
    );
    expect(keys).toContainEqual(['vacancy']);
    expect(keys).toContainEqual(['vacancy', 'candidate-lists']);
  });

  it('refetches only the candidate lists of a vacancy for a candidate change', async () => {
    const client = new QueryClient();
    const lists = [
      queryKeys.vacancyApplications(OTHER, 'active'),
      queryKeys.vacancyStageCounts(OTHER),
      queryKeys.vacancyPool(OTHER, 'hash'),
      queryKeys.vacancyHistory(OTHER),
      queryKeys.cloneSuggestions(OTHER),
    ];
    const rest = [
      queryKeys.vacancy(OTHER),
      queryKeys.vacancyContent(OTHER),
      queryKeys.candidate(OTHER),
    ];
    for (const key of [...lists, ...rest]) client.setQueryData(key, {});
    for (const filter of invalidationFilters([
      event('candidate', ID, 'updated'),
    ]))
      await client.invalidateQueries(filter);
    const stale = (key: readonly unknown[]) =>
      client.getQueryState(key)?.isInvalidated;
    expect(lists.map(stale)).toEqual(lists.map(() => true));
    expect(rest.map(stale)).toEqual([false, false, false]);
  });

  it('refetches the routing group of one vacancy when another one changes', async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.vacancyRoutingGroup(ID), {});
    client.setQueryData(queryKeys.vacancy(ID), {});
    for (const filter of invalidationFilters([
      event('vacancy', OTHER, 'updated'),
    ]))
      await client.invalidateQueries(filter);
    const stale = (key: readonly unknown[]) =>
      client.getQueryState(key)?.isInvalidated;
    expect(stale(queryKeys.vacancyRoutingGroup(ID))).toBe(true);
    expect(stale(queryKeys.vacancy(ID))).toBe(false);
  });

  it('lowercases ids the same way the shared key factory does', () => {
    expect(keysOf(event('application', ID.toUpperCase()))).toContainEqual(
      queryKeys.application(ID),
    );
  });

  it('returns nothing for an empty burst', () => {
    expect(invalidationFilters([])).toEqual([]);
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
