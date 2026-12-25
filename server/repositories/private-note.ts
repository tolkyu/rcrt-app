import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { PRIVATE_NOTE_MAX_PER_AUTHOR } from '../../lib/comment-options';
import type { privateNoteScopes } from '../authz/private-note-scope';
import type { DbExecutor } from '../db';
import { candidate, privateNote } from '../db/schema';

type PrivateNoteScopes = ReturnType<typeof privateNoteScopes>;

const noteColumns = {
  id: privateNote.id,
  body: sql<string>`${privateNote.body}`,
  version: privateNote.version,
  createdAt: privateNote.createdAt,
  updatedAt: privateNote.updatedAt,
};

export function listNoteRows(
  db: DbExecutor,
  scopes: PrivateNoteScopes,
  candidateId: string,
) {
  return db
    .select(noteColumns)
    .from(privateNote)
    .where(and(eq(privateNote.candidateId, candidateId), scopes.note))
    .orderBy(desc(privateNote.createdAt), desc(privateNote.id))
    .limit(PRIVATE_NOTE_MAX_PER_AUTHOR);
}

export async function findOwnNote(
  db: DbExecutor,
  scopes: PrivateNoteScopes,
  noteId: string,
) {
  const [row] = await db
    .select({
      ...noteColumns,
      candidateId: privateNote.candidateId,
      deletedAt: privateNote.deletedAt,
    })
    .from(privateNote)
    .where(and(eq(privateNote.id, noteId), scopes.own))
    .limit(1);
  return row ?? null;
}

export type NoteRow = Omit<
  NonNullable<Awaited<ReturnType<typeof findOwnNote>>>,
  'candidateId' | 'deletedAt'
>;

export async function isNoteCandidateReadable(
  db: DbExecutor,
  scopes: PrivateNoteScopes,
  candidateId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.candidate))
    .limit(1);
  return rows.length === 1;
}

export async function lockNoteCandidate(
  db: DbExecutor,
  candidateId: string,
): Promise<void> {
  await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
    .for('share');
}

export async function lockAndCountNotes(
  db: DbExecutor,
  scopes: PrivateNoteScopes,
  owner: { readonly authorId: string; readonly candidateId: string },
): Promise<number> {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`private_note:${owner.authorId}:${owner.candidateId}`}, 0))`,
  );
  const [row] = await db
    .select({ total: count() })
    .from(privateNote)
    .where(and(eq(privateNote.candidateId, owner.candidateId), scopes.note));
  return row!.total;
}

export async function insertNote(
  db: DbExecutor,
  values: {
    readonly id: string;
    readonly candidateId: string;
    readonly authorId: string;
    readonly body: string;
    readonly now: Date;
  },
): Promise<NoteRow> {
  const { now, ...note } = values;
  const [row] = await db
    .insert(privateNote)
    .values({ ...note, createdAt: now, updatedAt: now })
    .returning(noteColumns);
  return row!;
}

export async function updateNote(
  db: DbExecutor,
  scopes: PrivateNoteScopes,
  change: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly now: Date;
  } & ({ readonly body: string } | { readonly deletedAt: Date }),
): Promise<NoteRow | null> {
  const [row] = await db
    .update(privateNote)
    .set({
      ...('body' in change
        ? { body: change.body }
        : { deletedAt: change.deletedAt }),
      version: sql`${privateNote.version} + 1`,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(privateNote.id, change.id),
        eq(privateNote.version, change.expectedVersion),
        scopes.own,
        isNull(privateNote.deletedAt),
      ),
    )
    .returning(noteColumns);
  return row ?? null;
}

export async function movePrivateNotes(
  db: DbExecutor,
  fromId: string,
  toId: string,
): Promise<void> {
  await db
    .update(privateNote)
    .set({ candidateId: toId })
    .where(eq(privateNote.candidateId, fromId));
}
