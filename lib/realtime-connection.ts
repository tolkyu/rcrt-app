import {
  REALTIME_SUBSCRIBE_STATES,
  RealtimeClient,
} from '@supabase/realtime-js';
import type { FeedConnection, FeedHandlers } from './realtime-bridge';
import type { RealtimeSession } from './schemas/realtime';

export async function connectRealtime(
  session: RealtimeSession,
  handlers: FeedHandlers,
): Promise<FeedConnection> {
  let token = session.accessToken;
  const endpoint = new URL('realtime/v1', session.url);
  endpoint.protocol = endpoint.protocol.replace('http', 'ws');
  const client = new RealtimeClient(endpoint.toString(), {
    params: { apikey: session.publishableKey },
    accessToken: async () => token,
  });
  await client.setAuth();
  for (const topic of session.topics) {
    let joined = false;
    client
      .channel(topic, { config: { private: true } })
      .on('broadcast', { event: 'change' }, ({ payload }) =>
        handlers.onEvent(payload),
      )
      .subscribe((status) => {
        if (status !== REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) return;
        if (joined) handlers.onResubscribed();
        joined = true;
      });
  }
  return {
    setAccessToken(next) {
      token = next;
      client.setAuth().catch(() => undefined);
    },
    close() {
      client
        .removeAllChannels()
        .then(() => client.disconnect())
        .catch(() => undefined);
    },
  };
}
