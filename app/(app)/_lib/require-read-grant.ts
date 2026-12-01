import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { safeNextPath } from '@/server/auth/safe-redirect';
import { hasAnyGrant } from '@/server/authz/can';
import type { PermissionCode } from '@/server/authz/permissions';
import { requireSession } from './session';

/** Above every loading boundary, so a role without the read grant gets a real HTTP 404 (VIS-02); a read withheld until aal2 goes to the 2FA step-up instead (D63). */
export async function requireReadGrant(permission: PermissionCode) {
  const ctx = await requireSession();
  if (hasAnyGrant(ctx.auth, permission)) return ctx;
  if (!ctx.auth.mfaWithheld.has(permission)) notFound();
  const next = safeNextPath((await headers()).get('x-pathname'), '');
  redirect(
    next ? `/mfa/verify?next=${encodeURIComponent(next)}` : '/mfa/verify',
  );
}
