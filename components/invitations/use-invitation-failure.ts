'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';

export const isAccessLost = (failure: unknown) =>
  failure instanceof ApiError &&
  (failure.status === 404 || failure.status === 403);

export function useLeaveInvitations() {
  const t = useTranslations('invitations');
  const router = useRouter();
  const queryClient = useQueryClient();
  return () => {
    toast.error(t('gone'));
    void queryClient.resetQueries({ queryKey: queryKeys.ownInvites() });
    router.refresh();
  };
}

export function useInvitationFailure() {
  const t = useTranslations('invitations');
  const tCommon = useTranslations('settings.common');
  const leave = useLeaveInvitations();
  return (failure: Error) => {
    if (failure instanceof ApiError && failure.code === 'RATE_LIMITED')
      return toast.error(t('errors.limit'));
    if (failure instanceof ApiError && failure.status === 409)
      return toast.error(tCommon('conflict'));
    if (isAccessLost(failure)) return leave();
    toast.error(tCommon('saveFailed'));
  };
}
