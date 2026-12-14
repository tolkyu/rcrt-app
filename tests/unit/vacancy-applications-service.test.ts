import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { roleContext } from './authz/fixtures';
import type { RequestContext } from '../../server/context/request-context';
import { fixedClock } from '../../server/domain/clock';
import { findVacancyHead } from '../../server/repositories/vacancy';
import { listVacancyApplications } from '../../server/repositories/vacancy-application';
import {
  countVisibleByStage,
  readStageCounters,
} from '../../server/repositories/vacancy-stage-count';
import { openApplicationCursor } from '../../server/security/candidate-cursor';
import {
  getVacancyStageCounts,
  listVacancyApplicationPage,
} from '../../server/services/vacancy-application';

vi.mock('../../server/repositories/vacancy', () => ({
  findVacancyHead: vi.fn(),
}));
vi.mock('../../server/repositories/vacancy-application', () => ({
  listVacancyApplications: vi.fn(),
}));
vi.mock('../../server/repositories/vacancy-stage-count', () => ({
  countVisibleByStage: vi.fn(),
  readStageCounters: vi.fn(),
}));
const id = '11111111-1111-4111-8111-111111111111';
const secret = 'service-test-only-secret-0123456789abcdef';
const client = postgres('postgres://unused:unused@127.0.0.1:1/unused', {
  max: 1,
});
const context = (
  role: Parameters<typeof roleContext>[0] = 'ADMIN',
  aal: 'aal1' | 'aal2' = 'aal2',
): RequestContext => ({
  auth: roleContext(role, aal),
  db: drizzle(client),
  clock: fixedClock(new Date('2026-12-12T12:00:00Z')),
  requestId: id,
  ip: null,
  userAgent: null,
  mutationId: null,
  identity: { authUserId: id, sessionId: id, aal },
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('AUTH_RATE_LIMIT_SECRET', secret);
  vi.mocked(findVacancyHead).mockResolvedValue({
    id,
    verticalId: 'vertical-gambling',
    probationDays: 90,
  });
  vi.mocked(listVacancyApplications).mockResolvedValue([]);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await client.end();
});
describe('vacancy application service admission and cursor boundaries', () => {
  it.each(['FINANCE', 'ADMIN'] satisfies Parameters<typeof roleContext>[0][])(
    'refuses %s denial before any repository work',
    async (role) => {
      const ctx = context(role, role === 'ADMIN' ? 'aal1' : 'aal2');
      await expect(
        listVacancyApplicationPage(ctx, id, { state: 'active' }),
      ).rejects.toMatchObject({ status: role === 'ADMIN' ? 401 : 404 });
      await expect(getVacancyStageCounts(ctx, id)).rejects.toMatchObject({
        status: role === 'ADMIN' ? 401 : 404,
      });
      expect(findVacancyHead).not.toHaveBeenCalled();
      expect(listVacancyApplications).not.toHaveBeenCalled();
      expect(readStageCounters).not.toHaveBeenCalled();
      expect(countVisibleByStage).not.toHaveBeenCalled();
    },
  );
  it('authorizes the live parent before inspecting a bad cursor or reading counts', async () => {
    vi.mocked(findVacancyHead).mockResolvedValue(null);
    await expect(
      listVacancyApplicationPage(context(), id, {
        state: 'active',
        cursor: 'bad',
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(getVacancyStageCounts(context(), id)).rejects.toMatchObject({
      status: 404,
    });
    expect(listVacancyApplications).not.toHaveBeenCalled();
    expect(readStageCounters).not.toHaveBeenCalled();
  });
  it('refuses malformed ids without parent or application lookup', async () => {
    await expect(getVacancyStageCounts(context(), 'bad')).rejects.toMatchObject(
      { status: 404 },
    );
    expect(findVacancyHead).not.toHaveBeenCalled();
  });
  it('refuses invalid authenticated cursor before querying applications', async () => {
    await expect(
      listVacancyApplicationPage(context(), id, {
        state: 'active',
        cursor: 'bad',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(listVacancyApplications).not.toHaveBeenCalled();
  });
  it('seals the exact last returned position, never the extra probe or display Date', async () => {
    const rows = Array.from(
      { length: 26 },
      (_, i) =>
        ({
          id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
          stage: 'NEW',
          stageEnteredAt: new Date('2026-12-12T12:00:00Z'),
          lastActivityAt: new Date('2026-12-12T12:00:00.123Z'),
          cursorTime: `2026-12-12T12:00:00.123${String(999 - i).padStart(3, '0')}Z`,
          candidate: { id, number: '1', fullName: 'Fixture' },
          owner: { id, fullName: 'Owner', isActive: false },
        }) satisfies Awaited<
          ReturnType<typeof listVacancyApplications>
        >[number],
    );
    vi.mocked(listVacancyApplications).mockResolvedValue(rows);
    const ctx = context();
    const page = await listVacancyApplicationPage(ctx, id, { state: 'active' });
    expect(page.items).toHaveLength(25);
    expect(page.items[24]?.owner.isActive).toBe(false);
    expect(page.nextCursor).not.toBeNull();
    const decoded = openApplicationCursor(
      page.nextCursor ?? '',
      { vacancyId: id, state: 'active', auth: ctx.auth },
      secret,
    );
    expect(decoded).toEqual({
      id: rows[24]?.id,
      lastActivityAt: '2026-12-12T12:00:00.123975Z',
    });
    expect(
      openApplicationCursor(
        page.nextCursor ?? '',
        { vacancyId: id, state: 'active', auth: context('RECRUITER').auth },
        secret,
      ),
    ).toBeNull();
    expect(listVacancyApplications).toHaveBeenCalledWith(
      ctx.db,
      expect.objectContaining({ limit: 26, cursor: null }),
    );
  });
});
