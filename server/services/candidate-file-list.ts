import {
  ATTACHMENT_TYPES,
  attachmentExtension,
  CV_TYPES,
  cvExtension,
  downloadFilename,
} from '../../lib/file-content';
import type { CandidateFiles } from '../../lib/schemas/candidate-file';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { candidateFileScopes } from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findCandidateFilesTarget,
  listReadyAttachments,
  listReadyCvVersions,
} from '../repositories/candidate-file';

export async function getCandidateFiles(
  ctx: RequestContext,
  rawId: string,
): Promise<CandidateFiles> {
  requirePermission(ctx.auth, 'candidate.file.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const target = await findCandidateFilesTarget(
    ctx.db,
    candidateFileScopes(ctx.auth),
    id,
  );
  if (!target) throw new NotFoundError();
  const [rows, attachments] = await Promise.all([
    listReadyCvVersions(ctx.db, id),
    listReadyAttachments(ctx.db, id),
  ]);
  const mayRemove = hasAnyGrant(ctx.auth, 'candidate.file.upload');
  return {
    canUpload: target.canUpload,
    cvVersions: rows.map((row) => ({
      fileId: row.fileId,
      version: row.version,
      mime: row.mime,
      size: Number(row.size),
      filename:
        downloadFilename(row.filename ?? '') ||
        `cv-${row.version}.${cvExtension(row.filename ?? '') ?? 'pdf'}`,
      previewable: row.mime === CV_TYPES.pdf.mime,
      createdAt: row.createdAt.toISOString(),
    })),
    attachments: attachments.map((row) => ({
      fileId: row.fileId,
      mime: row.mime,
      size: Number(row.size),
      filename:
        downloadFilename(row.filename ?? '') ||
        `file.${attachmentExtension(row.filename ?? '') ?? 'pdf'}`,
      previewable: row.mime === ATTACHMENT_TYPES.pdf.mime,
      createdAt: row.createdAt.toISOString(),
      canRemove:
        mayRemove && (target.canRemoveAny || row.createdBy === ctx.auth.userId),
    })),
  };
}
