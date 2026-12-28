import { describe, expect, it } from 'vitest';
import {
  FLAG_EVENT_TYPES,
  HISTORY_EVENT_TYPES,
  OFFER_HISTORY_TYPES,
  POLYGRAPH_HISTORY_TYPES,
  PROBATION_HISTORY_TYPES,
  historyTypes,
} from '@/lib/candidate-history';
import { STAGE_CHANGE_VIA } from '@/lib/application-actions';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';
import { STAGE_CHANGE_VIA as SERVER_VIA } from '@/server/events';

describe('history filters [STORY-CAND-04-2]', () => {
  it('«Усі» is the whole allowlist; the other filters take parts of it', () => {
    expect(historyTypes('all', true)).toEqual([...HISTORY_EVENT_TYPES]);
    expect(historyTypes('stages', true)).toEqual([
      ...PROBATION_HISTORY_TYPES,
      ...POLYGRAPH_HISTORY_TYPES,
      ...OFFER_HISTORY_TYPES,
      'application.created',
      'application.stage_changed',
      'application.force_moved',
      'application.tl_accepted',
      'application.team_lead_changed',
      'application.vacancy_changed',
      'application.handed_over',
      'application.handover_revoked',
      'application.reactivated',
      'interview.scheduled',
      'interview.completed',
      'interview.updated',
      'interview.result_recorded',
      'interview.reschedule_requested',
      'interview.reschedule_answered',
      'interview.reschedule_escalated',
      'interview.no_show',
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
    expect(historyTypes('comments', true)).toEqual(['comment.added']);
    expect(historyTypes('comments', false)).toEqual(['comment.added']);
    expect(historyTypes('all', false)).toContain('comment.added');
    expect(HISTORY_EVENT_TYPES).not.toContain('comment.edited');
    expect(HISTORY_EVENT_TYPES).not.toContain('comment.deleted');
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
      'application.force_moved': { from: 'NEW', to: 'POLYGRAPH' },
      'interview.scheduled': { kind: 'SCREENING' },
      'interview.completed': { kind: 'SCREENING' },
      'interview.result_recorded': { result: 'PASS', onBehalf: false },
      'interview.no_show': { who: 'TL' },
      'application.tl_accepted': { onBehalf: false },
      'application.team_lead_changed': { from: null, to: null },
      'application.vacancy_changed': { from: 'V-0001', to: null },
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

  it('the stage-change via list is the one the event registry writes', () => {
    expect([...STAGE_CHANGE_VIA]).toEqual([...SERVER_VIA]);
  });

  it('a stage change keeps via, onBehalf and window and drops unknown keys', () => {
    const parsed = candidateHistoryEventSchema.parse({
      id: '1',
      occurredAt: '2026-11-14T09:00:00.000Z',
      actor: null,
      applicationId: null,
      type: 'application.stage_changed',
      data: {
        from: 'SUBMITTED_TO_TL',
        to: 'REJECTED',
        via: 'TL_DECLINE',
        onBehalf: true,
        window: '5S',
        comment: 'private',
      },
    });
    expect(parsed).toMatchObject({
      data: { via: 'TL_DECLINE', onBehalf: true, window: '5S' },
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('a comment row drops every payload field', () => {
    const parsed = candidateHistoryEventSchema.parse({
      id: '1',
      occurredAt: '2026-11-14T09:00:00.000Z',
      actor: null,
      applicationId: null,
      type: 'comment.added',
      data: { commentId: 'c', recipientUserIds: ['u'] },
      payload: { recipientUserIds: ['u'] },
    });
    expect(Object.keys(parsed).sort()).toEqual([
      'actor',
      'applicationId',
      'id',
      'occurredAt',
      'type',
    ]);
  });

  it('rejects an unknown via or window', () => {
    for (const data of [
      { from: 'NEW', to: 'IN_WORK', via: 'OTHER' },
      { from: 'NEW', to: 'IN_WORK', window: '1D' },
    ])
      expect(
        candidateHistoryEventSchema.safeParse({
          id: '1',
          occurredAt: '2026-11-14T09:00:00.000Z',
          actor: null,
          applicationId: null,
          type: 'application.stage_changed',
          data,
        }).success,
      ).toBe(false);
  });
});
