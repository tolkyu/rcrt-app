import {
  openCommentCursor,
  sealCommentCursor,
} from '../../../server/security/candidate-cursor';
import { describe, expect, it } from 'vitest';
import { COMMENT_BODY_MAX, PRIVATE_NOTE_BODY_MAX } from '@/lib/comment-options';
import { AUDIT_ACTION_GROUPS } from '@/lib/audit-constants';
import { reasonLength } from '@/lib/reason-length';
import {
  createCommentSchema,
  deleteVersionSchema,
  mentionableQuerySchema,
  updateCommentSchema,
} from '@/lib/schemas/comment';
import {
  createPrivateNoteSchema,
  updatePrivateNoteSchema,
} from '@/lib/schemas/private-note';
import messages from '@/messages/uk.json';
import { writeAudit } from '@/server/audit';
import { EVENT_PAYLOADS } from '@/server/events';

const ID = '0198c5a0-0000-7000-8000-000000000001';

describe('comment and private note contract [CAND-04, CAND-07, ADR-027]', () => {
  it.each([
    [createCommentSchema, COMMENT_BODY_MAX],
    [createPrivateNoteSchema, PRIVATE_NOTE_BODY_MAX],
  ])('counts the body as the client counter does', (schema, max) => {
    for (const body of [
      'ї'.repeat(max),
      '😀'.repeat(max),
      `  a\r\n\r\n   b${'c'.repeat(max - 4)}  `,
    ]) {
      expect(reasonLength(body)).toBeLessThanOrEqual(max);
      expect(schema.safeParse({ body }).success).toBe(true);
    }
    for (const body of ['', ' \n\t ', 'a'.repeat(max + 1), 'a\u200Bb'])
      expect(schema.safeParse({ body }).success).toBe(false);
  });

  it('counts a repeated mention once and refuses unknown fields', () => {
    expect(
      createCommentSchema.parse({
        body: 'Текст',
        mentionIds: [ID, ID.toUpperCase()],
      }).mentionIds,
    ).toEqual([ID]);
    expect(
      createCommentSchema.safeParse({ body: 'Текст', authorId: ID }).success,
    ).toBe(false);
    expect(updateCommentSchema.safeParse({ body: 'Текст' }).success).toBe(
      false,
    );
    expect(updatePrivateNoteSchema.safeParse({ body: 'Текст' }).success).toBe(
      false,
    );
    expect(deleteVersionSchema.parse({ expectedVersion: '2' })).toEqual({
      expectedVersion: 2,
    });
    expect(
      mentionableQuerySchema.safeParse({ q: 'a'.repeat(101) }).success,
    ).toBe(false);
  });

  it('keeps the event payloads to ids', () => {
    for (const type of ['comment.added', 'comment.edited'] as const) {
      expect(
        EVENT_PAYLOADS[type].parse({
          commentId: ID,
          recipientUserIds: [ID],
        }),
      ).toEqual({ commentId: ID, recipientUserIds: [ID] });
      expect(
        EVENT_PAYLOADS[type].safeParse({ commentId: ID, body: 'x' }).success,
      ).toBe(false);
    }
    expect(
      EVENT_PAYLOADS['comment.deleted'].safeParse({
        commentId: ID,
        recipientUserIds: [ID],
      }).success,
    ).toBe(false);
  });

  it('labels every audit action and ties it to the candidate', async () => {
    const actions = [
      ...AUDIT_ACTION_GROUPS.comments,
      ...AUDIT_ACTION_GROUPS.privateNotes,
    ];
    const labels = messages.settings.audit.actions;
    for (const action of actions) {
      const [entity, verb] = action.split('.') as [
        'comment' | 'private_note',
        'added',
      ];
      expect(labels[entity][verb]).toBeTruthy();
      await expect(
        writeAudit(undefined as never, undefined as never, {
          action,
          entityType: entity,
          entityId: ID,
        }),
      ).rejects.toThrow('candidateId is required');
    }
  });
});

describe('comment cursor [CAND-04, ADR-027 §9]', () => {
  const secret = 'unit-comment-cursor-secret-0123456789';
  const position = {
    createdAt: new Date('2026-11-16T08:00:00.123Z'),
    id: '7b9c6f0e-3d1a-4c55-9a43-2d0f1f6a9b21',
  };
  const other = '11111111-1111-4111-8111-111111111111';

  it('round-trips only for the application it was sealed for', () => {
    const token = sealCommentCursor(position, position.id, secret);
    expect(openCommentCursor(token, position.id, secret)).toEqual(position);
    expect(openCommentCursor(token, other, secret)).toBeNull();
    expect(openCommentCursor(`${token}x`, position.id, secret)).toBeNull();
  });
});
