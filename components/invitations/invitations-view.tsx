'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, UserPlus } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRoleLabel } from '@/components/auth/use-role-label';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmailText } from '@/components/ui/email-text';
import { Skeleton } from '@/components/ui/skeleton';
import { ownInvitesQuery } from '@/lib/queries/invitations';
import { queryKeys } from '@/lib/query-keys';
import type { OwnInvitePage } from '@/lib/schemas/invite';
import { cn } from '@/lib/utils';
import {
  TABLE_HEAD,
  TABLE_HEAD_CELL,
  TABLE_ROW,
} from '../settings/table-styles';
import { STATUS_DOT } from '../settings/user-status';
import { InvitationActions } from './invitation-actions';
import type { TeamPair } from './invite-team-dialog';
import { isAccessLost } from './use-invitation-failure';

const InviteTeamDialog = dynamic(() =>
  import('./invite-team-dialog').then((module) => module.InviteTeamDialog),
);

type Invite = OwnInvitePage['items'][number];

export function InvitationsView({ pairs }: { pairs: readonly TeamPair[] }) {
  const t = useTranslations('invitations');
  const tUsers = useTranslations('settings.users');
  const roleLabel = useRoleLabel();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [gone, setGone] = useState(false);
  const query = useInfiniteQuery({ ...ownInvitesQuery(), enabled: !gone });
  if (!gone && isAccessLost(query.error)) setGone(true);
  const [inviting, setInviting] = useState(false);
  const [sought, setSought] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = query;

  useEffect(() => {
    if (!sought) return;
    const found = items.some((item) => item.userId === sought);
    if (!found && hasNextPage && !isError) {
      if (!isFetchingNextPage) void fetchNextPage();
      return;
    }
    const id = setTimeout(() => {
      const target = Array.from(
        document.querySelectorAll<HTMLElement>(
          `[data-invite-user="${sought}"]`,
        ),
      ).find((element) => element.offsetParent !== null);
      target?.scrollIntoView({ block: 'center' });
      target?.focus();
      setSought(null);
    });
    return () => clearTimeout(id);
  }, [sought, items, hasNextPage, isError, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    if (!gone) return;
    queryClient.removeQueries({ queryKey: queryKeys.ownInvites() });
    router.refresh();
  }, [gone, queryClient, router]);

  const statusOf = (invite: Invite) => (
    <span className="text-foreground inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-full',
          STATUS_DOT[invite.status],
        )}
      />
      {t(`status.${invite.status}`)}
    </span>
  );
  const rolesOf = (invite: Invite) =>
    invite.roles
      .map((r) => roleLabel(r.role, r.vertical?.name ?? null))
      .join(', ');
  const date = (value: string) => t('date', { at: new Date(value) });
  const inviteButton = (
    <Button
      ref={opener}
      className="h-11 md:h-10"
      onClick={() => setInviting(true)}
    >
      <Plus aria-hidden="true" />
      {t('invite')}
    </Button>
  );
  const person = (invite: Invite) => (
    <span className="min-w-0">
      <span className="text-foreground block text-sm font-semibold [overflow-wrap:anywhere]">
        {invite.fullName}
      </span>
      <span className="text-muted-foreground block text-xs [overflow-wrap:anywhere]">
        <EmailText email={invite.email} />
      </span>
    </span>
  );

  let body;
  if (!query.data) {
    body = query.isError ? (
      <SectionError
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    ) : (
      <div className="skeleton-delayed flex flex-col gap-2 p-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={UserPlus}
        title={t('emptyTitle')}
        description={t('emptyDescription')}
      />
    );
  } else {
    body = (
      <>
        <table className="hidden w-full text-sm xl:table">
          <caption className="sr-only">{t('caption')}</caption>
          <thead className={TABLE_HEAD}>
            <tr>
              {(['person', 'role', 'status', 'sent', 'expires'] as const).map(
                (column) => (
                  <th key={column} scope="col" className={TABLE_HEAD_CELL}>
                    {t(`columns.${column}`)}
                  </th>
                ),
              )}
              <th scope="col" className={`${TABLE_HEAD_CELL} text-right`}>
                <span className="sr-only">{t('columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((invite) => (
              <tr
                key={invite.userId}
                data-invite-user={invite.userId}
                tabIndex={-1}
                className={TABLE_ROW}
              >
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  {person(invite)}
                </th>
                <td className="text-foreground px-4 py-3">{rolesOf(invite)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {statusOf(invite)}
                </td>
                <td className="text-muted-foreground px-4 py-3 tabular-nums">
                  {date(invite.sentAt)}
                </td>
                <td className="text-muted-foreground px-4 py-3 tabular-nums">
                  {date(invite.expiresAt)}
                </td>
                <td className="px-4 py-3">
                  <InvitationActions
                    invite={invite}
                    roles={rolesOf(invite)}
                    className="justify-end"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="divide-border divide-y xl:hidden">
          {items.map((invite) => (
            <li
              key={invite.userId}
              data-invite-user={invite.userId}
              tabIndex={-1}
              className="flex flex-col gap-3 p-4"
            >
              {person(invite)}
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{t('columns.role')}</dt>
                <dd className="text-foreground">{rolesOf(invite)}</dd>
                <dt className="text-muted-foreground">{t('columns.status')}</dt>
                <dd>{statusOf(invite)}</dd>
                <dt className="text-muted-foreground">{t('columns.sent')}</dt>
                <dd className="text-foreground tabular-nums">
                  {date(invite.sentAt)}
                </dd>
                <dt className="text-muted-foreground">
                  {t('columns.expires')}
                </dt>
                <dd className="text-foreground tabular-nums">
                  {date(invite.expiresAt)}
                </dd>
              </dl>
              <InvitationActions invite={invite} roles={rolesOf(invite)} />
            </li>
          ))}
        </ul>
      </>
    );
  }

  if (gone)
    return (
      <p role="alert" className="text-muted-foreground text-sm">
        {t('gone')}
      </p>
    );

  return (
    <>
      <PageHeader title={t('title')} primary={inviteButton} />
      <Card className="overflow-hidden p-0">{body}</Card>
      {query.data && query.isError && (
        <SectionError
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}
      {query.hasNextPage && !query.isError && (
        <Button
          variant="outline"
          className="mt-4 h-11 md:h-10"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {tUsers('loadMore')}
        </Button>
      )}
      {inviting && (
        <InviteTeamDialog
          pairs={pairs}
          onClose={() => setInviting(false)}
          onShowUser={(userId) => {
            setInviting(false);
            setSought(userId);
          }}
        />
      )}
    </>
  );
}
