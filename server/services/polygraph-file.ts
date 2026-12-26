import { randomUUID } from 'node:crypto';
import { and } from 'drizzle-orm';
import {
  cvExtension,
  fileStorageKey,
  safeFilename,
  sniffCv,
} from '../../lib/file-content';
import {
  POLYGRAPH_FILE_MAX_BYTES,
  POLYGRAPH_FILE_MIME,
} from '../../lib/polygraph-options';
import {
  FILE_INTENT_RATE_LIMIT,
  FILE_URL_RATE_LIMIT,
  type FileUrlQuery,
  type PolygraphIntentInput,
} from '../../lib/schemas/candidate-file';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  polygraphFileReadWhere,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { resultRefusal } from '../domain/polygraph/plan';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { POLYGRAPH_BUCKET, type FileStorage } from '../integrations/storage';
import {
  markFileReady,
  markFileRejected,
} from '../repositories/candidate-file';
import { liveApplicationWhere } from '../repositories/polygraph';
import {
  findReadableResultFile,
  findResultUploadTarget,
  insertPendingResultFile,
  type OwnResultUpload,
} from '../repositories/polygraph-file';
import { consumeRateLimit } from '../security/rate-limit';

const URL_TTL_SECONDS = 60;
const SNIFF_BYTES = 8;

function requireRecorder(ctx: RequestContext) {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'polygraph.result.record'))
    throw new ForbiddenError();
}

const readScope = (ctx: RequestContext) =>
  and(applicationReadWhere(ctx.auth), liveApplicationWhere())!;

async function authorizeRecorder(
  ctx: RequestContext,
  db: DbExecutor,
  applicationId: string,
) {
  const target = await findResultUploadTarget(db, applicationId, {
    read: readScope(ctx),
    write: applicationWriteWhere(ctx.auth, 'polygraph.result.record'),
  });
  if (!target) throw new NotFoundError();
  if (!target.canWrite) throw new ForbiddenError();
  return target;
}

const limitPerUser = (
  ctx: RequestContext,
  namespace: string,
  limit: { readonly perUser: number; readonly windowSeconds: number },
) =>
  consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [{ namespace, value: ctx.auth.userId, limit: limit.perUser }],
    limit.windowSeconds,
  );

export async function createPolygraphIntent(
  ctx: RequestContext,
  body: PolygraphIntentInput,
  storage: FileStorage,
) {
  requireRecorder(ctx);
  const errors = [
    ...(cvExtension(safeFilename(body.filename)) === 'pdf'
      ? []
      : [{ path: 'body.filename', code: 'type_not_allowed' }]),
    ...(body.mime === POLYGRAPH_FILE_MIME
      ? []
      : [{ path: 'body.mime', code: 'mime_mismatch' }]),
    ...(body.size > POLYGRAPH_FILE_MAX_BYTES
      ? [{ path: 'body.size', code: 'too_large' }]
      : []),
  ];
  if (errors.length > 0) throw new ValidationError(errors);
  await limitPerUser(ctx, 'file:intent:user', FILE_INTENT_RATE_LIMIT);
  const target = await authorizeRecorder(ctx, ctx.db, body.entityId);
  const { attemptId, status } = target;
  if (target.stage !== 'POLYGRAPH' || !attemptId || !status)
    throw new InvalidTransitionError('INVALID_TRANSITION');
  const refusal = resultRefusal(
    { status, scheduledAt: target.scheduledAt },
    ctx.clock.now(),
  );
  if (refusal === 'INVALID_TRANSITION')
    throw new InvalidTransitionError(refusal);
  if (refusal) throw new ConflictError(refusal);
  const fileId = randomUUID();
  await insertPendingResultFile(ctx.db, {
    id: fileId,
    verticalId: target.verticalId,
    attemptId,
    size: body.size,
    uploadedBy: ctx.auth.userId,
  });
  const uploadUrl = await storage.createUploadUrl(
    POLYGRAPH_BUCKET,
    fileStorageKey(target.verticalId, fileId),
  );
  return { fileId, uploadUrl, contentType: POLYGRAPH_FILE_MIME };
}

export async function completePolygraphUpload(
  ctx: RequestContext,
  file: OwnResultUpload,
  storage: FileStorage,
) {
  requireRecorder(ctx);
  const target = await authorizeRecorder(ctx, ctx.db, file.applicationId);
  if (file.status !== 'PENDING') throw new ConflictError('FILE_NOT_PENDING');
  const stored = await storage.stat(POLYGRAPH_BUCKET, file.storageKey);
  if (!stored) throw new ConflictError('UPLOAD_MISSING');
  const sized =
    stored.size >= 1 &&
    stored.size <= POLYGRAPH_FILE_MAX_BYTES &&
    stored.size === Number(file.size);
  const head = sized
    ? await storage.readRange(
        POLYGRAPH_BUCKET,
        file.storageKey,
        0,
        SNIFF_BYTES - 1,
      )
    : null;
  if (!head || sniffCv(head) !== 'pdf') {
    await ctx.db.transaction(async (tx) => {
      if (!(await markFileRejected(tx, file.id)))
        throw new ConflictError('FILE_NOT_PENDING');
      await storage.remove(POLYGRAPH_BUCKET, file.storageKey);
      await writeAudit(tx, ctx, {
        action: 'polygraph.file_rejected',
        entityType: 'polygraph',
        entityId: file.attemptId,
        candidateId: target.candidateId,
        details: { attemptNo: file.attemptNo },
      });
    });
    throw new ValidationError(
      [{ path: 'file', code: 'content_mismatch' }],
      'FILE_CONTENT_MISMATCH',
    );
  }
  await ctx.db.transaction(async (tx) => {
    await authorizeRecorder(ctx, tx, file.applicationId);
    if (!(await markFileReady(tx, file.id, stored, ctx.clock.now())))
      throw new ConflictError('FILE_NOT_PENDING');
  });
  return { fileId: file.id, kind: 'POLYGRAPH' as const };
}

export async function issuePolygraphFileUrl(
  ctx: RequestContext,
  ids: { readonly applicationId: string; readonly resultId: string },
  query: FileUrlQuery,
  storage: FileStorage,
) {
  if (
    !hasAnyGrant(ctx.auth, 'application.read') ||
    !hasAnyGrant(ctx.auth, 'polygraph.file.read')
  )
    throw new NotFoundError();
  const applicationId = uuidOf(ids.applicationId);
  const resultId = uuidOf(ids.resultId);
  if (!applicationId || !resultId) throw new NotFoundError();
  const now = ctx.clock.now();
  await limitPerUser(ctx, 'file:url:user', FILE_URL_RATE_LIMIT);
  const file = await findReadableResultFile(
    ctx.db,
    { applicationId, resultId },
    { read: readScope(ctx), fileRead: polygraphFileReadWhere(ctx.auth) },
  );
  if (!file) throw new NotFoundError();
  const stored = await storage.stat(POLYGRAPH_BUCKET, file.storageKey);
  if (!stored || stored.size !== Number(file.size) || stored.etag !== file.etag)
    throw new ConflictError('FILE_CHANGED');
  const disposition: FileUrlQuery['disposition'] =
    query.disposition === 'inline' && stored.contentType === POLYGRAPH_FILE_MIME
      ? 'inline'
      : 'attachment';
  const url = await storage.createReadUrl(
    POLYGRAPH_BUCKET,
    file.storageKey,
    URL_TTL_SECONDS,
    disposition === 'inline'
      ? undefined
      : `polygraph-${file.attemptNo}-${file.revisionNo}.pdf`,
  );
  await writeAudit(ctx.db, ctx, {
    action: 'polygraph.file_url_issued',
    entityType: 'polygraph',
    entityId: file.attemptId,
    candidateId: file.candidateId,
    details: { attemptNo: file.attemptNo, revisionNo: file.revisionNo },
  });
  return {
    url,
    expiresAt: new Date(now.getTime() + URL_TTL_SECONDS * 1000).toISOString(),
    disposition,
    scanned: false as const,
  };
}
