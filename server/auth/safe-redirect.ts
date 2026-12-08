import { canonicalCandidateReturnPath } from '@/lib/candidate-return-path';

const AUTH_PATHS =
  /^\/(api|auth|login|invite|mfa|session-expired|dev-login)(\/|$)/;

export function safeNextPath(
  value: string | null | undefined,
  fallback = '/',
): string {
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return fallback;
  if (/\p{Cc}/u.test(value)) return fallback;
  let url: URL;
  try {
    url = new URL(value, 'http://app.invalid');
  } catch {
    return fallback;
  }
  if (
    url.origin !== 'http://app.invalid' ||
    url.pathname.startsWith('//') ||
    AUTH_PATHS.test(url.pathname)
  )
    return fallback;
  return `${url.pathname}${url.search}`;
}

export function safeReturnPath(
  value: string | null | undefined,
  fallback = '/',
): string {
  const accepted = safeNextPath(value, '');
  if (!accepted) return fallback;
  return canonicalCandidateReturnPath(accepted) ?? accepted;
}
