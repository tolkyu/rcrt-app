import { randomUUID } from 'node:crypto';
import { safeFilename, fileStorageKey } from '../../lib/file-content';
import {
  PHOTO_CACHE_SECONDS,
  PHOTO_MAX_BYTES,
  PHOTO_SNIFF_BYTES,
  PHOTO_TYPES,
  photoFormatOfFilename,
  photoFormatOfMime,
  sniffPhoto,
} from '../../lib/photo-content';
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import {
  FILE_INTENT_RATE_LIMIT,
  PHOTO_URL_RATE_LIMIT,
  type PhotoIntentInput,
  type PhotoRemoveQuery,
} from '../../lib/schemas/candidate-file';
import { writeAudit } from '../audit';
import { hasAnyGrant } from '../authz/can';
import {
  candidateReadWhere,
  candidateUpdateWhere,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { appendEvent, emitCandidateChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { reencodePhoto } from '../integrations/image';
import { PHOTO_BUCKET, type FileStorage } from '../integrations/storage';
import {
  findOwnUpload,
  findUploadTarget,
  markFileRejected,
} from '../repositories/candidate-file';
import {
  candidatePhotoIs,
  findReadablePhoto,
  insertPendingPhoto,
  insertReadyPhoto,
  lockCandidateForPhoto,
  retireFile,
  setCandidatePhoto,
} from '../repositories/candidate-photo';
import { consumeRateLimit } from '../security/rate-limit';
import { readCandidateCard } from './candidate-card';
import { consumeCandidateWriteLimit } from './shared/candidate-write';

const URL_TTL_SECONDS = 60;

export interface PendingPhoto {
  readonly id: string;
  readonly candidateId: string;
  readonly storageKey: string;
  readonly mimeType: string;
  readonly size: bigint;
  readonly expectedVersion: number | null;
}

const editScopes = (ctx: RequestContext) => ({
  read: candidateReadWhere(ctx.auth),
  upload: candidateUpdateWhere(ctx.auth),
});

async function authorizeEdit(
  ctx: RequestContext,
  db: RequestContext['db'],
  candidateId: string,
) {
  const target = await findUploadTarget(db, editScopes(ctx), candidateId);
  if (!target) throw new NotFoundError();
  if (!target.canUpload) throw new ForbiddenError();
  return target;
}

export async function createPhotoIntent(
  ctx: RequestContext,
  body: PhotoIntentInput,
  storage: FileStorage,
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.update')) throw new ForbiddenError();
  const filename = safeFilename(body.filename);
  const named = filename ? photoFormatOfFilename(filename) : null;
  const errors = [
    ...(named ? [] : [{ path: 'body.filename', code: 'type_not_allowed' }]),
    ...(named && body.mime !== PHOTO_TYPES[named].mime
      ? [{ path: 'body.mime', code: 'mime_mismatch' }]
      : []),
    ...(body.size > PHOTO_MAX_BYTES
      ? [{ path: 'body.size', code: 'too_large' }]
      : []),
  ];
  if (errors.length > 0 || !named) throw new ValidationError(errors);
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'file:intent:user',
        value: ctx.auth.userId,
        limit: FILE_INTENT_RATE_LIMIT.perUser,
      },
    ],
    FILE_INTENT_RATE_LIMIT.windowSeconds,
  );
  const target = await authorizeEdit(ctx, ctx.db, body.entityId);
  if (target.version !== body.expectedVersion)
    throw new ConflictError('STALE_STATE');
  const fileId = randomUUID();
  const contentType = PHOTO_TYPES[named].mime;
  await insertPendingPhoto(ctx.db, {
    id: fileId,
    verticalId: target.verticalId,
    candidateId: target.id,
    mimeType: contentType,
    size: body.size,
    uploadedBy: ctx.auth.userId,
    expectedVersion: body.expectedVersion,
  });
  const uploadUrl = await storage.createUploadUrl(
    PHOTO_BUCKET,
    fileStorageKey(target.verticalId, fileId),
  );
  return { fileId, uploadUrl, contentType };
}

type Refusal = 'content_mismatch' | 'image_invalid' | 'too_large';

async function refuseUpload(
  ctx: RequestContext,
  file: PendingPhoto,
  candidateId: string,
  reason: Refusal | 'stale_version',
  storage: FileStorage,
): Promise<never> {
  await ctx.db.transaction(async (tx) => {
    if (!(await markFileRejected(tx, file.id)))
      throw new ConflictError('FILE_NOT_PENDING');
    await storage.remove(PHOTO_BUCKET, file.storageKey);
    await writeAudit(tx, ctx, {
      action: 'candidate.file_rejected',
      entityType: 'file_object',
      entityId: file.id,
      candidateId,
      details: { reason },
    });
  });
  if (reason === 'stale_version') throw new ConflictError('STALE_STATE');
  throw new ValidationError(
    [{ path: 'file', code: reason }],
    'FILE_CONTENT_MISMATCH',
  );
}

class StaleUpload extends Error {}

const mayBeLive = (ctx: RequestContext, candidateId: string, fileId: string) =>
  candidatePhotoIs(ctx.db, candidateId, fileId).catch(() => true);

export async function completePhoto(
  ctx: RequestContext,
  file: PendingPhoto,
  storage: FileStorage,
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.update')) throw new ForbiddenError();
  const target = await authorizeEdit(ctx, ctx.db, file.candidateId);
  const declared = photoFormatOfMime(file.mimeType);
  const stored = await storage.stat(PHOTO_BUCKET, file.storageKey);
  if (!stored || !declared) throw new ConflictError('UPLOAD_MISSING');
  const refuse = (reason: Refusal | 'stale_version') =>
    refuseUpload(ctx, file, target.id, reason, storage);
  if (target.version !== file.expectedVersion) return refuse('stale_version');
  if (
    stored.size < 1 ||
    stored.size > PHOTO_MAX_BYTES ||
    stored.size !== Number(file.size)
  )
    return refuse('content_mismatch');
  const original = await storage.download(
    PHOTO_BUCKET,
    file.storageKey,
    PHOTO_MAX_BYTES,
  );
  if (
    !original ||
    sniffPhoto(original.subarray(0, PHOTO_SNIFF_BYTES)) !== declared
  )
    return refuse('content_mismatch');
  const clean = await reencodePhoto(original, declared);
  if (!clean) return refuse('image_invalid');
  if (clean.bytes.length > PHOTO_MAX_BYTES) return refuse('too_large');

  const cleanId = randomUUID();
  let cleanKey: string | null = null;
  let committed = false;
  try {
    const result = await ctx.db.transaction(async (tx) => {
      const row = await lockCandidateForPhoto(tx, target.id, {
        read: candidateReadWhere(ctx.auth),
        edit: candidateUpdateWhere(ctx.auth),
      });
      if (!row) throw new NotFoundError();
      if (!row.canEdit) throw new ForbiddenError();
      const locked = await findOwnUpload(tx, file.id, ctx.auth.userId, true);
      if (locked?.status !== 'PENDING')
        throw new ConflictError('FILE_NOT_PENDING');
      if (row.version !== file.expectedVersion) throw new StaleUpload();
      const now = ctx.clock.now();
      cleanKey = fileStorageKey(row.verticalId, cleanId);
      await insertReadyPhoto(tx, {
        id: cleanId,
        verticalId: row.verticalId,
        candidateId: row.id,
        mimeType: clean.mime,
        size: clean.bytes.length,
        uploadedBy: ctx.auth.userId,
        now,
      });
      await storage.upload(PHOTO_BUCKET, cleanKey, clean.bytes, {
        contentType: clean.mime,
        cacheSeconds: PHOTO_CACHE_SECONDS,
      });
      if (row.photoFileId) await retireFile(tx, row.photoFileId, now);
      await retireFile(tx, file.id, now);
      if (!(await setCandidatePhoto(tx, row.id, row.version, cleanId, now)))
        throw new ConflictError('STALE_STATE');
      await appendEvent(tx, ctx, {
        type: 'candidate.photo_set',
        subjectType: 'file_object',
        subjectId: cleanId,
        verticalId: row.verticalId,
        candidateId: row.id,
        payload: {},
      });
      await writeAudit(tx, ctx, {
        action: 'candidate.photo_set',
        entityType: 'file_object',
        entityId: cleanId,
        candidateId: row.id,
        details: {
          sizeBytes: clean.bytes.length,
          replaced: row.photoFileId !== null,
        },
      });
      await emitCandidateChange(
        tx,
        ctx,
        row.id,
        row.verticalId,
        'files_changed',
      );
      return {
        fileId: cleanId,
        kind: 'PHOTO' as const,
        candidateVersion: row.version + 1,
      };
    });
    committed = true;
    return result;
  } catch (error) {
    if (error instanceof StaleUpload) return refuse('stale_version');
    throw error;
  } finally {
    if (!committed && cleanKey && !(await mayBeLive(ctx, target.id, cleanId)))
      await storage.remove(PHOTO_BUCKET, cleanKey).catch(() => undefined);
  }
}

async function firstDenial(ctx: RequestContext): Promise<boolean> {
  try {
    await consumeRateLimit(
      ctx.db,
      ctx.clock.now(),
      rateLimitSecret(),
      [
        {
          namespace: 'file:url:photo:denied',
          value: ctx.auth.userId,
          limit: 1,
        },
      ],
      PHOTO_URL_RATE_LIMIT.windowSeconds,
    );
    return true;
  } catch (error) {
    if (error instanceof RateLimitedError) return false;
    throw error;
  }
}

export async function issuePhotoUrl(
  ctx: RequestContext,
  fileId: string,
  storage: FileStorage,
) {
  const now = ctx.clock.now();
  try {
    await consumeRateLimit(
      ctx.db,
      now,
      rateLimitSecret(),
      [
        {
          namespace: 'file:url:photo:user',
          value: ctx.auth.userId,
          limit: PHOTO_URL_RATE_LIMIT.perUser,
        },
      ],
      PHOTO_URL_RATE_LIMIT.windowSeconds,
    );
  } catch (error) {
    if (error instanceof RateLimitedError && (await firstDenial(ctx)))
      await writeAudit(ctx.db, ctx, {
        action: 'candidate.photo_url_limited',
        result: 'DENIED',
        details: { limit: PHOTO_URL_RATE_LIMIT.perUser },
      });
    throw error;
  }
  const file = await findReadablePhoto(
    ctx.db,
    candidateReadWhere(ctx.auth),
    fileId,
  );
  if (!file) throw new NotFoundError();
  const url = await storage.createReadUrl(
    PHOTO_BUCKET,
    file.storageKey,
    URL_TTL_SECONDS,
    undefined,
  );
  return {
    url,
    expiresAt: new Date(now.getTime() + URL_TTL_SECONDS * 1000).toISOString(),
    disposition: 'inline' as const,
    scanned: false as const,
  };
}

export async function removeCandidatePhoto(
  ctx: RequestContext,
  rawId: string,
  query: PhotoRemoveQuery,
): Promise<CandidateCard> {
  if (!hasAnyGrant(ctx.auth, 'candidate.update')) throw new ForbiddenError();
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const row = await lockCandidateForPhoto(tx, id, {
      read: candidateReadWhere(ctx.auth),
      edit: candidateUpdateWhere(ctx.auth),
    });
    if (!row) throw new NotFoundError();
    if (!row.canEdit) throw new ForbiddenError();
    if (row.version !== query.expectedVersion)
      throw new ConflictError('STALE_STATE');
    if (!row.photoFileId) throw new ConflictError('PHOTO_NOT_SET');
    if (!(await setCandidatePhoto(tx, id, row.version, null, now)))
      throw new ConflictError('STALE_STATE');
    await retireFile(tx, row.photoFileId, now);
    await appendEvent(tx, ctx, {
      type: 'candidate.photo_removed',
      subjectType: 'file_object',
      subjectId: row.photoFileId,
      verticalId: row.verticalId,
      candidateId: id,
      payload: {},
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.photo_removed',
      entityType: 'file_object',
      entityId: row.photoFileId,
      candidateId: id,
    });
    await emitCandidateChange(tx, ctx, id, row.verticalId, 'files_changed');
    return readCandidateCard(ctx, tx, id);
  });
}
