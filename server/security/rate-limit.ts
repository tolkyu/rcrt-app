import 'server-only';
import { createHmac } from 'node:crypto';
import type { DbExecutor } from '../db';
import type { Clock } from '../domain/clock';
import { kyivDayWindow } from '../audit/period';
import type { RequestContext } from '../context/request-context';
import { RateLimitedError, UnauthenticatedError } from '../http/errors';
import { lockMfaState, setMfaLock } from '../repositories/auth';
import {
  decrementRateLimitBucket,
  incrementRateLimitBuckets,
  readRateLimitBucket,
} from '../repositories/rate-limit';

export interface RateLimitBucket {
  readonly namespace: string;
  readonly value: string | null;
  readonly limit: number;
}

export interface AuthRateLimitConfig {
  readonly emailLimit: number;
  readonly ipLimit: number;
  readonly windowSeconds: number;
}

const WINDOW_SECONDS = 900;
export const DUPLICATE_HIDDEN_DAILY_LIMIT = 20;
const DUPLICATE_HIDDEN_NAMESPACE = 'candidate:duplicate:hidden';
const DUPLICATE_CAPPED_NAMESPACE = 'candidate:duplicate:capped';
export const SEARCH_RATE_LIMIT = { perUser: 120, windowSeconds: 60 } as const;
const defaultAuthConfig: AuthRateLimitConfig = {
  emailLimit: 10,
  ipLimit: 30,
  windowSeconds: WINDOW_SECONDS,
};

export const AUTH_LIMITS = {
  confirmPerIp: 30,
  confirmPerToken: 5,
  invitePerIp: 10,
  invitePerToken: 5,
  mfaFailuresPerUser: 5,
  mfaUnansweredPerUser: 20,
  mfaEnrollPerUser: 10,
  realtimeSessionPerUser: 30,
  googlePerIp: 30,
} as const;

function assertConfig(secret: string, now: Date, values: readonly number[]) {
  if (
    typeof secret !== 'string' ||
    secret.trim().length < 32 ||
    !Number.isFinite(now.getTime()) ||
    values.some(
      (value) =>
        !Number.isSafeInteger(value) || value < 1 || value > 2147483646,
    )
  ) {
    throw new Error('Invalid rate limit configuration');
  }
}

function bucketKey(namespace: string, value: string, secret: string) {
  return `${namespace}:${createHmac('sha256', secret).update(value).digest('hex')}`;
}

function windowOf(now: Date, windowSeconds: number) {
  const windowMs = windowSeconds * 1000;
  const start = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  return {
    start,
    retryAfter: Math.ceil((start.getTime() + windowMs - now.getTime()) / 1000),
  };
}

export async function consumeRateLimit(
  db: DbExecutor,
  now: Date,
  secret: string,
  buckets: readonly RateLimitBucket[],
  windowSeconds = WINDOW_SECONDS,
): Promise<void> {
  assertConfig(secret, now, [
    windowSeconds,
    ...buckets.map((bucket) => bucket.limit),
  ]);
  const keyed = buckets.flatMap((bucket) => {
    const value =
      bucket.value?.trim() ||
      (bucket.namespace.endsWith(':ip') ? 'unknown' : null);
    return value
      ? [
          {
            key: bucketKey(bucket.namespace, value, secret),
            limit: bucket.limit,
          },
        ]
      : [];
  });
  if (keyed.length === 0) return;
  const { start, retryAfter } = windowOf(now, windowSeconds);
  const counts = await incrementRateLimitBuckets(
    db,
    keyed.map(({ key }) => key),
    start,
  );
  if (
    counts.some((row) =>
      keyed.some(
        (bucket) => bucket.key === row.key && row.count > bucket.limit,
      ),
    )
  ) {
    throw new RateLimitedError(retryAfter);
  }
}

export async function assertBelowLimit(
  db: DbExecutor,
  now: Date,
  secret: string,
  bucket: RateLimitBucket & { readonly value: string },
  windowSeconds = WINDOW_SECONDS,
): Promise<void> {
  assertConfig(secret, now, [windowSeconds, bucket.limit]);
  const { start, retryAfter } = windowOf(now, windowSeconds);
  const count = await readRateLimitBucket(
    db,
    bucketKey(bucket.namespace, bucket.value, secret),
    start,
  );
  if (count >= bucket.limit) throw new RateLimitedError(retryAfter);
}

export interface HiddenMatchSlot {
  readonly release: () => Promise<void>;
}

export type HiddenMatchReservation =
  | { readonly slot: HiddenMatchSlot }
  | { readonly retryAfter: number; readonly firstCapped: boolean };

export async function reserveHiddenMatch(
  db: DbExecutor,
  now: Date,
  secret: string,
  userId: string,
): Promise<HiddenMatchReservation> {
  assertConfig(secret, now, [DUPLICATE_HIDDEN_DAILY_LIMIT]);
  const { start, retryAfter } = kyivDayWindow(now);
  const key = bucketKey(DUPLICATE_HIDDEN_NAMESPACE, userId, secret);
  const [reserved] = await incrementRateLimitBuckets(db, [key], start);
  if (reserved!.count <= DUPLICATE_HIDDEN_DAILY_LIMIT)
    return {
      slot: { release: () => decrementRateLimitBucket(db, key, start) },
    };
  await decrementRateLimitBucket(db, key, start);
  const kept = await readRateLimitBucket(db, key, start);
  if (kept < DUPLICATE_HIDDEN_DAILY_LIMIT)
    return { retryAfter, firstCapped: false };
  const [capped] = await incrementRateLimitBuckets(
    db,
    [bucketKey(DUPLICATE_CAPPED_NAMESPACE, userId, secret)],
    start,
  );
  return { retryAfter, firstCapped: capped!.count === 1 };
}

export async function consumeSearchRateLimit(
  ctx: RequestContext,
  secret: string,
): Promise<void> {
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    secret,
    [
      {
        namespace: 'search:user',
        value: ctx.auth.userId,
        limit: SEARCH_RATE_LIMIT.perUser,
      },
    ],
    SEARCH_RATE_LIMIT.windowSeconds,
  );
}

export async function reserveMfaAttempt(
  db: DbExecutor,
  clock: Clock,
  userId: string,
  secret: string,
) {
  const failureKey = bucketKey('auth:mfa:fail', userId, secret);
  const pendingKey = bucketKey('auth:mfa:pending', userId, secret);
  const unansweredKey = bucketKey('auth:mfa:unanswered', userId, secret);
  const start = await db.transaction(async (tx) => {
    const user = await lockMfaState(tx, userId);
    if (!user?.isActive) throw new UnauthenticatedError();
    const now = clock.now();
    assertConfig(secret, now, [WINDOW_SECONDS]);
    if (user.lockedUntil && user.lockedUntil > now)
      throw new RateLimitedError(
        Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000),
      );
    const window = windowOf(now, WINDOW_SECONDS);
    const failures = await readRateLimitBucket(tx, failureKey, window.start);
    const pending = await readRateLimitBucket(tx, pendingKey, window.start);
    if (failures + pending >= AUTH_LIMITS.mfaFailuresPerUser)
      throw new RateLimitedError(window.retryAfter);
    const unanswered = await readRateLimitBucket(
      tx,
      unansweredKey,
      window.start,
    );
    if (unanswered + pending >= AUTH_LIMITS.mfaUnansweredPerUser)
      throw new RateLimitedError(window.retryAfter, 'AUTH_RATE_LIMITED');
    await incrementRateLimitBuckets(tx, [pendingKey], window.start);
    return window.start;
  });
  let released = false;
  return {
    async release(outcome: 'invalid' | 'success' | 'unanswered' | 'aborted') {
      if (released) throw new Error('MFA attempt already released');
      const result = await db.transaction(async (tx) => {
        const user = await lockMfaState(tx, userId);
        if (!user) throw new UnauthenticatedError();
        await decrementRateLimitBucket(tx, pendingKey, start);
        if (outcome === 'unanswered')
          await incrementRateLimitBuckets(tx, [unansweredKey], start);
        const now = clock.now();
        let lockedUntil = user.lockedUntil;
        let newlyLocked = false;
        if (outcome === 'invalid') {
          const [failure] = await incrementRateLimitBuckets(
            tx,
            [failureKey],
            start,
          );
          if (failure!.count >= AUTH_LIMITS.mfaFailuresPerUser) {
            lockedUntil = new Date(now.getTime() + WINDOW_SECONDS * 1000);
            await setMfaLock(tx, userId, lockedUntil);
            newlyLocked = true;
          }
        }
        return { lockedUntil, newlyLocked };
      });
      released = true;
      return result;
    },
  };
}

export async function consumeAuthRateLimit(
  db: DbExecutor,
  now: Date,
  email: string,
  ip: string | null,
  secret: string,
  config: AuthRateLimitConfig = defaultAuthConfig,
): Promise<void> {
  await consumeRateLimit(
    db,
    now,
    secret,
    [
      {
        namespace: 'auth:email',
        value: email.trim().toLowerCase(),
        limit: config.emailLimit,
      },
      { namespace: 'auth:ip', value: ip, limit: config.ipLimit },
    ],
    config.windowSeconds,
  );
}
