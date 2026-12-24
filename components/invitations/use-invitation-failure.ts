'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api-client';
import { toast } from '@/lib/toast';

export function useInvitationFailure() {
  const t = useTranslations('invitations');
  const tCommon = useTranslations('settings.common');
  const router = useRouter();
  return (failure: Error) => {
    if (failure instanceof ApiError && failure.code === 'RATE_LIMITED')
      return toast.error(t('errors.limit'));
    if (failure instanceof ApiError && failure.status === 409)
      return toast.error(tCommon('conflict'));
    if (
      failure instanceof ApiError &&
      (failure.status === 404 || failure.status === 403)
    ) {
      toast.error(t('gone'));
      return router.refresh();
    }
    toast.error(tCommon('saveFailed'));
  };
}
