'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys, routingGroupQueries } from '@/lib/query-keys';
import type {
  SettingsVertical,
  SettingsVerticalList,
} from '@/lib/schemas/vertical';
import { toast } from '@/lib/toast';

const loadSchema = async () =>
  (await import('@/lib/schemas/vertical')).settingsVerticalSchema;

export function AutoRoutingSwitch({
  vertical,
  editable,
}: {
  vertical: SettingsVertical;
  editable: boolean;
}) {
  const t = useTranslations('settings.verticals.autoRouting');
  const tCommon = useTranslations('settings.common');
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const enabled = vertical.autoRoutingEnabled;
  const state = t(enabled ? 'on' : 'off');

  const patch = (change: Partial<SettingsVertical>) =>
    queryClient.setQueryData<SettingsVerticalList>(
      queryKeys.settingsVerticals(),
      (current) =>
        current && {
          items: current.items.map((item) =>
            item.id === vertical.id ? { ...item, ...change } : item,
          ),
        },
    );

  const change = async (next: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const key = queryKeys.settingsVerticals();
    try {
      await queryClient.cancelQueries({ queryKey: key });
      patch({ autoRoutingEnabled: next });
      const saved = await apiRequest(
        `/settings/verticals/${vertical.id}/auto-routing`,
        {
          method: 'PUT',
          body: { enabled: next, expectedVersion: vertical.version },
          schema: loadSchema,
        },
      );
      patch(saved);
      void queryClient.invalidateQueries(routingGroupQueries);
      void queryClient.invalidateQueries({
        queryKey: ['settings', 'priorities', vertical.id],
      });
      toast.success(t('changed'), {
        description: `${saved.name} · ${t(next ? 'on' : 'off')}`,
      });
    } catch (failure) {
      patch({ autoRoutingEnabled: enabled });
      if (failure instanceof ApiError && failure.code === 'STALE_STATE') {
        toast.error(tCommon('conflict'));
        await queryClient.invalidateQueries({ queryKey: key });
      } else toast.error(tCommon('saveFailed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  if (!editable) return <span>{state}</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Switch
        checked={enabled}
        aria-label={`${t('label')}: ${vertical.name}`}
        aria-busy={pending || undefined}
        onCheckedChange={(next) => {
          change(next).catch(() => toast.error(tCommon('saveFailed')));
        }}
      />
      <span aria-hidden="true">{state}</span>
    </span>
  );
}
