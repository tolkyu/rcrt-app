import { describe, expect, it } from 'vitest';
import {
  FLAG_EVENT_TYPES,
  HISTORY_EVENT_TYPES,
  historyTypes,
} from '@/lib/candidate-history';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';

describe('history filters [STORY-CAND-04-2]', () => {
  it('«Усі» is the whole allowlist; the other filters take parts of it', () => {
    expect(historyTypes('all', true)).toEqual([...HISTORY_EVENT_TYPES]);
    expect(historyTypes('stages', true)).toEqual([
      'application.created',
      'application.stage_changed',
    ]);
    expect(historyTypes('fields', true)).toEqual([
      'candidate.updated',
      'candidate.flag_set',
      'candidate.flag_cleared',
    ]);
    expect(historyTypes('files', true)).toEqual([
      'candidate.photo_set',
      'candidate.photo_removed',
      'candidate.file_uploaded',
      'candidate.file_removed',
    ]);
  });

  it('flag events drop out for a reader who does not see the flag', () => {
    for (const filter of ['all', 'fields'] as const)
      for (const type of FLAG_EVENT_TYPES)
        expect(historyTypes(filter, false)).not.toContain(type);
    expect(historyTypes('fields', false)).toEqual(['candidate.updated']);
  });

  it('every allowlisted type has a variant in the response schema', () => {
    const base = {
      id: '1',
      occurredAt: '2026-11-14T09:00:00.000Z',
      actor: null,
      applicationId: null,
    };
    const data: Record<string, unknown> = {
      'application.created': { sourceType: 'DIRECT' },
      'application.stage_changed': { from: 'NEW', to: 'IN_WORK' },
      'candidate.updated': { fields: ['phone'] },
      'candidate.flag_set': { flag: 'FORMER_EMPLOYEE' },
      'candidate.flag_cleared': { flag: 'FORMER_EMPLOYEE' },
      'candidate.file_uploaded': { kind: 'CV' },
      'candidate.file_removed': { kind: 'CV' },
    };
    for (const type of HISTORY_EVENT_TYPES)
      expect(
        candidateHistoryEventSchema.safeParse({
          ...base,
          type,
          ...(data[type] ? { data: data[type] } : {}),
        }).success,
        type,
      ).toBe(true);
  });
});
