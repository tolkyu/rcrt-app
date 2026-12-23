import { expect, type Page, type WebSocket } from '@playwright/test';
import {
  REALTIME_SUBSCRIBE_STATES,
  RealtimeClient,
} from '@supabase/realtime-js';
import {
  realtimeSessionSchema,
  type RealtimeSession,
} from '../../../lib/schemas/realtime';
import { MUTATION_HEADERS, type E2EUser } from '../../support/e2e-session';
import { withOwner } from '../../support/vacancy-request-db';
import { as } from './pipeline';
import { REALTIME_SESSION_PATH } from './realtime';

const JOINED =
  /"realtime:(?:vertical|user):[0-9a-f-]{36}","phx_reply",\{"status":"ok"/;
const CHANGE = /\{[^{}]*"entityType"[^{}]*\}/;

export interface ChangeFrame {
  entityType: string;
  entityId: string;
  verticalId: string | null;
  mutationId: string | null;
}

export interface Tap {
  opened: WebSocket[];
  received: string[];
  sent: string[];
}

export function tapRealtime(page: Page): Tap {
  const tap: Tap = { opened: [], received: [], sent: [] };
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/realtime/v1/')) return;
    tap.opened.push(socket);
    socket.on('framereceived', ({ payload }) =>
      tap.received.push(payload.toString()),
    );
    socket.on('framesent', ({ payload }) => tap.sent.push(payload.toString()));
  });
  return tap;
}

export const joins = (frames: readonly string[]) =>
  frames.filter((frame) => JOINED.test(frame)).length;

export const waitForJoin = (tap: Tap, topics = 2) =>
  expect.poll(() => joins(tap.received)).toBeGreaterThanOrEqual(topics);

export const changes = (frames: readonly string[]) =>
  frames.flatMap((frame) => {
    const match = CHANGE.exec(frame);
    return match ? [JSON.parse(match[0]) as ChangeFrame] : [];
  });

export const changesFor = (frames: readonly string[], entityId: string) =>
  changes(frames).filter((change) => change.entityId === entityId);

export async function realtimeSession(user: E2EUser): Promise<RealtimeSession> {
  const api = await as(user);
  const response = await api.post(REALTIME_SESSION_PATH, {
    headers: MUTATION_HEADERS,
    data: {},
  });
  expect(response.status()).toBe(200);
  const session = realtimeSessionSchema.parse(await response.json());
  await api.dispose();
  return session;
}

export async function joinTopic(
  session: Pick<RealtimeSession, 'url' | 'publishableKey'>,
  topic: string,
  { token, isPrivate = true }: { token?: string; isPrivate?: boolean },
) {
  const endpoint = new URL('realtime/v1', session.url);
  endpoint.protocol = endpoint.protocol.replace('http', 'ws');
  const client = new RealtimeClient(endpoint.toString(), {
    params: { apikey: session.publishableKey },
    ...(token ? { accessToken: async () => token } : {}),
  });
  if (token) await client.setAuth();
  const received: string[] = [];
  const channel = client
    .channel(topic, { config: { private: isPrivate } })
    .on('broadcast', { event: '*' }, ({ payload }) =>
      received.push(JSON.stringify(payload)),
    );
  const status = await new Promise<string>((resolve) =>
    channel.subscribe((next) => {
      if (next !== REALTIME_SUBSCRIBE_STATES.CLOSED) resolve(next);
    }),
  );
  return {
    status,
    received,
    send: (payload: Record<string, unknown>) =>
      channel.send({ type: 'broadcast', event: 'change', payload }),
    async close() {
      await client.removeAllChannels();
      client.disconnect();
    },
  };
}

export const insertOwnChange = (entityId: string, verticalId: string) =>
  withOwner(
    (sql) =>
      sql`insert into app.change_feed (entity_type, entity_id, kind, vertical_id)
          values ('application', ${entityId}, 'stage_changed', ${verticalId})`,
  );

export const removeOwnChange = (entityId: string) =>
  withOwner(
    (sql) => sql`delete from app.change_feed where entity_id = ${entityId}`,
  );
