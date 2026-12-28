import { describe, expect, it } from 'vitest';
import ukMessages from '@/messages/uk.json';
import { createTranslator } from 'next-intl';
import { describeHistoryEvent } from '@/lib/candidate-history-text';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';
import { stageEntries } from '@/server/domain/pipeline/stage-entries';
import { appendEvent, EVENT_PAYLOADS, type EventDraft } from '@/server/events';

const id = '00000000-0000-4000-8000-000000000001';
const schema = EVENT_PAYLOADS['application.force_moved'];

describe('application.force_moved', () => {
  it('accepts a pair of the matrix and refuses any other', () => {
    expect(schema.safeParse({ from: 'NEW', to: 'OFFER' }).success).toBe(true);
    for (const pair of [
      { from: 'NEW', to: 'IN_WORK' },
      { from: 'OFFER', to: 'PROBATION' },
      { from: 'PROBATION', to: 'OFFER' },
      { from: 'POLYGRAPH', to: 'TL_INTERVIEW' },
      { from: 'NEW', to: 'NEW' },
    ])
      expect(schema.safeParse(pair).success).toBe(false);
  });

  const draft: EventDraft<'application.force_moved'> = {
    type: 'application.force_moved',
    subjectType: 'application',
    subjectId: id,
    applicationId: id,
    payload: { from: 'NEW', to: 'OFFER' },
    pii: { comment: 'Причина' },
    forced: true,
  };
  const ctx = {
    auth: null,
    requestId: 'request',
    clock: { now: () => new Date(0) },
  };

  it.each<[string, Partial<typeof draft>]>([
    ['without the forced flag', { forced: false }],
    ['without a comment', { pii: null }],
    ['with another sensitivity', { sensitivity: 'SALARY' }],
  ])('is refused %s', async (_, patch) => {
    await expect(
      appendEvent({} as never, ctx as never, { ...draft, ...patch }),
    ).rejects.toThrow('application.force_moved is forced');
  });

  it('dates only the target stage on the stage bar', () => {
    const at = new Date('2026-11-05T09:00:00Z');
    expect(
      stageEntries({ stage: 'POLYGRAPH', reachedStage: 'POLYGRAPH' }, [
        {
          id: 1n,
          type: 'application.force_moved',
          occurredAt: at,
          to: 'POLYGRAPH',
          sourceType: null,
          actor: 'admin',
        },
      ]),
    ).toEqual([{ stage: 'POLYGRAPH', enteredAt: at, actor: 'admin' }]);
  });

  it('says where from and where to in the history', () => {
    const t = createTranslator({
      locale: 'uk',
      messages: ukMessages,
      namespace: 'candidates',
    });
    const event = candidateHistoryEventSchema.parse({
      id: '1',
      occurredAt: '2026-11-14T09:00:00.000Z',
      actor: null,
      applicationId: id,
      type: 'application.force_moved',
      data: { from: 'NEW', to: 'OFFER' },
      comment: 'Причина',
    });
    expect(describeHistoryEvent(event, t as never)).toMatch(
      /^Примусове переміщення: .+ → .+$/,
    );
  });
});
