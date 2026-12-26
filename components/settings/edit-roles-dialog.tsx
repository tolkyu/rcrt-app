'use client';

import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { excludesInviting, revokedByRemovingRoles } from '@/lib/invite-rules';
import { useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api-client';
import { settingsVerticalsQuery } from '@/lib/queries/settings';
import {
  openApplicationsQuery,
  openPolygraphsQuery,
  settingsUsersKey as usersKey,
  updateUserRolesRequest,
  useAdoptUserVersion,
  useRefreshUserCard,
  userReassignMutationKey,
  userRolesMutationKey,
} from '@/lib/queries/user-detail';
import { isPolygraphHrAssignment } from '@/lib/polygraph-options';
import { queryKeys } from '@/lib/query-keys';
import {
  diffRoleAssignments,
  roleAssignmentKey,
  type RoleAssignmentRef,
} from '@/lib/role-diff';
import {
  isAdminAssignment,
  isSourcerAssignment,
  sortRoles,
  type RoleView,
} from '@/lib/roles';
import type { UserDetail, UserPage, UserStatus } from '@/lib/schemas/user';
import { toast } from '@/lib/toast';
import { useNestedDialog } from './invite-dialog-behaviour';
import {
  InviteRevocationLine,
  useInviteRightCheck,
} from './invite-right-check';
import { OpenApplicationsSection } from './open-applications-section';
import { OpenPolygraphsSection } from './open-polygraphs-section';
import { RoleChips } from './role-chips';
import { RoleMatrix, parseRoleKey, roleKey } from './role-matrix';

const INVITEE_STATUSES = new Set<UserStatus>([
  'INVITED',
  'INVITE_EXPIRED',
  'REVOKED',
]);
type InlineError = 'rolesInvalid' | 'unchanged';
type Assignment = RoleAssignmentRef & RoleView;

const withUserRoles = (
  data: InfiniteData<UserPage> | undefined,
  id: string,
  roles: UserDetail['roles'],
) =>
  data && {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((user) =>
        user.id === id ? { ...user, roles } : user,
      ),
    })),
  };

export function EditRolesDialog({
  detail,
  isSelf,
  canListVerticals,
  onClose,
  onFocusHeading,
  onFocusTrigger,
}: {
  detail: UserDetail;
  isSelf: boolean;
  canListVerticals: boolean;
  onClose: () => void;
  onFocusHeading: () => void;
  onFocusTrigger: () => void;
}) {
  const t = useTranslations('settings.users.drawer.rolesDialog');
  const tDrawer = useTranslations('settings.users.drawer');
  const tMatrix = useTranslations('settings.users.roleMatrix');
  const tCommon = useTranslations('settings.common');
  const tClose = useTranslations('common');
  const queryClient = useQueryClient();
  const refresh = useRefreshUserCard(detail.id);
  const adoptVersion = useAdoptUserVersion(detail.id);
  const verticals = useQuery({
    ...settingsVerticalsQuery(),
    enabled: canListVerticals,
  });
  const errorId = useId();
  const addedId = `${errorId}-added`;
  const removedId = `${errorId}-removed`;
  const submitRef = useRef<HTMLButtonElement>(null);
  const [initial] = useState<readonly Assignment[]>(() =>
    detail.roles.map((r) => ({
      role: r.role,
      verticalId: r.vertical?.id ?? null,
      vertical: r.vertical,
    })),
  );
  const [version] = useState(detail.version);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(initial.map(roleAssignmentKey)),
  );
  const [error, setError] = useState<InlineError | null>(null);
  const [confirming, setConfirming] = useState(false);
  const mutationKey = userRolesMutationKey(detail.id);
  const handingOver =
    useIsMutating({ mutationKey: userReassignMutationKey(detail.id) }) > 0;
  const busy = useIsMutating({ mutationKey }) > 0 || handingOver;

  const close = () => {
    if (busy) return;
    onClose();
  };
  const { focusHeadingRef: dialogFocusRef, contentProps: dialogProps } =
    useNestedDialog({
      busy,
      close,
      onFocusHeading,
      onFocusFallback: onFocusTrigger,
    });
  const { focusHeadingRef: confirmFocusRef, contentProps: confirmProps } =
    useNestedDialog({
      busy,
      close: () => setConfirming(false),
      onFocusHeading,
    });

  const names = new Map<string, string>();
  for (const v of [
    ...initial.flatMap((r) => (r.vertical ? [r.vertical] : [])),
    ...(verticals.data?.items ?? []),
  ])
    names.set(v.id, v.name);
  const next: Assignment[] = sortRoles(
    [...selected].map((key) => {
      const { role, verticalId } = parseRoleKey(key);
      const name = verticalId ? names.get(verticalId) : undefined;
      return {
        role,
        verticalId,
        vertical: verticalId && name ? { id: verticalId, name } : null,
      };
    }),
  );
  const { added, removed } = diffRoleAssignments(initial, next);
  const changed = added.length > 0 || removed.length > 0;
  const gated = Boolean(detail.inviteRight?.enabled);
  const fresh = useInviteRightCheck(detail.id, gated);
  const revokedInvitations =
    gated && detail.inviteRight
      ? revokedByRemovingRoles(detail.inviteRight, next)
      : 0;
  const addsExclusion = gated && removed.length === 0 && excludesInviting(next);
  const unchecked = addsExclusion && fresh.state !== 'ready';
  const losesSourcing = removed.some(isSourcerAssignment);
  const openApplications = useQuery({
    ...openApplicationsQuery(
      detail.id,
      next
        .filter(isSourcerAssignment)
        .flatMap(({ verticalId }) => (verticalId ? [verticalId] : [])),
    ),
    enabled: losesSourcing,
  });
  const losesPolygraphs = removed.some(isPolygraphHrAssignment);
  const openPolygraphs = useQuery({
    ...openPolygraphsQuery(
      detail.id,
      next
        .filter(isPolygraphHrAssignment)
        .flatMap(({ verticalId }) => (verticalId ? [verticalId] : [])),
    ),
    enabled: losesPolygraphs,
  });
  const blocked = [
    losesSourcing && openApplications,
    losesPolygraphs && openPolygraphs,
  ].some((work) => work && (work.isLoading || (work.data?.total ?? 0) > 0));
  const holdsAdmin = initial.some(isAdminAssignment);
  const adminLock = !holdsAdmin
    ? null
    : isSelf
      ? tMatrix('selfAdminLocked')
      : detail.lastActiveAdmin
        ? tMatrix('lastAdminLocked')
        : null;
  const locked = new Map<string, string>(
    adminLock ? [[roleKey('ADMIN', null), adminLock] as const] : [],
  );

  const detailKey = queryKeys.settingsUser(detail.id);
  const finish = () => {
    dialogFocusRef.current = true;
    confirmFocusRef.current = true;
    setConfirming(false);
    onClose();
  };
  const save = useMutation({
    mutationKey,
    mutationFn: (roles: readonly Assignment[]) =>
      updateUserRolesRequest(
        detail.id,
        roles.map(({ role, verticalId }) => ({ role, verticalId })),
        version,
      ),
    onMutate: async (roles) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: detailKey, exact: true }),
        queryClient.cancelQueries({ queryKey: usersKey }),
      ]);
      const previous = queryClient.getQueryData<UserDetail>(detailKey);
      const lists = queryClient
        .getQueriesData<InfiniteData<UserPage>>({ queryKey: usersKey })
        .map(([key, data]) => ({
          key,
          roles: data?.pages
            .flatMap((page) => page.items)
            .find((user) => user.id === detail.id)?.roles,
        }));
      const nextRoles = roles.map(({ role, vertical }) => ({ role, vertical }));
      if (previous)
        queryClient.setQueryData<UserDetail>(detailKey, {
          ...previous,
          roles: nextRoles,
        });
      queryClient.setQueriesData<InfiniteData<UserPage>>(
        { queryKey: usersKey },
        (data) => withUserRoles(data, detail.id, nextRoles),
      );
      return { previous, lists };
    },
    onSuccess: (updated, roles) => {
      adoptVersion(updated.version, {
        roles: roles.map(({ role, vertical }) => ({ role, vertical })),
      });
      toast.success(t('toast'));
      finish();
    },
    onError: (failure, _roles, context) => {
      if (context?.previous)
        queryClient.setQueryData(detailKey, context.previous);
      for (const snapshot of context?.lists ?? []) {
        const roles = snapshot.roles;
        if (roles)
          queryClient.setQueryData<InfiniteData<UserPage>>(
            snapshot.key,
            (data) => withUserRoles(data, detail.id, roles),
          );
      }
      setConfirming(false);
      if (failure instanceof ApiError && failure.status === 400) {
        setError(
          failure.code === 'ROLES_UNCHANGED' ? 'unchanged' : 'rolesInvalid',
        );
        return;
      }
      if (
        failure instanceof ApiError &&
        (failure.status === 409 || failure.status === 404)
      ) {
        toast.error(
          failure.code === 'SELF_ADMIN_REMOVAL'
            ? tMatrix('selfAdminLocked')
            : failure.code === 'LAST_ADMIN'
              ? t('errors.lastAdmin')
              : failure.code === 'USER_HAS_OPEN_WORK'
                ? t('errors.openWork')
                : tCommon('conflict'),
        );
        finish();
        return;
      }
      toast.error(tCommon('saveFailed'));
    },
    onSettled: () =>
      Promise.all([
        refresh(),
        isSelf && queryClient.invalidateQueries({ queryKey: queryKeys.me() }),
      ]),
  });
  const pending = save.isPending;

  const toggle = (key: string, on: boolean) => {
    setSelected((current) => {
      const updated = new Set(current);
      if (on) updated.add(key);
      else updated.delete(key);
      return updated;
    });
    setError(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !changed || blocked || unchecked) return;
    if (removed.length > 0) {
      if (gated) fresh.check();
      return setConfirming(true);
    }
    save.mutate(next);
  };

  const invitee = INVITEE_STATUSES.has(detail.status);
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && close()}>
        <DialogContent
          closeLabel={tClose('close')}
          className="max-md:scroll-pb-40 md:w-[min(44rem,calc(100vw-2rem))]"
          {...dialogProps}
        >
          <DialogTitle className="[overflow-wrap:anywhere]">
            {t('title', { name: detail.fullName })}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <fieldset
              disabled={pending}
              className="flex min-w-0 flex-col gap-2"
              aria-describedby={error ? errorId : undefined}
            >
              <legend className="sr-only">{tDrawer('rolesTitle')}</legend>
              <RoleMatrix
                verticals={verticals.data?.items ?? []}
                verticalsState={
                  verticals.data
                    ? 'success'
                    : verticals.isError || !canListVerticals
                      ? 'error'
                      : 'pending'
                }
                onRetryVerticals={() => void verticals.refetch()}
                canManageVerticals={canListVerticals}
                selected={selected}
                onToggle={toggle}
                invalid={error !== null}
                locked={locked}
              />
              {error && (
                <p
                  id={errorId}
                  role="alert"
                  className="text-error-text text-sm"
                >
                  {t(`errors.${error}`)}
                </p>
              )}
            </fieldset>
            <div aria-live="polite" className="flex flex-col gap-2 text-sm">
              {!changed && (
                <p className="text-muted-foreground">{t('noChanges')}</p>
              )}
              {added.length > 0 && (
                <div aria-atomic="true" className="flex flex-col gap-1">
                  <span id={addedId} className="text-foreground font-medium">
                    {t('added')}
                  </span>
                  <RoleChips roles={added} namedGlobal labelledBy={addedId} />
                </div>
              )}
              {removed.length > 0 && (
                <div aria-atomic="true" className="flex flex-col gap-1">
                  <span id={removedId} className="text-foreground font-medium">
                    {t('removed')}
                  </span>
                  <RoleChips
                    roles={removed}
                    tone="removed"
                    namedGlobal
                    labelledBy={removedId}
                  />
                </div>
              )}
              {addsExclusion && (
                <p className="text-foreground">
                  <InviteRevocationLine
                    check={fresh}
                    count={revokedInvitations}
                  />
                </p>
              )}
              {changed && selected.size === 0 && (
                <p className="text-warning-text flex items-start gap-2">
                  <TriangleAlert
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {invitee ? t('invitedNoRoles') : t('lastRoleWarning')}
                </p>
              )}
            </div>
            {losesSourcing && (
              <OpenApplicationsSection
                userId={detail.id}
                query={openApplications}
              />
            )}
            {losesPolygraphs && (
              <OpenPolygraphsSection
                userId={detail.id}
                query={openPolygraphs}
              />
            )}
            <div className="border-border bg-surface sticky -bottom-[max(1.5rem,env(safe-area-inset-bottom))] -mx-6 -mb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col gap-2 border-t px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end md:static md:m-0 md:border-t-0 md:p-0">
              <Button
                type="button"
                variant="outline"
                className="h-12 sm:h-10"
                onClick={close}
                disabled={pending || handingOver}
              >
                {tCommon('cancel')}
              </Button>
              <Button
                ref={submitRef}
                type="submit"
                className="h-12 sm:h-10"
                disabled={pending || !changed || blocked || unchecked}
                aria-busy={pending}
              >
                {pending ? tCommon('saving') : t('submit')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (busy) return;
          confirmFocusRef.current = false;
          setConfirming(open);
        }}
      >
        <AlertDialogContent
          {...confirmProps}
          onCloseAutoFocus={(event) => {
            if (confirmFocusRef.current)
              return confirmProps.onCloseAutoFocus(event);
            event.preventDefault();
            submitRef.current?.focus();
          }}
        >
          <AlertDialogTitle>
            {t('confirmTitle', { count: removed.length })}
          </AlertDialogTitle>
          <AlertDialogDescription className="[overflow-wrap:anywhere]">
            {t('confirmBody', { name: detail.fullName, count: removed.length })}
          </AlertDialogDescription>
          <RoleChips roles={removed} tone="removed" namedGlobal />
          {gated && (
            <p className="text-foreground text-sm empty:hidden">
              <InviteRevocationLine check={fresh} count={revokedInvitations} />
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="outline" disabled={busy}>
                {tCommon('cancel')}
              </Button>
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={busy || (gated && fresh.state !== 'ready')}
              aria-busy={pending}
              onClick={() => save.mutate(next)}
            >
              {pending ? tCommon('saving') : t('confirmSubmit')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
