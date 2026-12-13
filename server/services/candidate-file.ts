import { randomUUID } from 'node:crypto';
import {
  CV_MAX_BYTES,
  CV_TYPES,
  cvExtension,
  cvStorageKey,
  downloadFilename,
  judgeDocxDirectory,
  locateZipDirectory,
  safeFilename,
  sniffCv,
  zipTailRange,
  type CvExtension,
} from '../../lib/file-content';
import {
  FILE_COMPLETE_RATE_LIMIT,
  FILE_INTENT_RATE_LIMIT,
  FILE_URL_RATE_LIMIT,
  type FileUrlQuery,
  type UploadIntentInput,
} from '../../lib/schemas/candidate-file';
import { writeAudit } from '../audit';
import { hasAnyGrant } from '../authz/can';
import { candidateFileScopes } from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { CV_BUCKET, type FileStorage } from '../integrations/storage';
import {
  appendCvVersion,
  findOwnUpload,
  findReadableCv,
  findUploadTarget,
  insertPendingCv,
  markFileReady,
  markFileRejected,
} from '../repositories/candidate-file';
import { findFileBucket } from '../repositories/candidate-photo';
import { consumeRateLimit } from '../security/rate-limit';
import {
  completePhoto,
  createPhotoIntent,
  issuePhotoUrl,
} from './candidate-photo';

const URL_TTL_SECONDS = 60;
const SNIFF_BYTES = 8;

async function authorizeUpload(
  ctx: RequestContext,
  db: DbExecutor,
  candidateId: string,
  lock = false,
) {
  const target = await findUploadTarget(
    db,
    candidateFileScopes(ctx.auth),
    candidateId,
    lock,
  );
  if (!target) throw new NotFoundError();
  if (!target.canUpload) throw new ForbiddenError();
  return target;
}

export async function createUploadIntent(
  ctx: RequestContext,
  body: UploadIntentInput,
  storage: FileStorage,
) {
  if (body.purpose === 'photo') return createPhotoIntent(ctx, body, storage);
  if (!hasAnyGrant(ctx.auth, 'candidate.file.upload'))
    throw new ForbiddenError();
  const filename = safeFilename(body.filename);
  const extension = cvExtension(filename);
  const errors = [
    ...(extension && filename
      ? []
      : [{ path: 'body.filename', code: 'type_not_allowed' }]),
    ...(extension && body.mime !== CV_TYPES[extension].mime
      ? [{ path: 'body.mime', code: 'mime_mismatch' }]
      : []),
    ...(body.size > CV_MAX_BYTES
      ? [{ path: 'body.size', code: 'too_large' }]
      : []),
  ];
  if (errors.length > 0 || !extension) throw new ValidationError(errors);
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
  const target = await authorizeUpload(ctx, ctx.db, body.entityId);
  const fileId = randomUUID();
  const contentType = CV_TYPES[extension].mime;
  await insertPendingCv(ctx.db, {
    id: fileId,
    verticalId: target.verticalId,
    candidateId: target.id,
    filename,
    mimeType: contentType,
    size: body.size,
    uploadedBy: ctx.auth.userId,
  });
  const uploadUrl = await storage.createUploadUrl(
    CV_BUCKET,
    cvStorageKey(target.verticalId, fileId),
  );
  return { fileId, uploadUrl, contentType };
}

type Verdict = 'OK' | 'MISMATCH' | 'MACRO';

async function inspectContent(
  storage: FileStorage,
  key: string,
  size: number,
  extension: CvExtension,
): Promise<Verdict> {
  const head = await storage.readRange(CV_BUCKET, key, 0, SNIFF_BYTES - 1);
  if (!head || sniffCv(head) !== extension) return 'MISMATCH';
  if (extension !== 'docx') return 'OK';
  const range = zipTailRange(size);
  const tail = await storage.readRange(CV_BUCKET, key, range.start, range.end);
  const location = tail && locateZipDirectory(tail, range.start, size);
  if (!location) return 'MISMATCH';
  const directory = await storage.readRange(
    CV_BUCKET,
    key,
    location.offset,
    location.offset + location.bytes - 1,
  );
  const verdict = directory
    ? judgeDocxDirectory(directory, location.entries)
    : 'INVALID';
  return verdict === 'OK' ? 'OK' : verdict === 'MACRO' ? 'MACRO' : 'MISMATCH';
}

export async function completeUpload(
  ctx: RequestContext,
  fileId: string,
  storage: FileStorage,
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.file.upload'))
    throw new ForbiddenError();
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'file:complete:user',
        value: ctx.auth.userId,
        limit: FILE_COMPLETE_RATE_LIMIT.perUser,
      },
    ],
    FILE_COMPLETE_RATE_LIMIT.windowSeconds,
  );
  const file = await findOwnUpload(ctx.db, fileId, ctx.auth.userId);
  if (!file) throw new NotFoundError();
  if (file.status !== 'PENDING') throw new ConflictError('FILE_NOT_PENDING');
  if (file.bucket === 'photo') return completePhoto(ctx, file, storage);
  const target = await authorizeUpload(ctx, ctx.db, file.candidateId);
  const extension = cvExtension(file.filename ?? '');
  if (!extension) throw new NotFoundError();
  const stored = await storage.stat(CV_BUCKET, file.storageKey);
  if (!stored) throw new ConflictError('UPLOAD_MISSING');
  const verdict =
    stored.size < 1 ||
    stored.size > CV_MAX_BYTES ||
    stored.size !== Number(file.size)
      ? 'MISMATCH'
      : await inspectContent(storage, file.storageKey, stored.size, extension);
  if (verdict !== 'OK') {
    await ctx.db.transaction(async (tx) => {
      if (!(await markFileRejected(tx, file.id)))
        throw new ConflictError('FILE_NOT_PENDING');
      await storage.remove(CV_BUCKET, file.storageKey);
      await writeAudit(tx, ctx, {
        action: 'candidate.file_rejected',
        entityType: 'file_object',
        entityId: file.id,
        candidateId: target.id,
        details: {
          reason: verdict === 'MACRO' ? 'macro_enabled' : 'content_mismatch',
        },
      });
    });
    throw new ValidationError(
      [
        {
          path: 'file',
          code: verdict === 'MACRO' ? 'macro_enabled' : 'content_mismatch',
        },
      ],
      'FILE_CONTENT_MISMATCH',
    );
  }
  return ctx.db.transaction(async (tx) => {
    const current = await authorizeUpload(ctx, tx, target.id, true);
    const locked = await findOwnUpload(tx, file.id, ctx.auth.userId, true);
    if (!locked || locked.candidateId !== current.id) throw new NotFoundError();
    if (locked.status !== 'PENDING')
      throw new ConflictError('FILE_NOT_PENDING');
    const now = ctx.clock.now();
    await markFileReady(tx, file.id, stored, now);
    const version = await appendCvVersion(tx, {
      candidateId: current.id,
      fileObjectId: file.id,
      createdBy: ctx.auth.userId,
      createdAt: now,
    });
    await appendEvent(tx, ctx, {
      type: 'candidate.file_uploaded',
      subjectType: 'file_object',
      subjectId: file.id,
      verticalId: current.verticalId,
      candidateId: current.id,
      payload: { kind: 'CV', version },
      pii: { filename: file.filename },
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.file_uploaded',
      entityType: 'file_object',
      entityId: file.id,
      candidateId: current.id,
      details: { kind: 'CV', version, extension, sizeBytes: stored.size },
    });
    return {
      fileId: file.id,
      kind: 'CV' as const,
      version,
      previewable: CV_TYPES[extension].inline,
    };
  });
}

export async function issueFileUrl(
  ctx: RequestContext,
  fileId: string,
  query: FileUrlQuery,
  storage: FileStorage,
) {
  if ((await findFileBucket(ctx.db, fileId)) === 'photo')
    return issuePhotoUrl(ctx, fileId, storage);
  const now = ctx.clock.now();
  await consumeRateLimit(
    ctx.db,
    now,
    rateLimitSecret(),
    [
      {
        namespace: 'file:url:user',
        value: ctx.auth.userId,
        limit: FILE_URL_RATE_LIMIT.perUser,
      },
    ],
    FILE_URL_RATE_LIMIT.windowSeconds,
  );
  const file = await findReadableCv(
    ctx.db,
    candidateFileScopes(ctx.auth),
    fileId,
  );
  if (!file) throw new NotFoundError();
  const extension = cvExtension(file.filename ?? '');
  if (!extension) throw new NotFoundError();
  const stored = await storage.stat(CV_BUCKET, file.storageKey);
  if (!stored || stored.size !== Number(file.size) || stored.etag !== file.etag)
    throw new ConflictError('FILE_CHANGED');
  const disposition: FileUrlQuery['disposition'] =
    query.disposition === 'inline' &&
    CV_TYPES[extension].inline &&
    stored.contentType === CV_TYPES.pdf.mime
      ? 'inline'
      : 'attachment';
  const url = await storage.createReadUrl(
    CV_BUCKET,
    file.storageKey,
    URL_TTL_SECONDS,
    disposition === 'inline'
      ? undefined
      : downloadFilename(file.filename ?? '') ||
          `cv-${file.version}.${extension}`,
  );
  await writeAudit(ctx.db, ctx, {
    action: 'candidate.file_url_issued',
    entityType: 'file_object',
    entityId: file.id,
    candidateId: file.candidateId,
    details: { kind: 'CV', version: file.version, disposition },
  });
  return {
    url,
    expiresAt: new Date(now.getTime() + URL_TTL_SECONDS * 1000).toISOString(),
    disposition,
    scanned: false as const,
  };
}
