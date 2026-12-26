'use client';

import {
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { ApiError, apiRequest } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import { queryKeys } from '@/lib/query-keys';
import type {
  PolygraphLocation,
  PolygraphLocationList,
} from '@/lib/schemas/polygraph-location';
import { toast } from '@/lib/toast';

const TOGGLE_KEY = ['polygraph-locations', 'toggle'] as const;

export const loadPlaceSchema = async () =>
  (await import('@/lib/schemas/polygraph-location')).polygraphLocationSchema;

export function storePlace(queryClient: QueryClient, saved: PolygraphLocation) {
  queryClient.setQueryData<PolygraphLocationList>(
    queryKeys.settingsPolygraphLocations(),
    (current) =>
      current && {
        items: [
          ...current.items.filter((item) => item.id !== saved.id),
          saved,
        ].sort((a, b) => a.name.localeCompare(b.name, 'uk')),
      },
  );
}

export function refreshPlaces(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: queryKeys.settingsPolygraphLocations(),
    }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.polygraphLocations(),
    }),
  ]);
}

export const isOutcomeUnknown = (error: unknown) =>
  !(error instanceof ApiError) || error.status >= 500;

export async function fetchFreshPlace(queryClient: QueryClient, id: string) {
  try {
    await queryClient.refetchQueries(
      { queryKey: queryKeys.settingsPolygraphLocations() },
      { throwOnError: true },
    );
  } catch {
    return undefined;
  }
  void queryClient.invalidateQueries({
    queryKey: queryKeys.polygraphLocations(),
  });
  return queryClient
    .getQueryData<PolygraphLocationList>(queryKeys.settingsPolygraphLocations())
    ?.items.find((item) => item.id === id);
}

interface ToggleVariables {
  readonly place: PolygraphLocation;
  readonly isActive: boolean;
}

export function usePlaceToggle(onMfaRequired: () => void) {
  const t = useTranslations('settings.polygraphPlaces');
  const tCommon = useTranslations('settings.common');
  const queryClient = useQueryClient();
  const keys = useRef(new Map<string, ReturnType<typeof createAttemptKeys>>());
  const locks = useRef(new Set<string>());
  const pending = new Map(
    useMutationState({
      filters: { mutationKey: TOGGLE_KEY, status: 'pending' },
      select: (mutation) => mutation.state.variables as ToggleVariables,
    }).map(({ place, isActive }) => [place.id, isActive]),
  );
  const keysFor = (id: string) => {
    const known = keys.current.get(id) ?? createAttemptKeys();
    keys.current.set(id, known);
    return known;
  };
  const done = (place: PolygraphLocation) =>
    toast.success(
      t(place.isActive ? 'toast.enabled' : 'toast.disabled', {
        name: place.name,
      }),
    );

  const mutation = useMutation({
    mutationKey: TOGGLE_KEY,
    mutationFn: ({ place, isActive }: ToggleVariables) => {
      const body = { expectedVersion: place.version, isActive };
      return apiRequest(`/settings/polygraph-locations/${place.id}`, {
        method: 'PATCH',
        body,
        headers: { 'Idempotency-Key': keysFor(place.id).keyFor(body) },
        schema: loadPlaceSchema,
      });
    },
    onSuccess: (saved) => {
      storePlace(queryClient, saved);
      done(saved);
      void refreshPlaces(queryClient);
    },
    onError: async (error, { place, isActive }) => {
      const code = error instanceof ApiError ? error.code : null;
      if (code === 'MFA_REQUIRED') return onMfaRequired();
      if (code === 'RATE_LIMITED') return void toast.error(t('rateLimited'));
      if (isOutcomeUnknown(error)) {
        void refreshPlaces(queryClient);
        return void toast.error(t('unconfirmed'));
      }
      if (code !== 'STALE_STATE')
        return void toast.error(tCommon('saveFailed'));
      const fresh = await fetchFreshPlace(queryClient, place.id);
      if (!fresh) toast.error(tCommon('saveFailed'));
      else if (fresh.isActive === isActive) done(fresh);
      else toast.error(tCommon('conflict'));
    },
    onSettled: (_data, _error, { place }) => locks.current.delete(place.id),
  });

  return {
    pending,
    toggle(place: PolygraphLocation) {
      if (locks.current.has(place.id)) return;
      locks.current.add(place.id);
      mutation.mutate({ place, isActive: !place.isActive });
    },
  };
}
