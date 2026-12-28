import { FEED_RETRY_MS } from './feed-retry';
import { parseChangeEvent, type ChangeEvent } from './realtime-events';
import type { RealtimeSession } from './schemas/realtime';

export { FEED_RETRY_MS };
export const FEED_BUFFER_MS = 250;
export const FEED_JITTER_MS = 500;
export const FEED_REFRESH_MARGIN_MS = 60_000;
export const FEED_MIN_REFRESH_MS = 10_000;
export const FEED_MAX_REFRESH_MS = 3_600_000;

export interface FeedHandlers {
  readonly onEvent: (payload: unknown) => void;
  readonly onResubscribed: () => void;
}

export interface FeedConnection {
  setAccessToken(token: string): void;
  close(): void;
}

export interface FeedDependencies {
  readonly loadSession: () => Promise<RealtimeSession | null>;
  readonly connect: (
    session: RealtimeSession,
    handlers: FeedHandlers,
  ) => Promise<FeedConnection>;
  readonly invalidate: (events: readonly ChangeEvent[]) => void;
  readonly random: () => number;
  readonly invalidateAll: () => void;
  readonly ownMutationId: string;
}

export function startChangeFeed(deps: FeedDependencies): () => void {
  let stopped = false;
  let connection: FeedConnection | null = null;
  let pending: ChangeEvent[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let sessionTimer: ReturnType<typeof setTimeout> | null = null;
  let flushAt = Infinity;

  const flush = () => {
    flushTimer = null;
    flushAt = Infinity;
    const events = pending;
    pending = [];
    deps.invalidate(events);
  };

  const plan = ({ entityType }: ChangeEvent) => {
    const urgent = entityType === 'application';
    if (flushTimer && !urgent) return;
    const wait = urgent
      ? FEED_BUFFER_MS
      : FEED_BUFFER_MS + Math.floor(deps.random() * FEED_JITTER_MS);
    if (Date.now() + wait >= flushAt) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushAt = Date.now() + wait;
    flushTimer = setTimeout(flush, wait);
  };

  const handlers: FeedHandlers = {
    onEvent(payload) {
      const event = parseChangeEvent(payload);
      if (!event || event.mutationId === deps.ownMutationId) return;
      pending.push(event);
      plan(event);
    },
    onResubscribed() {
      deps.invalidateAll();
    },
  };

  const run = (action: () => Promise<void>) => {
    action().catch(() => schedule(action, FEED_RETRY_MS));
  };

  const schedule = (action: () => Promise<void>, delay: number) => {
    if (stopped) return;
    sessionTimer = setTimeout(() => {
      sessionTimer = null;
      run(action);
    }, delay);
  };

  const refreshDelay = (session: RealtimeSession) =>
    Math.min(
      FEED_MAX_REFRESH_MS,
      Math.max(
        FEED_MIN_REFRESH_MS,
        Date.parse(session.expiresAt) - Date.now() - FEED_REFRESH_MARGIN_MS,
      ),
    );

  const refresh = async () => {
    const session = await deps.loadSession();
    if (stopped) return;
    if (!session || session.topics.length === 0) {
      connection?.close();
      connection = null;
      return;
    }
    if (!connection) return;
    connection.setAccessToken(session.accessToken);
    schedule(refresh, refreshDelay(session));
  };

  const open = async () => {
    const session = await deps.loadSession();
    if (stopped || !session || session.topics.length === 0) return;
    const opened = await deps.connect(session, handlers);
    if (stopped) {
      opened.close();
      return;
    }
    connection = opened;
    schedule(refresh, refreshDelay(session));
  };

  run(open);

  return () => {
    stopped = true;
    if (flushTimer) clearTimeout(flushTimer);
    if (sessionTimer) clearTimeout(sessionTimer);
    pending = [];
    connection?.close();
    connection = null;
  };
}
