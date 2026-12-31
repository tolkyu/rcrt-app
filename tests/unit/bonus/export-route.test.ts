import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GET } from '@/app/api/v1/bonus/parts/export/route';
import { createRouteFactory } from '@/server/http/define-route';
import { createApiRegistry } from '@/server/http/openapi';
import { exportBonusParts } from '@/server/services/bonus-parts';
import { fixedClock } from '@/server/domain/clock';
import { ValidationError } from '@/server/http/errors';
import { roleContext } from '../authz/fixtures';

const state = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock('@/server/context/request-context', async (original) => ({
  ...(await original<object>()),
  resolveRequestContext: () =>
    Promise.resolve({
      auth: state.auth,
      clock: { now: () => new Date('2026-12-30T22:30:00Z') },
    }),
}));
vi.mock('@/server/observability/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));
vi.mock('@/server/services/bonus-parts', () => ({ exportBonusParts: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  state.auth = roleContext('FINANCE');
  vi.mocked(exportBonusParts).mockResolvedValue('\uFEFF"Рекрутер"\r\n');
});
afterAll(() => vi.unstubAllEnvs());
const call = (query = '') =>
  GET(new Request(`http://localhost:3000/api/v1/bonus/parts/export${query}`), {
    params: Promise.resolve({}),
  });
describe('CSV route and download wrapper [BONUS-13, STAT-07]', () => {
  it('returns the CSV bytes and a Kyiv filename with private download headers', async () => {
    const answer = await call('?state=PAID&limit=1&cursor=bad');
    expect(answer.status).toBe(200);
    expect(Buffer.from(await answer.arrayBuffer()).toString('hex')).toMatch(
      /^efbbbf/,
    );
    expect(answer.headers.get('Content-Disposition')).toBe(
      'attachment; filename="bonuses-2026-12-31.csv"',
    );
    expect(answer.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(answer.headers.get('Cache-Control')).toBe('private, no-store');
    expect(answer.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(vi.mocked(exportBonusParts).mock.calls[0]?.[1]).toEqual({
      state: 'PAID',
      sort: 'date',
    });
  });
  it.each(['TEAM_LEAD', 'HR', 'HEAD_HR'] as const)(
    'refuses %s before malformed filters',
    async (role) => {
      state.auth = roleContext(role);
      const answer = await call('?state=bad');
      expect(answer.status).toBe(404);
      expect(exportBonusParts).not.toHaveBeenCalled();
    },
  );
  it.each(['ADMIN', 'FINANCE'] as const)(
    'requires MFA for %s',
    async (role) => {
      state.auth = roleContext(role, 'aal1');
      expect((await call()).status).toBe(401);
      expect(exportBonusParts).not.toHaveBeenCalled();
    },
  );
  it('validates filters and returns TOO_MANY_ROWS as a JSON problem', async () => {
    expect((await call('?state=bad')).status).toBe(400);
    vi.mocked(exportBonusParts).mockRejectedValueOnce(
      new ValidationError([], 'TOO_MANY_ROWS'),
    );
    const answer = await call();
    expect(answer.status).toBe(400);
    expect(answer.headers.get('Content-Type')).toContain(
      'application/problem+json',
    );
    expect(await answer.json()).toMatchObject({ code: 'TOO_MANY_ROWS' });
  });
  const define = () =>
    createRouteFactory({
      db: () => {
        throw new Error('unused');
      },
      clock: fixedClock(new Date()),
      appUrl: () => 'http://localhost:3000',
      registry: createApiRegistry(),
    });
  it.each([
    [
      'text/calendar',
      'meeting.ics',
      'attachment',
      'text/calendar; charset=utf-8',
    ],
    ['application/pdf', 'preview.pdf', 'inline', 'application/pdf'],
  ] as const)(
    'preserves %s downloads',
    async (mediaType, fileName, disposition, contentType) => {
      const route = define()(
        {
          method: 'GET',
          path: '/file',
          operationId: 'file',
          summary: 'file',
          tags: [],
          response: z.string(),
          errors: [],
          download: { mediaType, fileName, disposition },
        },
        async () => 'file',
      );
      const answer = await route(new Request('http://localhost:3000/file'), {
        params: Promise.resolve({}),
      });
      expect(answer.headers.get('Content-Type')).toBe(contentType);
      expect(answer.headers.get('Content-Disposition')).toBe(
        `${disposition}; filename="${fileName}"`,
      );
      expect(await answer.text()).toBe('file');
    },
  );
  it('preserves JSON responses and rejects filename header injection', async () => {
    const spec = {
      method: 'GET' as const,
      path: '/json',
      operationId: 'json',
      summary: 'json',
      tags: [],
      response: z.string(),
      errors: [],
    };
    const route = define()(spec, async () => 'json');
    const answer = await route(new Request('http://localhost:3000/json'), {
      params: Promise.resolve({}),
    });
    expect(await answer.json()).toBe('json');
    const bad = define()(
      {
        ...spec,
        download: {
          mediaType: 'text/csv',
          fileName: () => 'bad"\r\nHeader: value.csv',
        },
      },
      async () => 'secret',
    );
    const rejected = await bad(new Request('http://localhost:3000/json'), {
      params: Promise.resolve({}),
    });
    expect(rejected.status).toBe(500);
    expect(await rejected.text()).not.toContain('secret');
  });
});
