import { randomUUID } from 'node:crypto';
import {
  expect,
  request as apiRequests,
  type APIRequestContext,
} from '@playwright/test';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
} from '../../support/e2e-session';
import { resetRateLimits } from '../../support/candidate-db';

async function asAdmin<T>(run: (admin: APIRequestContext) => Promise<T>) {
  const admin = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('admin@demo'),
    extraHTTPHeaders: MUTATION_HEADERS,
  });
  try {
    return await run(admin);
  } finally {
    await admin.dispose();
  }
}

async function headId() {
  const head = await apiRequests.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('head.recruiter.gambling@demo'),
  });
  try {
    const me = (await (await head.get('/api/v1/me')).json()) as {
      user: { id: string };
    };
    return me.user.id;
  } finally {
    await head.dispose();
  }
}

export async function createCandidate(name: string) {
  await resetRateLimits();
  return asAdmin(async (admin) => {
    const verticals = (await (await admin.get('/api/v1/verticals')).json()) as {
      items: { id: string; name: string }[];
    };
    const response = await admin.post('/api/v1/candidates', {
      headers: { 'idempotency-key': randomUUID() },
      data: {
        verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!
          .id,
        fullName: name,
        sourceChannel: 'DJINNI',
        sourcerId: await headId(),
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  });
}

export const removeCandidate = (id: string) =>
  asAdmin(async (admin) => {
    const read = await admin.get(`/api/v1/candidates/${id}`);
    if (read.status() === 404) return;
    const card = (await read.json()) as { version: number };
    const removed = await admin.post(`/api/v1/candidates/${id}/delete`, {
      headers: { 'idempotency-key': randomUUID() },
      data: {
        expectedVersion: card.version,
        reason: 'Прибирання після тесту',
      },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
  });
