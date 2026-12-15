import { apiRequest } from './api-client';
import { meSchema } from './schemas/me';

export const isSameActor = (actorId: string) =>
  apiRequest('/me', { schema: meSchema, background: true }).then(
    (me) => me.user.id === actorId,
    () => false,
  );
