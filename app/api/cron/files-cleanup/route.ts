import { randomUUID } from 'node:crypto';
import { problemResponse } from '@/server/http/problem';
import { runFilesCleanupNow } from '@/server/jobs/files-cleanup';
import { isCronAuthorized } from '@/server/security/cron-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (
    !isCronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET,
    )
  )
    return problemResponse(404, 'NOT_FOUND', randomUUID());
  return Response.json(await runFilesCleanupNow(), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
