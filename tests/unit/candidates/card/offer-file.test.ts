import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOfferFile } from '@/components/offer/use-offer-file';
import { openPdfTab } from '@/lib/pdf-tab';
import '@/lib/schemas/candidate-file';
import { queryKeys } from '@/lib/query-keys';
import { id, json, offerId, problem } from './offer-harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const target = { kind: 'letter' as const, id: offerId, versionNo: 2 };
const signed = 'https://files.example.test/letter.pdf?token=1';

function setup(answer: () => Response) {
  const request = vi.fn(async () => answer());
  vi.stubGlobal('fetch', request);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const replace = vi.fn();
  vi.spyOn(window, 'open').mockReturnValue({
    location: { replace },
    close: vi.fn(),
  } as unknown as Window);
  const access = {
    state: { kind: 'readable' as const },
    enabled: () => true,
    capture: () => ({ isCurrent: () => true }),
  };
  const hook = renderHook(() => useOfferFile(id, id, access), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  const open = async () => {
    act(() => hook.result.current.open(target));
    await waitFor(() => expect(hook.result.current.busy).toBeNull());
  };
  return { request, invalidate, replace, hook, open };
}

describe('offer letter file [OFFER-02]', () => {
  it('asks for a new signed URL on each click', async () => {
    const file = setup(() =>
      json({
        url: signed,
        expiresAt: '2030-03-10T09:00:00.000Z',
        disposition: 'inline',
        scanned: false,
      }),
    );
    await file.open();
    await waitFor(() => expect(file.replace).toHaveBeenCalledTimes(1));
    await file.open();
    await waitFor(() => expect(file.replace).toHaveBeenCalledTimes(2));
    expect(file.request).toHaveBeenCalledTimes(2);
  });

  it.each([
    [403, true],
    [404, true],
    [409, true],
    [500, false],
  ])(
    'keeps the error of %s and reads the offer again: %s',
    async (status, again) => {
      const file = setup(() => problem(status, 'INTERNAL'));
      await file.open();
      expect(file.hook.result.current.failed).toMatchObject({ key: offerId });
      const call = {
        queryKey: queryKeys.candidateOffer(id, id),
      };
      if (again) expect(file.invalidate).toHaveBeenCalledWith(call);
      else expect(file.invalidate).not.toHaveBeenCalled();
    },
  );
});

describe('a blocked popup [OFFER-02]', () => {
  it.each([
    ['a signed URL', signed, '_blank'],
    ['a generated file', new Blob(['%PDF']), ''],
  ])('never replaces the app with %s', async (_, source, expected) => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:letter',
      revokeObjectURL: vi.fn(),
    });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.target);
    });
    await openPdfTab(async () => source, 'offer-1.pdf');
    expect(clicked).toEqual([expected]);
  });
});
