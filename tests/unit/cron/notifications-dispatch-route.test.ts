import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runNotificationsDispatchNow = vi.hoisted(() => vi.fn());
vi.mock('@/server/jobs/notifications-dispatch', () => ({
  runNotificationsDispatchNow,
}));

import {
  GET,
  dynamic,
  maxDuration,
} from '@/app/api/cron/notifications-dispatch/route';
import crons from '@/vercel.json';

const SECRET = 'c'.repeat(40);
const call = (authorization?: string) =>
  GET(
    new Request('https://app.test/api/cron/notifications-dispatch', {
      headers: authorization ? { authorization } : {},
    }),
  );

describe('GET /api/cron/notifications-dispatch [PIPE-05, ADR-025 7.5]', () => {
  beforeEach(() => {
    runNotificationsDispatchNow.mockReset();
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is never cached, has a time limit and a daily backstop', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(maxDuration).toBe(60);
    expect(crons.crons).toContainEqual({
      path: '/api/cron/notifications-dispatch',
      schedule: '40 3 * * *',
    });
  });

  it.each([
    ['no header', undefined],
    ['a wrong secret', `Bearer ${'d'.repeat(40)}`],
    ['the wrong scheme', `Basic ${SECRET}`],
    ['a prefix of the secret', `Bearer ${SECRET.slice(0, -1)}`],
  ])('answers 404 and runs nothing with %s', async (_name, header) => {
    const response = await call(header);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(runNotificationsDispatchNow).not.toHaveBeenCalled();
  });

  it('answers 404 when no secret is configured or it is too short', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call(`Bearer ${SECRET}`)).status).toBe(404);
    vi.stubEnv('CRON_SECRET', 'short');
    expect((await call('Bearer short')).status).toBe(404);
    expect(runNotificationsDispatchNow).not.toHaveBeenCalled();
  });

  it('runs the job once with the secret and returns its result uncached', async () => {
    runNotificationsDispatchNow.mockResolvedValue({
      status: 'SUCCEEDED',
      stats: { sent: 2, retried: 0, failed: 0, skipped: 0, errors: 0 },
    });
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'SUCCEEDED',
      stats: { sent: 2, retried: 0, failed: 0, skipped: 0, errors: 0 },
    });
    expect(runNotificationsDispatchNow).toHaveBeenCalledTimes(1);
  });
});
