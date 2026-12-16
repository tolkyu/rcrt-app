import {
  CV_TYPES,
  cvExtension,
  downloadFilename,
} from '../../lib/file-content';
import type { CandidateFiles } from '../../lib/schemas/candidate-file';
import { requirePermission } from '../authz/can';
import { candidateFileScopes } from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findCandidateFilesTarget,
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
  const rows = await listReadyCvVersions(ctx.db, id);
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
  };
}
