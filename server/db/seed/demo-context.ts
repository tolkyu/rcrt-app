import { buildAuthContext } from '../../authz/context';
import type { UserId } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import { fixedClock } from '../../domain/clock';
import { StorageUnavailableError } from '../../http/errors';
import {
  createSupabaseFileStorage,
  type FileStorage,
} from '../../integrations/storage';
import { DEMO_USERS, demoId } from './index';

export function demoContext(
  db: RequestContext['db'],
  email: string,
  at: Date,
): RequestContext {
  const user = DEMO_USERS.find((u) => u.email === email)!;
  const userId = demoId(`user:${email}`);
  return {
    requestId: demoId(`seed-request:${email}:${at.toISOString()}`),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: { authUserId: userId, sessionId: userId, aal: 'aal2' },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: user.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: fixedClock(at),
  };
}

export const reachableStorage = (storage: FileStorage, bucket: string) =>
  storage.stat(bucket, 'demo-probe').then(
    () => storage,
    (error: unknown) => {
      if (error instanceof StorageUnavailableError) return null;
      throw error;
    },
  );

export function localStorageFrom(
  source: Record<string, string | undefined>,
): FileStorage | null {
  const url = source.SUPABASE_URL;
  if (!url || !source.SUPABASE_PUBLISHABLE_KEY || !source.SUPABASE_SECRET_KEY)
    return null;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
    throw new Error('Demo seed requires a loopback SUPABASE_URL');
  return createSupabaseFileStorage();
}
