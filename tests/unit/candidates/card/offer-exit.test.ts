import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOfferExit } from '@/components/offer/use-offer-exit';
import { queryKeys } from '@/lib/query-keys';
import type { OfferView } from '@/lib/schemas/offer-read';
import { id, version, view } from './offer-harness';

afterEach(cleanup);

const application = {
  id,
  stage: 'OFFER',
  version: 4,
  vacancy: { id },
};

function setup(data: OfferView = view()) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.candidateOffer(id, id), data);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const hook = renderHook(() => useOfferExit(id), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  return { client, invalidate, hook };
}

const live = view({
  state: 'SENT',
  versions: [version({ state: 'SENT' })],
  cancellation: { letterDate: '2030-03-10' },
});
const after = (stage: string, versionNumber = 5) => ({
  ...application,
  stage,
  version: versionNumber,
});

describe('cancellation message after the card left the offer [PIPE-06]', () => {
  it.each(['REJECTED', 'WITHDRAWN', 'POLYGRAPH'])(
    'shows it once the card reads %s, even if the answer was lost',
    (stage) => {
      const { client, hook } = setup(live);
      act(() => hook.result.current.capture(application));
      expect(hook.result.current.noticeFor(application)).toBeUndefined();
      client.setQueryData(queryKeys.candidateOffer(id, id), view());
      act(() => hook.result.current.capture(application));
      expect(hook.result.current.noticeFor(after(stage))).toMatchObject({
        letterDate: '2030-03-10',
      });
    },
  );

  it('hides it after a later change of the application', () => {
    const { hook } = setup(live);
    act(() => hook.result.current.capture(application));
    expect(hook.result.current.noticeFor(after('REJECTED', 6))).toBeUndefined();
    expect(hook.result.current.noticeFor(after('OFFER'))).toBeUndefined();
  });

  it('keeps silent for an offer that was not sent', () => {
    const { hook } = setup();
    act(() => hook.result.current.capture(application));
    expect(hook.result.current.noticeFor(after('REJECTED'))).toBeUndefined();
  });

  it('reads the card again when a dialog closes after a write attempt', () => {
    const { hook, invalidate } = setup(live);
    act(() => hook.result.current.settle());
    expect(invalidate).not.toHaveBeenCalled();
    act(() => hook.result.current.capture(application));
    act(() => hook.result.current.settle());
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.candidate(id),
    });
  });

  it.each([
    ['DECLINED', 'SALARY_MISMATCH'],
    ['SENT', undefined],
  ] as const)('a %s offer preselects %s [OFFER-03]', (state, reason) => {
    const { hook } = setup(
      view({
        versions: [
          version({ state, decline: { reasonCode: 'SALARY_MISMATCH' } }),
        ],
      }),
    );
    expect(hook.result.current.declineReason(id)).toBe(reason);
  });
});
