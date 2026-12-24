'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/query-keys';

export type InviteRightCheck = ReturnType<typeof useInviteRightCheck>;

export function useInviteRightCheck(userId: string, onMount: boolean) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<'checking' | 'ready' | 'failed'>(
    'checking',
  );
  const latest = useRef(0);
  const load = useCallback(async () => {
    const run = ++latest.current;
    try {
      const queryKey = queryKeys.settingsUser(userId);
      await queryClient.refetchQueries(
        { queryKey, exact: true },
        { throwOnError: true },
      );
      const paused =
        queryClient.getQueryState(queryKey)?.fetchStatus === 'paused';
      if (run === latest.current) setState(paused ? 'failed' : 'ready');
    } catch {
      if (run === latest.current) setState('failed');
    }
  }, [queryClient, userId]);
  useEffect(() => {
    if (!onMount) return;
    const id = setTimeout(() => void load());
    return () => clearTimeout(id);
  }, [onMount, load]);
  const check = () => {
    setState('checking');
    void load();
  };
  return { state, check };
}

export function InviteRevocationLine({
  check,
  count,
  showZero = false,
}: {
  check: InviteRightCheck;
  count: number;
  showZero?: boolean;
}) {
  const t = useTranslations('settings.users.drawer.inviteRight');
  const tStates = useTranslations('states');
  const tCommon = useTranslations('common');
  if (check.state === 'checking')
    return <span role="status">{tStates('loading')}</span>;
  if (check.state === 'failed')
    return (
      <span role="alert" className="flex flex-wrap items-center gap-2">
        <span className="text-error-text">{tStates('errorTitle')}</span>
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          onClick={check.check}
        >
          {tCommon('retry')}
        </Button>
      </span>
    );
  return count > 0 || showZero ? <>{t('revokeCount', { count })}</> : null;
}
