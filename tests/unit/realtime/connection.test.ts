import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedHandlers } from '@/lib/realtime-bridge';
import type { RealtimeSession } from '@/lib/schemas/realtime';

type Listener = (message: { payload: unknown }) => void;
type StatusListener = (status: string) => void;

const calls = vi.hoisted(() => ({
  endpoint: '',
  options: null as unknown,
  channels: [] as {
    topic: string;
    config: unknown;
    event: unknown;
    emit: Listener;
    status: StatusListener;
  }[],
  setAuth: vi.fn(async () => undefined),
  removeAllChannels: vi.fn(async () => []),
  disconnect: vi.fn(),
}));

vi.mock('@supabase/realtime-js', () => ({
  REALTIME_SUBSCRIBE_STATES: { SUBSCRIBED: 'SUBSCRIBED' },
  RealtimeClient: class {
    constructor(endpoint: string, options: unknown) {
      calls.endpoint = endpoint;
      calls.options = options;
    }
    setAuth = calls.setAuth;
    removeAllChannels = calls.removeAllChannels;
    disconnect = calls.disconnect;
    channel(topic: string, params: { config: unknown }) {
      const entry = {
        topic,
        config: params.config,
        event: null as unknown,
        emit: (() => undefined) as Listener,
        status: (() => undefined) as StatusListener,
      };
      calls.channels.push(entry);
      const channel = {
        on: (_type: string, filter: unknown, listener: Listener) => {
          entry.event = filter;
          entry.emit = listener;
          return channel;
        },
        subscribe: (listener: StatusListener) => {
          entry.status = listener;
          return channel;
        },
      };
      return channel;
    }
  },
}));

const { connectRealtime } = await import('@/lib/realtime-connection');

const VERTICAL = '7a9b4a58-2f20-4c61-8d0c-6a3c1e5f2b22';
const USER = '3f1c5c0e-7f55-4a54-9d0a-0d6f9c8b1a11';
const session: RealtimeSession = {
  url: 'https://project.supabase.co',
  publishableKey: 'publishable-key',
  accessToken: 'token-1',
  expiresAt: '2026-12-22T11:00:00.000Z',
  topics: [`user:${USER}`, `vertical:${VERTICAL}`],
};

describe('Realtime adapter over a fake client [DG-11]', () => {
  beforeEach(() => {
    calls.channels.length = 0;
    vi.clearAllMocks();
  });

  it('joins every topic as a private channel and forwards change payloads', async () => {
    const onEvent = vi.fn();
    const handlers: FeedHandlers = { onEvent, onResubscribed: vi.fn() };
    await connectRealtime(session, handlers);
    expect(calls.endpoint).toBe('wss://project.supabase.co/realtime/v1');
    expect(calls.channels.map((channel) => channel.topic)).toEqual(
      session.topics,
    );
    for (const channel of calls.channels) {
      expect(channel.config).toEqual({ private: true });
      expect(channel.event).toEqual({ event: 'change' });
    }
    calls.channels[1]!.emit({ payload: { entityId: USER } });
    expect(onEvent).toHaveBeenCalledWith({ entityId: USER });
  });

  it('reports a resubscription only after the first successful join of a topic', async () => {
    const onResubscribed = vi.fn();
    await connectRealtime(session, { onEvent: vi.fn(), onResubscribed });
    const channel = calls.channels[0]!;
    channel.status('SUBSCRIBED');
    channel.status('CHANNEL_ERROR');
    expect(onResubscribed).not.toHaveBeenCalled();
    channel.status('SUBSCRIBED');
    expect(onResubscribed).toHaveBeenCalledTimes(1);
  });

  it('serves the current token to the client and closes cleanly', async () => {
    const connection = await connectRealtime(session, {
      onEvent: vi.fn(),
      onResubscribed: vi.fn(),
    });
    const options = calls.options as {
      accessToken: () => Promise<string>;
      params: { apikey: string };
    };
    expect(options.params).toEqual({ apikey: 'publishable-key' });
    expect(await options.accessToken()).toBe('token-1');
    connection.setAccessToken('token-2');
    expect(await options.accessToken()).toBe('token-2');
    connection.close();
    await vi.waitFor(() => expect(calls.disconnect).toHaveBeenCalledTimes(1));
  });
});
