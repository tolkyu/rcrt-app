import { describe, expect, it } from 'vitest';
import {
  contentSecurityPolicy,
  isTrustedMutation,
} from '@/server/security/http';

const appUrl = 'https://recruiting.example.com';
function mutation(headers: Record<string, string> = {}, method = 'POST') {
  return new Request(`${appUrl}/api/v1/verticals`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('REST mutation CSRF guard', () => {
  it.each([
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
    '',
  ])('rejects non-JSON content type %s even with a matching origin', (type) => {
    expect(
      isTrustedMutation(
        mutation({
          origin: appUrl,
          'x-csrf-protection': '1',
          'content-type': type,
        }),
        appUrl,
      ),
    ).toBe(false);
  });
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'allows %s with matching origin and preflight header',
    (method) => {
      expect(
        isTrustedMutation(
          mutation({ origin: appUrl, 'x-csrf-protection': '1' }, method),
          appUrl,
        ),
      ).toBe(true);
    },
  );
  it.each<Record<string, string>>([
    {},
    { origin: appUrl },
    { 'x-csrf-protection': '1' },
    { origin: 'null', 'x-csrf-protection': '1' },
    { origin: `${appUrl}.evil.test`, 'x-csrf-protection': '1' },
    {
      origin: appUrl,
      'x-csrf-protection': '1',
      'sec-fetch-site': 'cross-site',
    },
    {
      origin: 'https://evil.test',
      host: 'recruiting.example.com',
      'x-forwarded-host': 'recruiting.example.com',
      'x-csrf-protection': '1',
    },
  ])('rejects missing or forged browser protection %j', (headers) => {
    expect(isTrustedMutation(mutation(headers), appUrl)).toBe(false);
  });
  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'allows safe %s without mutation headers',
    (method) => {
      expect(isTrustedMutation(mutation({}, method), appUrl)).toBe(true);
    },
  );
});

describe('CSP', () => {
  it('requires a nonce for scripts and denies embedding and plugins in production', () => {
    const csp = contentSecurityPolicy('test-nonce', false);
    expect(csp).toContain(
      "script-src 'self' 'nonce-test-nonce' 'strict-dynamic';",
    );
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
  it('lets the browser reach only the storage origin for signed uploads and the PDF frame', () => {
    const csp = contentSecurityPolicy(
      'test-nonce',
      false,
      'https://project.supabase.co',
    );
    expect(csp).toContain(
      "connect-src 'self' https://project.supabase.co wss://project.supabase.co;",
    );
    expect(csp).toContain('frame-src https://project.supabase.co;');
    expect(csp).toContain(
      "img-src 'self' data: blob: https://project.supabase.co;",
    );
    expect(csp).toContain("object-src 'none'");
  });
  it('allows the unencrypted socket of a local Supabase stack', () => {
    expect(
      contentSecurityPolicy('n', false, 'http://127.0.0.1:55321'),
    ).toContain(
      "connect-src 'self' http://127.0.0.1:55321 ws://127.0.0.1:55321;",
    );
  });
  it.each([undefined, '', 'not a url', 'javascript:alert(1)', 'ftp://host'])(
    'adds no storage origin for %j',
    (value) => {
      const csp = contentSecurityPolicy('test-nonce', false, value);
      expect(csp).toContain("connect-src 'self';");
      expect(csp).not.toContain('frame-src');
    },
  );
  it('keeps the storage origin without a path or credentials', () => {
    expect(
      contentSecurityPolicy(
        'n',
        false,
        'https://user:pass@project.supabase.co/storage/v1?x=1',
      ),
    ).toContain(
      "connect-src 'self' https://project.supabase.co wss://project.supabase.co;",
    );
  });
  it('permits eval only during local Next development', () => {
    expect(contentSecurityPolicy('test-nonce', true)).toContain('unsafe-eval');
  });
});
