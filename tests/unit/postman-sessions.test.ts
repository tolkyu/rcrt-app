import { afterEach, expect, it, vi } from 'vitest';
import { signInForApi } from '../../tests/postman/sessions';
vi.mock('../../tests/support/demo-auth', () => ({
  magicLinkTokenHash: async () => 'private-link',
  demoTotpCode: async () => 'private-code',
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const privateValue = 'private-marker';
function transport(response: Response) {
  const mock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response('{}', {
        headers: {
          'set-cookie':
            'sb-local-auth-token=' +
            encodeURIComponent(JSON.stringify({ access_token: privateValue })) +
            '; Path=/',
        },
      }),
    )
    .mockResolvedValueOnce(Response.json({ factors: [{ id: privateValue }] }))
    .mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', mock);
  return mock;
}
async function failure(response: Response) {
  const mock = transport(response);
  let message = '';
  try {
    await signInForApi('http://localhost:1', privateValue, true);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    message = error.message;
  }
  expect(message).not.toContain(privateValue);
  expect(message).not.toContain('private-code');
  expect(message).not.toContain('private-link');
  expect(mock).toHaveBeenCalledTimes(3);
  expect(message).toContain('POST MFA_VERIFY status=');
  return message;
}
it.each([
  'MFA_CODE_INVALID',
  'AUTH_RATE_LIMITED',
  'AUTH_UNAVAILABLE',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'SESSION_EXPIRED',
  'USER_DEACTIVATED',
  'MFA_REQUIRED',
  'FORBIDDEN',
  'CSRF_FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'INTERNAL',
])('retains allowlisted problem %s without private metadata', async (code) => {
  const response = Response.json(
    {
      code,
      requestId: privateValue,
      message: privateValue,
      details: { actor: privateValue },
      errors: [{ code: privateValue }],
    },
    {
      status: code === 'RATE_LIMITED' ? 429 : 400,
      headers: { 'x-private': privateValue },
    },
  );
  const message = await failure(response);
  expect(message).toContain('code=' + code);
  expect(message).toMatch(
    /generatedOffsetMs=\d+ sendOffsetMs=\d+ receiveOffsetMs=\d+ durationMs=\d+/,
  );
  expect(message).toContain(
    code === 'RATE_LIMITED' ? 'status=429' : 'status=400',
  );
});
it.each([
  privateValue,
  'MFA_CODE_INVALID\n' + privateValue,
  5,
  null,
  {},
  ['MFA_CODE_INVALID'],
])('maps arbitrary code %j to UNKNOWN', async (code) => {
  expect(await failure(Response.json({ code }, { status: 400 }))).toContain(
    'code=UNKNOWN',
  );
});
it.each([
  '{',
  JSON.stringify({ code: 'MFA_CODE_INVALID', details: 'x'.repeat(5000) }),
  JSON.stringify({ errors: [{ code: 'MFA_CODE_INVALID' }] }),
])('rejects malformed or oversized envelope %i', async (body) => {
  expect(await failure(new Response(body, { status: 400 }))).toContain(
    'code=UNKNOWN',
  );
});
it('handles unreadable stream without exposing its error', async () => {
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error(privateValue));
      },
    }),
    { status: 503 },
  );
  const message = await failure(response);
  expect(message).toContain('status=503 code=UNKNOWN');
});
it('handles clone failure without masking original status', async () => {
  const response = Response.json({ code: 'MFA_CODE_INVALID' }, { status: 400 });
  vi.spyOn(response, 'clone').mockImplementation(() => {
    throw new Error(privateValue);
  });
  expect(await failure(response)).toContain('status=400 code=UNKNOWN');
});
it('keeps non-MFA stages fixed without timing or identity', async () => {
  const mock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json({ code: 'VALIDATION_FAILED' }, { status: 400 }),
    );
  vi.stubGlobal('fetch', mock);
  await expect(
    signInForApi('http://localhost:1', privateValue, false),
  ).rejects.toThrow('POST CONFIRM status=400 code=VALIDATION_FAILED');
  expect(mock).toHaveBeenCalledTimes(1);
});
