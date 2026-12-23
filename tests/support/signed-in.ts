import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { loadAuthContext } from '../../server/context/request-context';
import type { DbExecutor } from '../../server/db';
import * as schema from '../../server/db/schema';
import type { FakeAuthServer } from './auth-fakes';
import { adminDb, clock, now, runtimeDb } from './committed-world';

export async function signIn(
  provider: FakeAuthServer,
  userId: string,
  aal: 'aal1' | 'aal2' = 'aal1',
) {
  const authUserId = randomUUID();
  const { sessionId } = await provider.issueSession(authUserId);
  await adminDb
    .update(schema.appUser)
    .set({ authUserId })
    .where(eq(schema.appUser.id, userId));
  await adminDb.insert(schema.userSession).values({
    userId,
    sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    ...(aal === 'aal2' ? { mfaVerifiedAt: now } : {}),
  });
  const identity = { authUserId, sessionId, aal } as const;
  const auth = await loadAuthContext(runtimeDb, identity, clock);
  return (db: DbExecutor = runtimeDb) => ({
    db,
    auth,
    identity,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  });
}

export type Signed = Awaited<ReturnType<typeof signIn>>;
