import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Sql } from 'postgres';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { DEMO_USERS, demoId } from '../../server/db/seed/index';

export type ContextRoles = readonly {
  role: string;
  verticalId: string | null;
}[];

export interface ContextOptions {
  readonly roles?: ContextRoles;
  readonly aal?: 'aal1' | 'aal2';
  readonly as?: string;
}

const BASE = new Date(FIXED_CLOCK_ISO).getTime();

export function candidateContextFactory(runtime: () => Sql) {
  let windows = 0;
  return (email: string, options: ContextOptions = {}): RequestContext => {
    const aal = options.aal ?? 'aal2';
    const roles =
      options.roles ?? DEMO_USERS.find((u) => u.email === email)!.roles;
    windows += 1;
    return {
      requestId: randomUUID(),
      ip: null,
      userAgent: null,
      mutationId: null,
      identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
      auth: buildAuthContext({
        userId: (options.as ?? demoId(`user:${email}`)) as UserId,
        roles,
        aal,
        timezone: 'Europe/Kyiv',
      }),
      db: drizzle(runtime(), { schema }),
      clock: fixedClock(new Date(BASE + windows * 60_000)),
    };
  };
}
