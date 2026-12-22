import { randomUUID } from 'node:crypto';
import { problemResponse } from '@/server/http/problem';
import { runHandoverFinalizeNow } from '@/server/jobs/handover-finalize';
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
    return problemResponse(401, 'UNAUTHENTICATED', randomUUID());
  return Response.json(await runHandoverFinalizeNow(), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
