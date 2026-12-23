import { describe, expect, it, vi } from 'vitest';
import { sendAfterResponse } from '../../server/jobs/send-after';
import { logger } from '../../server/observability/logger';

const scheduled = vi.hoisted(() => ({
  task: null as (() => Promise<void>) | null,
}));
vi.mock('next/server', () => ({
  after: (task: () => Promise<void>) => {
    scheduled.task = task;
  },
}));
vi.mock('../../server/db', () => ({
  getDb: () => {
    throw new TypeError('no database');
  },
}));

describe('first attempt after the response [PIPE-05]', () => {
  it('schedules nothing without due letters', () => {
    sendAfterResponse([], 'request');
    expect(scheduled.task).toBeNull();
  });

  it('logs and swallows a failure inside the scheduled task', async () => {
    const warn = vi.spyOn(logger, 'warn');
    sendAfterResponse(['delivery'], 'request');
    await expect(scheduled.task!()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      { requestId: 'request', err: { name: 'TypeError' } },
      'candidate email first attempt not started',
    );
    warn.mockRestore();
  });
});
