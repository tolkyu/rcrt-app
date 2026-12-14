import { drizzle } from 'drizzle-orm/postgres-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildAuthContext } from '../../../server/authz/context';
import type { BuiltinRole, UserId } from '../../../server/authz/types';
import {
  loadAuthContext,
  type RequestContext,
} from '../../../server/context/request-context';
import * as schema from '../../../server/db/schema';
import { UnauthenticatedError } from '../../../server/http/errors';
import { consumeVacancyWriteLimit } from '../../../server/services/vacancy';
import { deleteVacancy } from '../../../server/services/vacancy-delete';

vi.mock('../../../server/context/request-context', () => ({
  loadAuthContext: vi.fn(),
}));
vi.mock('../../../server/services/vacancy', () => ({
  consumeVacancyWriteLimit: vi.fn(),
}));

const me = z
  .custom<UserId>((value) => z.uuid().safeParse(value).success)
  .parse('10000000-0000-4000-8000-000000000001');
const vacancyId = '10000000-0000-4000-8000-000000000002';
const key = '10000000-0000-4000-8000-000000000003';
const auth = (role: BuiltinRole, aal: 'aal1' | 'aal2' = 'aal2') =>
  buildAuthContext({
    userId: me,
    roles: [
      {
        role,
        verticalId:
          role === 'ADMIN' || role === 'FINANCE'
            ? null
            : '10000000-0000-4000-8000-000000000004',
      },
    ],
    aal,
    timezone: 'Europe/Kyiv',
  });
const body = {
  expectedVersion: 1,
  baseline: 'baseline',
  applications: [],
  readOnlyApplications: [],
};

function context() {
  const db = drizzle.mock({ schema });
  const ctx: RequestContext = {
    db,
    auth: auth('ADMIN'),
    identity: {
      authUserId: '10000000-0000-4000-8000-000000000005',
      sessionId: '10000000-0000-4000-8000-000000000006',
      aal: 'aal2',
    },
    clock: { now: () => new Date('2026-11-16T08:02:00Z') },
    requestId: 'request-id',
    ip: null,
    userAgent: null,
    mutationId: null,
  };
  const transaction = vi.spyOn(db, 'transaction');
  return { ctx, transaction };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('delete context refresh before transactional idempotency', () => {
  it('uses canonical session expiry outside the mutation transaction with background metadata', async () => {
    const { ctx, transaction } = context();
    vi.mocked(loadAuthContext).mockRejectedValueOnce(
      new UnauthenticatedError('SESSION_EXPIRED'),
    );
    await expect(
      deleteVacancy(ctx, vacancyId, body, key),
    ).rejects.toMatchObject({
      status: 401,
      code: 'SESSION_EXPIRED',
    });
    expect(loadAuthContext).toHaveBeenCalledExactlyOnceWith(
      ctx.db,
      ctx.identity,
      ctx.clock,
      { meta: { ...ctx, background: true } },
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(consumeVacancyWriteLimit).not.toHaveBeenCalled();
  });

  it.each([
    { role: 'ADMIN', aal: 'aal1', status: 401, code: 'MFA_REQUIRED' },
    { role: 'FINANCE', aal: 'aal2', status: 404, code: 'NOT_FOUND' },
    { role: 'HR', aal: 'aal1', status: 403, code: 'FORBIDDEN' },
  ] as const)(
    'rejects current $role $aal before claiming an idempotency key',
    async ({ role, aal, status, code }) => {
      const { ctx, transaction } = context();
      vi.mocked(loadAuthContext).mockResolvedValueOnce(auth(role, aal));
      await expect(
        deleteVacancy(ctx, vacancyId, body, key),
      ).rejects.toMatchObject({
        status,
        code,
      });
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects an actor mismatch before any transaction', async () => {
    const { ctx, transaction } = context();
    const other = z
      .custom<UserId>((value) => z.uuid().safeParse(value).success)
      .parse('10000000-0000-4000-8000-000000000007');
    vi.mocked(loadAuthContext).mockResolvedValueOnce({
      ...auth('ADMIN'),
      userId: other,
    });
    await expect(
      deleteVacancy(ctx, vacancyId, body, key),
    ).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('passes only refreshed authority into subsequent work', async () => {
    const { ctx, transaction } = context();
    const current = auth('HEAD_RECRUITER', 'aal1');
    const rollback = new Error('transaction rolled back');
    vi.mocked(loadAuthContext).mockResolvedValueOnce(current);
    transaction.mockRejectedValueOnce(rollback);
    await expect(deleteVacancy(ctx, vacancyId, body, key)).rejects.toBe(
      rollback,
    );
    expect(consumeVacancyWriteLimit).toHaveBeenCalledExactlyOnceWith({
      ...ctx,
      auth: current,
    });
    expect(transaction).toHaveBeenCalledOnce();
  });
});
