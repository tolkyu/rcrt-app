import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runHandoverFinalizeNow = vi.hoisted(() => vi.fn());
vi.mock('@/server/jobs/handover-finalize', () => ({
  runHandoverFinalizeNow,
}));

import {
  GET,
  dynamic,
  maxDuration,
} from '@/app/api/cron/handover-finalize/route';
import crons from '@/vercel.json';

const SECRET = 'c'.repeat(40);
const call = (authorization?: string) =>
  GET(
    new Request('https://app.test/api/cron/handover-finalize', {
      headers: authorization ? { authorization } : {},
    }),
  );

describe('GET /api/cron/handover-finalize [PIPE-07, ADR-004]', () => {
  beforeEach(() => {
    runHandoverFinalizeNow.mockReset();
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is never cached, has a time limit and runs every 5 minutes', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(maxDuration).toBe(60);
    expect(crons.crons).toContainEqual({
      path: '/api/cron/handover-finalize',
      schedule: '*/5 * * * *',
    });
  });

  it.each([
    ['no header', undefined],
    ['a wrong secret', `Bearer ${'d'.repeat(40)}`],
    ['the wrong scheme', `Basic ${SECRET}`],
  ])('answers 401 and runs nothing with %s', async (_name, header) => {
    const response = await call(header);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(runHandoverFinalizeNow).not.toHaveBeenCalled();
  });

  it('answers 401 when no secret is configured or it is too short', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call(`Bearer ${SECRET}`)).status).toBe(401);
    vi.stubEnv('CRON_SECRET', 'short');
    expect((await call('Bearer short')).status).toBe(401);
    expect(runHandoverFinalizeNow).not.toHaveBeenCalled();
  });

  it('runs the job once with the secret and returns its result uncached', async () => {
    runHandoverFinalizeNow.mockResolvedValue({
      status: 'SUCCEEDED',
      stats: { finalized: 2, skipped: 0, failed: 0 },
    });
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'SUCCEEDED',
      stats: { finalized: 2, skipped: 0, failed: 0 },
    });
    expect(runHandoverFinalizeNow).toHaveBeenCalledTimes(1);
  });
});
