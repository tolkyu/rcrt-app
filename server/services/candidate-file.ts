import { randomUUID } from 'node:crypto';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  attachmentExtension,
  CV_MAX_BYTES,
  CV_TYPES,
  cvExtension,
  downloadFilename,
  fileStorageKey,
  judgeDocxDirectory,
  locateZipDirectory,
  safeFilename,
  sniffAttachment,
  sniffCv,
  zipTailRange,
  type AttachmentExtension,
} from '../../lib/file-content';
import {
  FILE_COMPLETE_RATE_LIMIT,
  FILE_INTENT_RATE_LIMIT,
  ATTACHMENT_LIMIT,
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
import { appendEvent, emitCandidateChange } from '../events';
import { uuidOf } from '../http/params';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  ATTACHMENT_BUCKET,
  CV_BUCKET,
  type FileStorage,
} from '../integrations/storage';
import {
  appendFileVersion,
  countLiveAttachments,
  findOwnUpload,
  findReadableFile,
  findFileForRemoval,
  findUploadTarget,
  insertPendingFile,
  lockCandidateFiles,
  markFileReady,
  markFileRejected,
  softRemoveAttachment,
  type CandidateFileBucket,
} from '../repositories/candidate-file';
import { findFileBucket } from '../repositories/candidate-photo';
import { findOwnResultUpload } from '../repositories/polygraph-file';
import { consumeRateLimit } from '../security/rate-limit';
import {
  completePhoto,
  createPhotoIntent,
  issuePhotoUrl,
} from './candidate-photo';
import {
  completePolygraphUpload,
  createPolygraphIntent,
} from './polygraph-file';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { getCandidateFiles } from './candidate-file-list';

const URL_TTL_SECONDS = 60;
const SNIFF_BYTES = 8;

const PROFILES = {
  cv: {
    storageBucket: CV_BUCKET,
    kind: 'CV',
    maxBytes: CV_MAX_BYTES,
    types: CV_TYPES,
    extensionOf: cvExtension,
    sniff: sniffCv,
  },
  attachment: {
    storageBucket: ATTACHMENT_BUCKET,
    kind: 'ATTACHMENT',
    maxBytes: ATTACHMENT_MAX_BYTES,
    types: ATTACHMENT_TYPES,
    extensionOf: attachmentExtension,
    sniff: sniffAttachment,
  },
} as const;

const mimeOf = (extension: AttachmentExtension) =>
  ATTACHMENT_TYPES[extension].mime;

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
  if (body.purpose === 'polygraph')
    return createPolygraphIntent(ctx, body, storage);
  if (!hasAnyGrant(ctx.auth, 'candidate.file.upload'))
    throw new ForbiddenError();
  const profile = PROFILES[body.purpose];
  const filename = safeFilename(body.filename);
  const extension = profile.extensionOf(filename);
  const errors = [
    ...(extension && filename
      ? []
      : [{ path: 'body.filename', code: 'type_not_allowed' }]),
    ...(extension && body.mime !== mimeOf(extension)
      ? [{ path: 'body.mime', code: 'mime_mismatch' }]
      : []),
    ...(body.size > profile.maxBytes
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
  if (
    body.purpose === 'attachment' &&
    (await countLiveAttachments(ctx.db, target.id)) >= ATTACHMENT_LIMIT
  )
    throw new ValidationError([
      { path: 'body.entityId', code: 'attachment_limit' },
    ]);
  const fileId = randomUUID();
  const contentType = mimeOf(extension);
  await insertPendingFile(ctx.db, {
    id: fileId,
    bucket: body.purpose,
    verticalId: target.verticalId,
    candidateId: target.id,
    filename,
    mimeType: contentType,
    size: body.size,
    uploadedBy: ctx.auth.userId,
  });
  const uploadUrl = await storage.createUploadUrl(
    profile.storageBucket,
    fileStorageKey(target.verticalId, fileId),
  );
  return { fileId, uploadUrl, contentType };
}

type Verdict = 'OK' | 'MISMATCH' | 'MACRO';

async function inspectContent(
  storage: FileStorage,
  bucket: CandidateFileBucket,
  key: string,
  size: number,
  extension: AttachmentExtension,
): Promise<Verdict> {
  const { storageBucket, sniff } = PROFILES[bucket];
  const head = await storage.readRange(storageBucket, key, 0, SNIFF_BYTES - 1);
  const sniffed = head && sniff(head);
  if (!sniffed || mimeOf(sniffed) !== mimeOf(extension)) return 'MISMATCH';
  if (extension !== 'docx') return 'OK';
  const range = zipTailRange(size);
  const tail = await storage.readRange(
    storageBucket,
    key,
    range.start,
    range.end,
  );
  const location = tail && locateZipDirectory(tail, range.start, size);
  if (!location) return 'MISMATCH';
  const directory = await storage.readRange(
    storageBucket,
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
  const uploads = hasAnyGrant(ctx.auth, 'candidate.file.upload');
  if (!uploads && !hasAnyGrant(ctx.auth, 'polygraph.result.record'))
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
  const conclusion = await findOwnResultUpload(ctx.db, fileId, ctx.auth.userId);
  if (conclusion) return completePolygraphUpload(ctx, conclusion, storage);
  if (!uploads) throw new ForbiddenError();
  const file = await findOwnUpload(ctx.db, fileId, ctx.auth.userId);
  if (!file) throw new NotFoundError();
  if (file.status !== 'PENDING') throw new ConflictError('FILE_NOT_PENDING');
  if (file.bucket === 'photo') return completePhoto(ctx, file, storage);
  const bucket: CandidateFileBucket =
    file.bucket === 'attachment' ? 'attachment' : 'cv';
  const profile = PROFILES[bucket];
  const target = await authorizeUpload(ctx, ctx.db, file.candidateId);
  const extension = profile.extensionOf(file.filename ?? '');
  if (!extension) throw new NotFoundError();
  const stored = await storage.stat(profile.storageBucket, file.storageKey);
  if (!stored) throw new ConflictError('UPLOAD_MISSING');
  const verdict =
    stored.size < 1 ||
    stored.size > profile.maxBytes ||
    stored.size !== Number(file.size)
      ? 'MISMATCH'
      : await inspectContent(
          storage,
          bucket,
          file.storageKey,
          stored.size,
          extension,
        );
  if (verdict !== 'OK') {
    await ctx.db.transaction(async (tx) => {
      if (!(await markFileRejected(tx, file.id)))
        throw new ConflictError('FILE_NOT_PENDING');
      await storage.remove(profile.storageBucket, file.storageKey);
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
  const completed = await ctx.db.transaction(async (tx) => {
    const current = await authorizeUpload(ctx, tx, target.id, true);
    const locked = await findOwnUpload(tx, file.id, ctx.auth.userId, true);
    if (!locked || locked.candidateId !== current.id) throw new NotFoundError();
    if (locked.status !== 'PENDING')
      throw new ConflictError('FILE_NOT_PENDING');
    const now = ctx.clock.now();
    const { kind } = profile;
    if (kind === 'ATTACHMENT') {
      await lockCandidateFiles(tx, current.id);
      if ((await countLiveAttachments(tx, current.id)) >= ATTACHMENT_LIMIT) {
        await markFileRejected(tx, file.id);
        await writeAudit(tx, ctx, {
          action: 'candidate.file_rejected',
          entityType: 'file_object',
          entityId: file.id,
          candidateId: current.id,
          details: { reason: 'attachment_limit' },
        });
        return null;
      }
    }
    await markFileReady(tx, file.id, stored, now);
    const version = await appendFileVersion(tx, {
      kind,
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
      payload: { kind, version },
      pii: { filename: file.filename },
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.file_uploaded',
      entityType: 'file_object',
      entityId: file.id,
      candidateId: current.id,
      details: { kind, version, extension, sizeBytes: stored.size },
    });
    await emitCandidateChange(
      tx,
      ctx,
      current.id,
      current.verticalId,
      'files_changed',
    );
    return {
      fileId: file.id,
      kind,
      version,
      previewable: ATTACHMENT_TYPES[extension].inline,
    };
  });
  if (!completed) {
    await storage.remove(profile.storageBucket, file.storageKey);
    throw new ValidationError(
      [{ path: 'body.entityId', code: 'attachment_limit' }],
      'FILE_CONTENT_MISMATCH',
    );
  }
  return completed;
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
  const file = await findReadableFile(
    ctx.db,
    candidateFileScopes(ctx.auth),
    fileId,
  );
  if (!file) throw new NotFoundError();
  const profile = PROFILES[file.bucket];
  const extension = profile.extensionOf(file.filename ?? '');
  if (!extension) throw new NotFoundError();
  const stored = await storage.stat(profile.storageBucket, file.storageKey);
  if (!stored || stored.size !== Number(file.size) || stored.etag !== file.etag)
    throw new ConflictError('FILE_CHANGED');
  const disposition: FileUrlQuery['disposition'] =
    query.disposition === 'inline' &&
    ATTACHMENT_TYPES[extension].inline &&
    stored.contentType === CV_TYPES.pdf.mime
      ? 'inline'
      : 'attachment';
  const url = await storage.createReadUrl(
    profile.storageBucket,
    file.storageKey,
    URL_TTL_SECONDS,
    disposition === 'inline'
      ? undefined
      : downloadFilename(file.filename ?? '') ||
          `${profile.kind.toLowerCase()}-${file.version}.${extension}`,
  );
  await writeAudit(ctx.db, ctx, {
    action: 'candidate.file_url_issued',
    entityType: 'file_object',
    entityId: file.id,
    candidateId: file.candidateId,
    details: { kind: file.kind, version: file.version, disposition },
  });
  return {
    url,
    expiresAt: new Date(now.getTime() + URL_TTL_SECONDS * 1000).toISOString(),
    disposition,
    scanned: false as const,
  };
}

export async function removeCandidateFile(
  ctx: RequestContext,
  rawCandidateId: string,
  rawFileId: string,
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.file.upload'))
    throw new ForbiddenError();
  const candidateId = uuidOf(rawCandidateId);
  const fileId = uuidOf(rawFileId);
  if (!candidateId || !fileId) throw new NotFoundError();
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);
  await ctx.db.transaction(async (tx) => {
    await lockCandidateFiles(tx, candidateId);
    const file = await findFileForRemoval(tx, candidateFileScopes(ctx.auth), {
      candidateId,
      fileId,
    });
    if (!file) throw new NotFoundError();
    if (file.createdBy !== ctx.auth.userId && !file.canRemoveAny)
      throw new ForbiddenError();
    if (file.kind !== 'ATTACHMENT')
      throw new ConflictError('FILE_NOT_REMOVABLE');
    const removed =
      !file.deletedAt &&
      (await softRemoveAttachment(tx, {
        id: file.id,
        removedBy: ctx.auth.userId,
        removedAt: now,
      }));
    if (!removed) throw new ConflictError('FILE_ALREADY_REMOVED');
    await appendEvent(tx, ctx, {
      type: 'candidate.file_removed',
      subjectType: 'file_object',
      subjectId: fileId,
      verticalId: file.verticalId,
      candidateId,
      payload: { kind: 'ATTACHMENT', version: file.version },
      pii: { filename: file.filename },
    });
    await writeAudit(tx, ctx, {
      action: 'candidate.file_removed',
      entityType: 'file_object',
      entityId: fileId,
      candidateId,
      details: { kind: 'ATTACHMENT', version: file.version },
    });
    await emitCandidateChange(
      tx,
      ctx,
      candidateId,
      file.verticalId,
      'files_changed',
    );
  });
  return getCandidateFiles(ctx, candidateId);
}
