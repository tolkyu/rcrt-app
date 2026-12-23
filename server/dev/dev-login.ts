import 'server-only';
import type { AuthCookieStore } from '@/server/auth/cookies';
import type { SystemContext } from '@/server/context/request-context';
import { getDb } from '@/server/db';
import { NotFoundError, UnauthenticatedError } from '@/server/http/errors';
import { authDependencies } from '@/server/services/auth/app';
import {
  findActiveDemoUser,
  listDemoUsersWithRoles,
} from '@/server/repositories/user';
import {
  establishSession,
  postSignInPath,
} from '@/server/services/auth/session';
import { totpCode } from './totp';

const DEMO_EMAIL = /^[a-z0-9._-]+@demo$/;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

export function devLoginAvailable(): boolean {
  const url = process.env.SUPABASE_URL;
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.APP_ENV === 'local' &&
    Boolean(url) &&
    loopback.has(new URL(url!).hostname)
  );
}

export async function listDevUsers() {
  if (!devLoginAvailable()) throw new NotFoundError();
  const rows = await listDemoUsersWithRoles(getDb());
  const users = new Map<
    string,
    {
      email: string;
      fullName: string;
      roles: { role: string; vertical: string | null }[];
    }
  >();
  for (const row of rows) {
    const user = users.get(row.email) ?? {
      email: row.email,
      fullName: row.fullName,
      roles: [],
    };
    if (row.role) user.roles.push({ role: row.role, vertical: row.vertical });
    users.set(row.email, user);
  }
  return [...users.values()];
}

export async function devSignIn(
  ctx: SystemContext,
  email: string,
  cookies: AuthCookieStore,
): Promise<{ redirectTo: string }> {
  if (!devLoginAvailable() || !DEMO_EMAIL.test(email))
    throw new NotFoundError();
  if (!(await findActiveDemoUser(ctx.db, email))) throw new NotFoundError();
  const deps = authDependencies;
  const tokenHash = await deps.admin().magicLinkTokenHash(email);
  const client = deps.createClient(cookies);
  let session = tokenHash ? await client.verifyMagicLink(tokenHash) : null;
  if (!session) throw new UnauthenticatedError();
  const secret = process.env.DEV_DEMO_TOTP_SECRET;
  const listed = await client.listTotpFactors();
  const factor = listed.ok
    ? listed.value.find((f) => f.status === 'verified')
    : undefined;
  const raised =
    factor && secret
      ? await client.verifyTotp(factor.id, totpCode(secret))
      : null;
  const elevated = raised?.ok ? raised.value : null;
  if (elevated) session = elevated;
  const { auth } = await establishSession(deps, ctx, {
    accessToken: session.accessToken,
    method: 'DEV',
    cookies,
    client,
    mfaVerified: elevated !== null,
  });
  return { redirectTo: postSignInPath(auth) };
}
