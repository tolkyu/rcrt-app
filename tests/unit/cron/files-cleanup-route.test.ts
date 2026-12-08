import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runFilesCleanupNow = vi.hoisted(() => vi.fn());
vi.mock('@/server/jobs/files-cleanup', () => ({ runFilesCleanupNow }));

import { GET, dynamic, maxDuration } from '@/app/api/cron/files-cleanup/route';

const SECRET = 'c'.repeat(40);
const call = (authorization?: string) =>
  GET(
    new Request('https://app.test/api/cron/files-cleanup', {
      headers: authorization ? { authorization } : {},
    }),
  );

describe('GET /api/cron/files-cleanup [ADR-004]', () => {
  beforeEach(() => {
    runFilesCleanupNow.mockReset();
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is never cached and has a time limit', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(maxDuration).toBe(60);
  });

  it.each([
    ['no header', undefined],
    ['a wrong secret', `Bearer ${'d'.repeat(40)}`],
    ['the wrong scheme', `Basic ${SECRET}`],
  ])('answers 404 and runs nothing with %s', async (_name, header) => {
    const response = await call(header);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(runFilesCleanupNow).not.toHaveBeenCalled();
  });

  it('answers 404 when no secret is configured', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call(`Bearer ${SECRET}`)).status).toBe(404);
    expect(runFilesCleanupNow).not.toHaveBeenCalled();
  });

  it('runs the job once with the secret and returns its result uncached', async () => {
    runFilesCleanupNow.mockResolvedValue({
      status: 'SUCCEEDED',
      stats: { expiredPending: 2, removedObjects: 3, failedObjects: 0 },
    });
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'SUCCEEDED',
      stats: { expiredPending: 2, removedObjects: 3, failedObjects: 0 },
    });
    expect(runFilesCleanupNow).toHaveBeenCalledTimes(1);
  });

  it('answers 200 SKIPPED when the run is already claimed', async () => {
    runFilesCleanupNow.mockResolvedValue({ status: 'SKIPPED' });
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'SKIPPED' });
  });
});
