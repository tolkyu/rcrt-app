'use client';

import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { userInviteRequests } from '@/lib/queries/user-detail';
import { queryKeys } from '@/lib/query-keys';
import type { OwnInvitePage } from '@/lib/schemas/invite';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useInvitationFailure } from './use-invitation-failure';

type Invite = OwnInvitePage['items'][number];
type Pages = InfiniteData<OwnInvitePage, string | null>;

export function InvitationActions({
  invite,
  roles,
  className,
}: {
  invite: Invite;
  roles: string;
  className?: string;
}) {
  const t = useTranslations('invitations');
  const tDrawer = useTranslations('settings.users.drawer');
  const tDialog = useTranslations('settings.users.inviteDialog');
  const tCommon = useTranslations('settings.common');
  const queryClient = useQueryClient();
  const onFailure = useInvitationFailure();
  const lock = useRef(false);
  const [confirm, setConfirm] = useState<'revoke' | 'reinvite' | null>(null);
  const key = queryKeys.ownInvites();
  const patch = (row: Invite) =>
    queryClient.setQueryData<Pages>(key, (current) =>
      current
        ? {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.userId === row.userId ? row : item,
              ),
            })),
          }
        : current,
    );
  const actionKey = [...key, 'action'];
  const settle = () => {
    lock.current = false;
    setConfirm(null);
    if (queryClient.isMutating({ mutationKey: actionKey }) > 1) return;
    return queryClient.invalidateQueries({ queryKey: key });
  };

  const resend = useMutation({
    mutationKey: actionKey,
    mutationFn: () => userInviteRequests.resend(invite.userId),
    onSuccess: (sent) => {
      if (sent.delivered)
        toast.success(tDrawer('resendToast', { at: new Date(sent.expiresAt) }));
      else toast.error(tDrawer('resendNotDelivered'));
    },
    onError: onFailure,
    onSettled: settle,
  });
  const revoke = useMutation({
    mutationKey: actionKey,
    mutationFn: () => userInviteRequests.revoke(invite.userId),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: key });
      patch({
        ...invite,
        status: 'REVOKED',
        actions: { resend: false, revoke: false, reinvite: true },
      });
      return { previous: invite };
    },
    onSuccess: () => toast.success(tDrawer('revokeDialog.toast')),
    onError: (failure, _, context) => {
      if (context) patch(context.previous);
      onFailure(failure);
    },
    onSettled: settle,
  });
  const reinvite = useMutation({
    mutationKey: actionKey,
    mutationFn: () => userInviteRequests.reinvite(invite.userId),
    onSuccess: (sent) => {
      if (sent.delivered)
        toast.success(
          tDrawer('reinviteDialog.toast', { at: new Date(sent.expiresAt) }),
        );
      else toast.error(tDrawer('reinviteDialog.notDelivered'));
    },
    onError: onFailure,
    onSettled: settle,
  });
  const busy = resend.isPending || revoke.isPending || reinvite.isPending;
  const submit = (run: () => void) => {
    if (lock.current) return;
    lock.current = true;
    run();
  };
  const label = (action: string) =>
    t('actionLabel', { action, name: invite.fullName });

  if (invite.managedByAdmin)
    return (
      <p className={cn('text-muted-foreground flex text-sm', className)}>
        {t('managedByAdmin')}
      </p>
    );
  const { actions } = invite;
  if (!actions.resend && !actions.revoke && !actions.reinvite) return null;

  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {actions.resend && (
        <Button
          variant="secondary"
          className="h-11 md:h-9"
          disabled={busy}
          aria-busy={resend.isPending}
          aria-label={label(tDrawer('resend'))}
          onClick={() => submit(() => resend.mutate())}
        >
          {resend.isPending ? tDialog('submitting') : tDrawer('resend')}
        </Button>
      )}
      {actions.revoke && (
        <Button
          variant="destructive-soft"
          className="h-11 md:h-9"
          disabled={busy}
          aria-label={label(tDrawer('revoke'))}
          onClick={() => setConfirm('revoke')}
        >
          {tDrawer('revoke')}
        </Button>
      )}
      {actions.reinvite && (
        <Button
          className="h-11 md:h-9"
          disabled={busy}
          aria-label={label(tDrawer('reinvite'))}
          onClick={() => setConfirm('reinvite')}
        >
          {tDrawer('reinvite')}
        </Button>
      )}
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && !busy && setConfirm(null)}
      >
        {confirm && (
          <AlertDialogContent>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {confirm === 'revoke'
                ? tDrawer('revokeDialog.title', { name: invite.fullName })
                : tDrawer('reinviteDialog.title', { name: invite.fullName })}
            </AlertDialogTitle>
            <AlertDialogDescription className="[overflow-wrap:anywhere]">
              {confirm === 'revoke'
                ? tDrawer('revokeDialog.body')
                : tDrawer('reinviteDialog.body', { email: invite.email })}
            </AlertDialogDescription>
            {confirm === 'reinvite' && (
              <p className="text-foreground text-sm [overflow-wrap:anywhere]">
                {tDrawer('reinviteDialog.roles', { roles })}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="outline" disabled={busy}>
                  {tCommon('cancel')}
                </Button>
              </AlertDialogCancel>
              <Button
                variant={confirm === 'revoke' ? 'destructive' : 'default'}
                disabled={busy}
                aria-busy={busy}
                onClick={() =>
                  submit(() =>
                    confirm === 'revoke' ? revoke.mutate() : reinvite.mutate(),
                  )
                }
              >
                {confirm === 'revoke'
                  ? tDrawer('revokeDialog.submit')
                  : tDrawer('reinviteDialog.submit')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
