import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { logger } from '../observability/logger';
import { authFailure, type AuthResult } from './auth-failure';
import type { AuthCookieStore } from './cookies';
import { supabaseAuthConfig } from './config';

export interface TotpFactor {
  readonly id: string;
  readonly friendlyName: string | null;
  readonly status: 'verified' | 'unverified';
}

export interface AuthClient {
  verifyMagicLink(tokenHash: string): Promise<{ accessToken: string } | null>;
  googleAuthorizeUrl(redirectTo: string): Promise<string | null>;
  exchangeCode(code: string): Promise<{
    accessToken: string;
    googleEmail: string | null;
    googleEmailVerified: boolean;
  } | null>;
  currentAccessToken(): Promise<string | null>;
  signOut(scope: 'local' | 'others'): Promise<boolean>;
  listTotpFactors(): Promise<AuthResult<TotpFactor[]>>;
  enrollTotp(
    friendlyName: string,
  ): Promise<AuthResult<{ factorId: string; qrCode: string; secret: string }>>;
  verifyTotp(
    factorId: string,
    code: string,
  ): Promise<AuthResult<{ accessToken: string }>>;
}

export function createAuthClient(cookies: AuthCookieStore): AuthClient {
  const { url, publishableKey } = supabaseAuthConfig();
  const client = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => cookies.getAll(),
      setAll: (values) => cookies.setAll(values),
    },
    cookieOptions: { httpOnly: true, sameSite: 'lax', path: '/' },
    auth: { flowType: 'pkce', detectSessionInUrl: false },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }),
    },
  });
  return {
    async verifyMagicLink(tokenHash) {
      const { data, error } = await client.auth.verifyOtp({
        token_hash: tokenHash,
        type: 'magiclink',
      });
      return !error && data.session
        ? { accessToken: data.session.access_token }
        : null;
    },
    async googleAuthorizeUrl(redirectTo) {
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: { prompt: 'select_account' },
        },
      });
      return !error && data.url ? data.url : null;
    },
    async exchangeCode(code) {
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error || !data.session) return null;
      const google = data.session.user.identities?.find(
        (identity) => identity.provider === 'google',
      )?.identity_data;
      return {
        accessToken: data.session.access_token,
        googleEmail: typeof google?.email === 'string' ? google.email : null,
        googleEmailVerified: google?.email_verified === true,
      };
    },
    async currentAccessToken() {
      const { data, error } = await client.auth.getSession();
      return !error && data.session ? data.session.access_token : null;
    },
    async signOut(scope) {
      const { error } = await client.auth.signOut({ scope });
      return error === null;
    },
    async listTotpFactors() {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) return authFailure(error);
      return {
        ok: true,
        value: data.all
          .filter((factor) => factor.factor_type === 'totp')
          .map((factor) => ({
            id: factor.id,
            friendlyName: factor.friendly_name ?? null,
            status: factor.status === 'verified' ? 'verified' : 'unverified',
          })),
      };
    },
    async enrollTotp(friendlyName) {
      const { data, error } = await client.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName,
        issuer: 'Hiring',
      });
      if (error) return authFailure(error);
      return {
        ok: true,
        value: {
          factorId: data.id,
          qrCode: data.totp.qr_code,
          secret: data.totp.secret,
        },
      };
    },
    async verifyTotp(factorId, code) {
      let challenge = await client.auth.mfa.challenge({ factorId });
      if (challenge.error?.name === 'AuthRetryableFetchError') {
        logger.warn(
          { status: challenge.error.status },
          'auth challenge retried',
        );
        challenge = await client.auth.mfa.challenge({ factorId });
      }
      if (challenge.error) return authFailure(challenge.error);
      const { data, error } = await client.auth.mfa.verify({
        factorId,
        challengeId: challenge.data.id,
        code,
      });
      if (error) return authFailure(error);
      return { ok: true, value: { accessToken: data.access_token } };
    },
  };
}
