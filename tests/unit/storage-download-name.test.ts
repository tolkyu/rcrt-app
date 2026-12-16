import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseFileStorage } from '@/server/integrations/storage';

vi.mock('@/server/auth/config', () => ({
  supabaseAuthConfig: () => ({ url: 'https://storage.fixture.test' }),
  supabaseSecretKey: () => 'fixture-key',
}));

const signed = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        Response.json({ signedURL: '/object/sign/cv/v/f?token=abc.def' }),
      ),
    ),
  );

afterEach(() => vi.unstubAllGlobals());

describe('signed read URL download name [CAND-01-3, RFC 6266]', () => {
  it('encodes a non-ASCII file name exactly once', async () => {
    signed();
    const name = 'Шевчук CV & co+1.pdf';
    const url = new URL(
      await createSupabaseFileStorage().createReadUrl('cv', 'v/f', 60, name),
    );
    expect(url.pathname).toBe('/storage/v1/object/sign/cv/v/f');
    expect(url.searchParams.get('token')).toBe('abc.def');
    expect(url.searchParams.get('download')).toBe(name);
    expect(url.search).not.toContain('%25');
  });

  it('adds no download parameter for an inline URL', async () => {
    signed();
    const url = await createSupabaseFileStorage().createReadUrl(
      'cv',
      'v/f',
      60,
      undefined,
    );
    expect(url).toBe(
      'https://storage.fixture.test/storage/v1/object/sign/cv/v/f?token=abc.def',
    );
  });
});
