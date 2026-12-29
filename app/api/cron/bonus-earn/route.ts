import { randomUUID } from 'node:crypto';
import { problemResponse } from '@/server/http/problem';
import { runBonusEarnNow } from '@/server/jobs/bonus-earn';
import { describeError, logger } from '@/server/observability/logger';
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
  try {
    const result = await runBonusEarnNow();
    if (result.status === 'FAILED')
      return problemResponse(500, 'INTERNAL_ERROR', randomUUID());
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const requestId = randomUUID();
    logger.error(
      { requestId, jobName: 'bonus-earn', err: describeError(error) },
      'bonus cron failed',
    );
    return problemResponse(500, 'INTERNAL_ERROR', requestId);
  }
}
