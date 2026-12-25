import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../schema';
import { demoId, kyiv } from './index';

type Tx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]
>[0];

interface SeedComment {
  key: string;
  candidate: string;
  application: number;
  author: string;
  at: Date;
  body: string;
  mentions?: readonly string[];
  edited?: { at: Date; body: string };
  deleted?: { at: Date; by: string };
}

const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const VASYL = 'vasyl.tl@demo';

export const DEMO_COMMENTS: readonly SeedComment[] = [
  {
    key: 'andrii-first-call',
    candidate: 'andrii-melnyk',
    application: 0,
    author: REC1,
    at: kyiv('2026-11-11T11:30:00'),
    body: '@Олена Мельник, провела перший дзвінок. Досвід із Facebook підтверджує, чекаю на кейси.',
    mentions: [HEAD],
  },
  {
    key: 'andrii-head-reply',
    candidate: 'andrii-melnyk',
    application: 0,
    author: HEAD,
    at: kyiv('2026-11-11T15:05:00'),
    body: 'Добре. Перед передачею тімліду уточніть, які гео він вів самостійно.',
  },
  {
    key: 'anna-before-interview',
    candidate: 'anna-kravets',
    application: 0,
    author: REC2,
    at: kyiv('2026-11-12T14:20:00'),
    body: '@Василь Мороз, кандидатка готова до співбесіди. Кейси додані до картки.',
    mentions: [VASYL],
  },
  {
    key: 'anna-lead-reply',
    candidate: 'anna-kravets',
    application: 0,
    author: VASYL,
    at: kyiv('2026-11-12T16:45:00'),
    body: 'Подивився кейси. На співбесіді обговоримо тестування креативів.',
    edited: {
      at: kyiv('2026-11-12T17:02:00'),
      body: 'Подивився кейси. На співбесіді обговоримо тестування креативів і масштабування кампаній.',
    },
  },
  {
    key: 'roman-before-close',
    candidate: 'routed-chain',
    application: 0,
    author: REC1,
    at: kyiv('2026-11-09T12:10:00'),
    body: 'Сильна мотивація, але з великими бюджетами працював небагато.',
  },
  {
    key: 'roman-after-close',
    candidate: 'routed-chain',
    application: 0,
    author: REC1,
    at: kyiv('2026-11-11T09:30:00'),
    body: 'Кандидата передано на іншу вакансію цієї ж позиції.',
  },
  {
    key: 'maksym-duplicate',
    candidate: 'maksym-rudenko',
    application: 0,
    author: REC1,
    at: kyiv('2026-11-14T12:30:00'),
    body: 'Узгоджую дату виходу.',
    deleted: { at: kyiv('2026-11-14T12:32:00'), by: REC1 },
  },
  {
    key: 'maksym-offer',
    candidate: 'maksym-rudenko',
    application: 0,
    author: REC1,
    at: kyiv('2026-11-14T12:35:00'),
    body: 'Кандидат чекає на оффер. Відповідь обіцяв дати протягом двох днів.',
  },
];

export const DEMO_PRIVATE_NOTES = [
  {
    key: 'maksym-follow-up',
    candidate: 'maksym-rudenko',
    author: REC1,
    at: kyiv('2026-11-14T13:00:00'),
    body: 'Нагадати собі: у понеділок запитати, чи є запитання щодо умов.',
  },
] as const;

const demoCommentId = (key: string) => demoId(`comment:${key}`);

export async function seedDemoComments(
  tx: Tx,
  ids: {
    user: (email: string) => string;
    candidate: (key: string) => string;
    application: (key: string, index: number) => string;
  },
): Promise<void> {
  for (const c of DEMO_COMMENTS) {
    const id = demoCommentId(c.key);
    const applicationId = ids.application(c.candidate, c.application);
    const inserted = await tx
      .insert(schema.comment)
      .values({
        id,
        applicationId,
        authorId: ids.user(c.author),
        createdAt: c.at,
        version: c.edited || c.deleted ? 2 : 1,
        deletedAt: c.deleted?.at ?? null,
        deletedBy: c.deleted ? ids.user(c.deleted.by) : null,
      })
      .onConflictDoNothing()
      .returning({ id: schema.comment.id });
    if (!inserted.length) continue;
    await tx.insert(schema.commentRevision).values(
      [{ at: c.at, body: c.body }, ...(c.edited ? [c.edited] : [])].map(
        (revision, n) => ({
          commentId: id,
          revisionNo: n + 1,
          body: revision.body,
          writtenAt: revision.at,
        }),
      ),
    );
    if (c.mentions)
      await tx.insert(schema.commentMention).values(
        c.mentions.map((email) => ({
          commentId: id,
          userId: ids.user(email),
          addedAt: c.at,
        })),
      );
    const [target] = await tx
      .select({
        verticalId: schema.application.verticalId,
        vacancyId: schema.application.vacancyId,
        candidateId: schema.application.candidateId,
      })
      .from(schema.application)
      .where(eq(schema.application.id, applicationId));
    await tx.insert(schema.entityEvent).values({
      ...target!,
      applicationId,
      type: 'comment.added',
      subjectType: 'comment',
      subjectId: id,
      actorKind: 'USER',
      actorId: ids.user(c.author),
      occurredAt: c.at,
      payload: {
        v: 1,
        commentId: id,
        ...(c.mentions && { recipientUserIds: c.mentions.map(ids.user) }),
      },
    });
  }
  await tx
    .insert(schema.privateNote)
    .values(
      DEMO_PRIVATE_NOTES.map((n) => ({
        id: demoId(`private-note:${n.key}`),
        candidateId: ids.candidate(n.candidate),
        authorId: ids.user(n.author),
        body: n.body,
        createdAt: n.at,
        updatedAt: n.at,
      })),
    )
    .onConflictDoNothing();
}
