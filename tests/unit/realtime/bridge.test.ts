import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FEED_BUFFER_MS,
  FEED_JITTER_MS,
  FEED_RETRY_MS,
  startChangeFeed,
  type FeedConnection,
  type FeedDependencies,
  type FeedHandlers,
} from '@/lib/realtime-bridge';
import type { ChangeEvent } from '@/lib/realtime-events';
import type { RealtimeSession } from '@/lib/schemas/realtime';

const APP = '3f1c5c0e-7f55-4a54-9d0a-0d6f9c8b1a11';
const VERTICAL = '7a9b4a58-2f20-4c61-8d0c-6a3c1e5f2b22';
const OWN = 'c2f6d8f1-0a3b-4a6e-8b1e-2d7a9f0c5e33';
const NOW = new Date('2026-12-22T10:00:00.000Z');

const session = (
  overrides: Partial<RealtimeSession> = {},
): RealtimeSession => ({
  url: 'https://project.supabase.co',
  publishableKey: 'publishable-key',
  accessToken: 'token-1',
  expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
  topics: [`vertical:${VERTICAL}`],
  ...overrides,
});

const payload = (overrides: Record<string, unknown> = {}) => ({
  entityType: 'application',
  entityId: APP,
  verticalId: VERTICAL,
  kind: 'stage_changed',
  mutationId: null,
  at: '2026-12-22T10:00:00.000Z',
  ...overrides,
});

function harness(overrides: Partial<FeedDependencies> = {}) {
  const handlers: { current: FeedHandlers | null } = { current: null };
  const connection = {
    setAccessToken: vi.fn<FeedConnection['setAccessToken']>(),
    close: vi.fn<FeedConnection['close']>(),
  };
  const invalidated: ChangeEvent[][] = [];
  const deps: FeedDependencies = {
    loadSession: vi.fn(async () => session()),
    connect: vi.fn(async (_session, given) => {
      handlers.current = given;
      return connection;
    }),
    invalidate: (events) => invalidated.push([...events]),
    random: vi.fn(() => 0),
    invalidateAll: vi.fn(),
    ownMutationId: OWN,
    ...overrides,
  };
  return { deps, handlers, connection, invalidated };
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}

describe('change feed bridge [ADR-007, PERF-03]', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects with the session and buffers a burst into one invalidation', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    expect(h.deps.connect).toHaveBeenCalledWith(session(), expect.anything());
    h.handlers.current!.onEvent(payload());
    h.handlers.current!.onEvent(payload({ kind: 'created' }));
    expect(h.invalidated).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS);
    expect(h.invalidated).toHaveLength(1);
    expect(h.invalidated[0]).toHaveLength(2);
    stop();
  });

  it.each(['candidate', 'vacancy'])(
    'delays a %s burst by one random jitter',
    async (entityType) => {
      const random = vi.fn(() => 0.5);
      const h = harness({ random });
      const stop = startChangeFeed(h.deps);
      await settle();
      h.handlers.current!.onEvent(payload({ entityType }));
      h.handlers.current!.onEvent(payload({ entityType }));
      await vi.advanceTimersByTimeAsync(
        FEED_BUFFER_MS + FEED_JITTER_MS / 2 - 1,
      );
      expect(h.invalidated).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(h.invalidated).toHaveLength(1);
      expect(random).toHaveBeenCalledTimes(1);
      stop();
    },
  );

  it('passes the burst of a vacancy delete to one invalidation', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onEvent(
      payload({ entityType: 'vacancy', kind: 'updated' }),
    );
    for (let index = 0; index < 500; index += 1)
      h.handlers.current!.onEvent(
        payload({ entityId: randomUUID(), kind: 'vacancy_changed' }),
      );
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS);
    expect(h.invalidated).toHaveLength(1);
    expect(h.invalidated[0]).toHaveLength(501);
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS + FEED_JITTER_MS);
    expect(h.invalidated).toHaveLength(1);
    stop();
  });

  it('keeps the application speed, also after a delayed event', async () => {
    const random = vi.fn(() => 0.999);
    const h = harness({ random });
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onEvent(payload());
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS);
    expect(h.invalidated).toHaveLength(1);
    expect(random).not.toHaveBeenCalled();
    h.handlers.current!.onEvent(payload({ entityType: 'vacancy' }));
    await vi.advanceTimersByTimeAsync(10);
    h.handlers.current!.onEvent(payload());
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS);
    expect(h.invalidated).toHaveLength(2);
    expect(h.invalidated[1]).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS + FEED_JITTER_MS);
    expect(h.invalidated).toHaveLength(2);
    stop();
  });

  it('ignores the echo of this tab and malformed payloads', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onEvent(payload({ mutationId: OWN }));
    h.handlers.current!.onEvent({ entityType: 'application' });
    h.handlers.current!.onEvent(null);
    h.handlers.current!.onEvent(payload({ entityId: 'not-a-uuid' }));
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS * 2);
    expect(h.invalidated).toHaveLength(0);
    stop();
  });

  it('keeps events of another tab of the same user', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onEvent(
      payload({ mutationId: '9d4b3c1a-5a7e-4f0b-9c2d-1e8f7a6b5c44' }),
    );
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS);
    expect(h.invalidated).toHaveLength(1);
    stop();
  });

  it('invalidates every active query after a reconnect', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onResubscribed();
    expect(h.deps.invalidateAll).toHaveBeenCalledTimes(1);
    stop();
  });

  it('opens no connection when the server grants no topics', async () => {
    const h = harness({
      loadSession: vi.fn(async () => session({ topics: [] })),
    });
    const stop = startChangeFeed(h.deps);
    await settle();
    expect(h.deps.connect).not.toHaveBeenCalled();
    stop();
  });

  it('opens no connection and does not retry after session loss', async () => {
    const h = harness({ loadSession: vi.fn(async () => null) });
    const stop = startChangeFeed(h.deps);
    await vi.advanceTimersByTimeAsync(FEED_RETRY_MS * 3);
    expect(h.deps.loadSession).toHaveBeenCalledTimes(1);
    expect(h.deps.connect).not.toHaveBeenCalled();
    stop();
  });

  it('retries a failed session request and a failed connection', async () => {
    const load = vi
      .fn<FeedDependencies['loadSession']>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(session());
    const h = harness({ loadSession: load });
    const connect = vi
      .fn<FeedDependencies['connect']>()
      .mockRejectedValueOnce(new Error('chunk'))
      .mockImplementation(h.deps.connect);
    const stop = startChangeFeed({ ...h.deps, connect });
    await settle();
    expect(connect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FEED_RETRY_MS);
    expect(connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(FEED_RETRY_MS);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(h.handlers.current).not.toBeNull();
    stop();
  });

  it.each([
    ['session loss', null],
    ['roles revoked', session({ topics: [] })],
  ])(
    'closes the connection and stops renewing after %s',
    async (_name, next) => {
      const load = vi
        .fn<FeedDependencies['loadSession']>()
        .mockResolvedValueOnce(
          session({
            expiresAt: new Date(NOW.getTime() + 120_000).toISOString(),
          }),
        )
        .mockResolvedValue(next);
      const h = harness({ loadSession: load });
      const stop = startChangeFeed(h.deps);
      await settle();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h.connection.close).toHaveBeenCalledTimes(1);
      expect(h.connection.setAccessToken).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(FEED_RETRY_MS * 3);
      expect(load).toHaveBeenCalledTimes(2);
      stop();
      expect(h.connection.close).toHaveBeenCalledTimes(1);
    },
  );

  it('swaps the access token before the old one expires', async () => {
    const tokens = [
      session({ expiresAt: new Date(NOW.getTime() + 120_000).toISOString() }),
      session({ accessToken: 'token-2' }),
    ];
    const load = vi
      .fn<FeedDependencies['loadSession']>()
      .mockImplementation(async () => tokens.shift() ?? session());
    const h = harness({ loadSession: load });
    const stop = startChangeFeed(h.deps);
    await settle();
    expect(h.connection.setAccessToken).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.connection.setAccessToken).toHaveBeenCalledWith('token-2');
    stop();
  });

  it('does not loop when the client clock is far behind the token [PERF-03]', async () => {
    const load = vi
      .fn<FeedDependencies['loadSession']>()
      .mockImplementation(async () =>
        session({
          expiresAt: new Date(NOW.getTime() + 40 * 86_400_000).toISOString(),
        }),
      );
    const stop = startChangeFeed(harness({ loadSession: load }).deps);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
  });

  it('closes the connection, drops buffered events and stops timers on unmount', async () => {
    const h = harness();
    const stop = startChangeFeed(h.deps);
    await settle();
    h.handlers.current!.onEvent(payload());
    stop();
    await vi.advanceTimersByTimeAsync(FEED_BUFFER_MS * 4);
    expect(h.connection.close).toHaveBeenCalledTimes(1);
    expect(h.invalidated).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes a connection that finishes opening after unmount', async () => {
    let release: (value: FeedConnection) => void = () => undefined;
    const late = new Promise<FeedConnection>((resolve) => {
      release = resolve;
    });
    const h = harness({ connect: vi.fn(() => late) });
    const stop = startChangeFeed(h.deps);
    await settle();
    stop();
    release(h.connection);
    await settle();
    expect(h.connection.close).toHaveBeenCalledTimes(1);
  });
});
