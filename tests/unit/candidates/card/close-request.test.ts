import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('@/lib/schemas/application');
  vi.resetModules();
  vi.unstubAllGlobals();
});

it('uses the actual held schema loader and sends no request after retirement', async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let loading: () => void = () => undefined;
  const entered = new Promise<void>((resolve) => {
    loading = resolve;
  });
  vi.doMock('@/lib/schemas/application', async () => {
    loading();
    await held;
    return vi.importActual('@/lib/schemas/application');
  });
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  const { closeApplicationRequest } = await import('@/lib/candidate-close');
  let current = true;
  const request = closeApplicationRequest(
    '00000000-0000-4000-8000-000000000001',
    'withdraw',
    { expectedVersion: 1 },
    'key',
    () => current,
  );
  const refused = expect(request).rejects.toMatchObject({ name: 'AbortError' });
  await entered;
  expect(fetchMock).not.toHaveBeenCalled();
  current = false;
  release();
  await refused;
  expect(fetchMock).not.toHaveBeenCalled();
});
