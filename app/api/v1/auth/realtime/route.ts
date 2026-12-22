import { emptyRequestSchema } from '@/lib/schemas/auth';
import { realtimeSessionSchema } from '@/lib/schemas/realtime';
import {
  authDependencies,
  defineAuthenticatedAuthRoute,
} from '@/server/services/auth/app';
import { issueRealtimeSession } from '@/server/services/realtime-session';

export const runtime = 'nodejs';
export const POST = defineAuthenticatedAuthRoute(
  {
    path: '/auth/realtime',
    operationId: 'getRealtimeSession',
    summary:
      'Short-lived access token and the private change-feed topics the caller may subscribe to',
    tags: ['Auth'],
    body: emptyRequestSchema,
    response: realtimeSessionSchema,
    errors: [401, 429],
  },
  (ctx, _body, cookies) => issueRealtimeSession(authDependencies, ctx, cookies),
);
