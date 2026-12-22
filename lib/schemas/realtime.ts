import { z } from 'zod';

export const REALTIME_TOPIC_PATTERN =
  /^(?:user|vertical):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const realtimeSessionSchema = z
  .object({
    url: z.url(),
    publishableKey: z.string().min(1),
    accessToken: z.string().min(1),
    expiresAt: z.iso.datetime(),
    topics: z.array(z.string().regex(REALTIME_TOPIC_PATTERN)).max(64),
  })
  .meta({ id: 'RealtimeSession' });
export type RealtimeSession = z.infer<typeof realtimeSessionSchema>;
