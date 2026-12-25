import { randomUUID } from 'node:crypto';
import {
  COMMENT_ERRORS,
  PRIVATE_NOTE_MAX_PER_AUTHOR,
} from '../../lib/comment-options';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type {
  CreatePrivateNoteInput,
  PrivateNoteDto,
  PrivateNoteList,
  UpdatePrivateNoteInput,
} from '../../lib/schemas/private-note';
import { writeAudit } from '../audit';
import { requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import { privateNoteScopes } from '../authz/private-note-scope';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { ConflictError, NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  findOwnNote,
  insertNote,
  isNoteCandidateReadable,
  listNoteRows,
  lockAndCountNotes,
  lockNoteCandidate,
  updateNote,
  type NoteRow,
} from '../repositories/private-note';
import { requestHash } from '../security/idempotency';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

type NoteAction = 'added' | 'edited' | 'deleted';
type OwnNote = NonNullable<Awaited<ReturnType<typeof findOwnNote>>>;

const toNoteDto = (row: NoteRow): PrivateNoteDto => ({
  id: row.id,
  body: row.body,
  version: row.version,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

async function requireCandidate(
  db: DbExecutor,
  auth: AuthContext,
  candidateId: string,
): Promise<void> {
  const scopes = privateNoteScopes(auth);
  if (!(await isNoteCandidateReadable(db, scopes, candidateId)))
    throw new NotFoundError();
}

async function requireOwnNote(
  db: DbExecutor,
  auth: AuthContext,
  noteId: string,
): Promise<OwnNote> {
  const row = await findOwnNote(db, privateNoteScopes(auth), noteId);
  if (!row) throw new NotFoundError();
  return row;
}

async function recordAudit(
  tx: DbExecutor,
  ctx: RequestContext,
  action: NoteAction,
  noteId: string,
  candidateId: string,
  now: Date,
): Promise<void> {
  await writeAudit(
    tx,
    { ...ctx, clock: { now: () => now } },
    {
      action: `private_note.${action}`,
      entityType: 'private_note',
      entityId: noteId,
      candidateId,
    },
  );
}

export async function listPrivateNotes(
  ctx: RequestContext,
  rawId: string,
): Promise<PrivateNoteList> {
  requirePermission(ctx.auth, 'candidate.read');
  const candidateId = uuidOf(rawId);
  if (!candidateId) throw new NotFoundError();
  const scopes = privateNoteScopes(ctx.auth);
  const [, rows] = await Promise.all([
    requireCandidate(ctx.db, ctx.auth, candidateId),
    listNoteRows(ctx.db, scopes, candidateId),
  ]);
  return { items: rows.map(toNoteDto) };
}

export async function createPrivateNote(
  ctx: RequestContext,
  rawId: string,
  input: CreatePrivateNoteInput,
  rawKey: string,
): Promise<PrivateNoteDto> {
  requirePermission(ctx.auth, 'candidate.read');
  const candidateId = uuidOf(rawId);
  if (!candidateId) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ candidateId, ...input });
  const requested = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, requested);

  return ctx.db.transaction(async (tx) => {
    const noteId = randomUUID();
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: 'private_note.create',
      key,
      requestHash: hash,
      resourceId: noteId,
      now: requested,
      expiredBefore: new Date(requested.getTime() - IDEMPOTENCY_TTL_MS),
    });
    const { auth } = await lockAuthors(ctx, tx, []);
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await requireOwnNote(tx, auth, claim.resourceId);
      await requireCandidate(tx, auth, stored.candidateId);
      if (stored.deletedAt) throw new ConflictError('STALE_STATE');
      return toNoteDto(stored);
    }
    await lockNoteCandidate(tx, candidateId);
    await requireCandidate(tx, auth, candidateId);
    const owner = { authorId: auth.userId, candidateId };
    const total = await lockAndCountNotes(tx, privateNoteScopes(auth), owner);
    if (total >= PRIVATE_NOTE_MAX_PER_AUTHOR)
      throw new ConflictError(COMMENT_ERRORS.noteLimit);
    const now = ctx.clock.now();
    const row = await insertNote(tx, {
      id: noteId,
      ...owner,
      body: input.body,
      now,
    });
    await recordAudit(tx, ctx, 'added', noteId, candidateId, now);
    return toNoteDto(row);
  });
}

async function changeNote(
  ctx: RequestContext,
  rawId: string,
  expectedVersion: number,
  change: { readonly body: string } | { readonly remove: true },
): Promise<PrivateNoteDto> {
  requirePermission(ctx.auth, 'candidate.read');
  const noteId = uuidOf(rawId);
  if (!noteId) throw new NotFoundError();
  await consumeCandidateWriteLimit(ctx, ctx.clock.now());

  return ctx.db.transaction(async (tx) => {
    const { auth } = await lockAuthors(ctx, tx, []);
    const seen = await requireOwnNote(tx, auth, noteId);
    await lockNoteCandidate(tx, seen.candidateId);
    const row = await requireOwnNote(tx, auth, noteId);
    await requireCandidate(tx, auth, row.candidateId);
    if (row.candidateId !== seen.candidateId)
      throw new ConflictError('STALE_STATE');
    if (row.deletedAt || row.version !== expectedVersion)
      throw new ConflictError('STALE_STATE');
    if ('body' in change && change.body === row.body) return toNoteDto(row);
    const now = ctx.clock.now();
    const updated = await updateNote(tx, privateNoteScopes(auth), {
      id: noteId,
      expectedVersion,
      now,
      ...('body' in change ? { body: change.body } : { deletedAt: now }),
    });
    if (!updated) throw new ConflictError('STALE_STATE');
    await recordAudit(
      tx,
      ctx,
      'body' in change ? 'edited' : 'deleted',
      noteId,
      row.candidateId,
      now,
    );
    return toNoteDto(updated);
  });
}

export const updatePrivateNote = (
  ctx: RequestContext,
  noteId: string,
  input: UpdatePrivateNoteInput,
): Promise<PrivateNoteDto> =>
  changeNote(ctx, noteId, input.expectedVersion, { body: input.body });

export const deletePrivateNote = (
  ctx: RequestContext,
  noteId: string,
  expectedVersion: number,
): Promise<PrivateNoteDto> =>
  changeNote(ctx, noteId, expectedVersion, { remove: true });
