'use client';

import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { useRoleLabel } from '@/components/auth/use-role-label';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  useRefreshUserCard,
  userCardMutationKey,
  userInviteRightMutationKey,
  userInviteRightRequest,
} from '@/lib/queries/user-detail';
import { queryKeys } from '@/lib/query-keys';
import type { UserDetail } from '@/lib/schemas/user';
import { toast } from '@/lib/toast';
import { ApiError } from '@/lib/api-client';
import { useNestedDialog } from './invite-dialog-behaviour';
import {
  InviteRevocationLine,
  useInviteRightCheck,
} from './invite-right-check';

export function UserInviteRight({
  detail,
}: {
  detail: UserDetail & { inviteRight: NonNullable<UserDetail['inviteRight']> };
}) {
  const t = useTranslations('settings.users.drawer.inviteRight');
  const tCommon = useTranslations('settings.common');
  const roleLabel = useRoleLabel();
  const labelId = useId();
  const hintId = useId();
  const queryClient = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const fresh = useInviteRightCheck(detail.id, false);
  const refresh = useRefreshUserCard(detail.id);
  const busy =
    useIsMutating({ mutationKey: userCardMutationKey(detail.id) }) > 0;
  const { enabled, pairs, pendingCount } = detail.inviteRight;
  const { contentProps } = useNestedDialog({
    busy,
    close: () => setConfirming(false),
    onFocusHeading: () => trigger.current?.focus(),
    onFocusFallback: () => trigger.current?.focus(),
  });
  const key = queryKeys.settingsUser(detail.id);
  const setEnabled = (value: boolean) =>
    queryClient.setQueryData<UserDetail>(key, (current) =>
      current?.inviteRight
        ? {
            ...current,
            inviteRight: { ...current.inviteRight, enabled: value },
          }
        : current,
    );
  const change = useMutation({
    mutationKey: userInviteRightMutationKey(detail.id),
    mutationFn: (next: boolean) =>
      userInviteRightRequest(detail.id, next, detail.version),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      setEnabled(next);
    },
    onError: (failure, next) => {
      setEnabled(!next);
      toast.error(
        failure instanceof ApiError &&
          (failure.status === 409 || failure.status === 404)
          ? tCommon('conflict')
          : tCommon('saveFailed'),
      );
    },
    onSettled: async () => {
      lock.current = false;
      setConfirming(false);
      await refresh();
    },
  });
  const submit = (next: boolean) => {
    if (lock.current) return;
    lock.current = true;
    change.mutate(next);
  };
  const names = pairs
    .map((pair) => roleLabel(pair.role, pair.vertical.name))
    .join(', ');

  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <h3 id={labelId} className="text-foreground text-sm font-semibold">
          {t('label')}
        </h3>
        <Switch
          ref={trigger}
          checked={enabled}
          disabled={busy}
          aria-labelledby={labelId}
          aria-describedby={hintId}
          onCheckedChange={(next) => {
            if (next) return submit(true);
            setConfirming(true);
            fresh.check();
          }}
        />
      </div>
      <p
        id={hintId}
        className="text-muted-foreground text-xs [overflow-wrap:anywhere]"
      >
        {t('hint', { pairs: names })}
      </p>
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => !busy && setConfirming(open)}
      >
        <AlertDialogContent {...contentProps}>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            {t('offTitle', { name: detail.fullName })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <InviteRevocationLine check={fresh} count={pendingCount} showZero />
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="outline" disabled={busy}>
                {tCommon('cancel')}
              </Button>
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={busy || fresh.state !== 'ready'}
              aria-busy={change.isPending}
              onClick={() => submit(false)}
            >
              {change.isPending ? tCommon('saving') : t('offSubmit')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
