'use client';

import { useQuery } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useRef, useState } from 'react';
import { focusByKey } from '@/components/positions/focus-key';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { SectionError } from '@/components/states/section-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { settingsPolygraphLocationsQuery } from '@/lib/queries/settings';
import type { PolygraphLocation } from '@/lib/schemas/polygraph-location';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { usePlaceToggle } from './polygraph-place-write';
import { TABLE_HEAD, TABLE_HEAD_CELL, TABLE_ROW } from './table-styles';

const loadDialog = () =>
  import('./polygraph-place-dialog').then((module) => ({
    default: module.PolygraphPlaceDialog,
  }));

const COLUMNS = [
  { id: 'name', width: 'w-[19%]' },
  { id: 'city', width: 'w-[15%]' },
  { id: 'address', width: 'w-[24%]' },
  { id: 'directions', width: '' },
] as const;

type DialogState = { readonly target: PolygraphLocation | null } | null;

export function PolygraphPlacesView() {
  const t = useTranslations('settings.polygraphPlaces');
  const tSettings = useTranslations('settings');
  const tCommon = useTranslations('settings.common');
  const tStates = useTranslations('states');
  const { data, error, isError, isFetching, refetch } = useQuery(
    settingsPolygraphLocationsQuery(),
  );
  const [dialog, setDialog] = useState<DialogState>(null);
  const [Editor, setEditor] = useState(() => lazy(loadDialog));
  const [mfaLost, setMfaLost] = useState(false);
  const focusAfterClose = useRef('create');
  const { pending, toggle } = usePlaceToggle(() => setMfaLost(true));
  const mfa =
    mfaLost || (error instanceof ApiError && error.code === 'MFA_REQUIRED');

  const open = (target: PolygraphLocation | null) => {
    focusAfterClose.current = target ? `edit:${target.id}` : 'create';
    setDialog({ target });
  };
  const close = (focusKey?: string) => {
    if (focusKey) focusAfterClose.current = focusKey;
    setDialog(null);
  };
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    focusByKey(focusAfterClose.current);
  };

  const createButton = (
    <Button
      onClick={() => open(null)}
      className="h-11 md:h-10"
      data-focus-key="create"
    >
      <Plus aria-hidden="true" />
      {t('create')}
    </Button>
  );

  const items = (data?.items ?? []).map((place) => ({
    ...place,
    shownActive: pending.get(place.id) ?? place.isActive,
  }));

  const actions = (
    place: PolygraphLocation,
    active: boolean,
    className: string,
  ) => {
    const busy = pending.has(place.id);
    const toggleLabel = t(active ? 'disable' : 'enable');
    const Icon = active ? PowerOff : Power;
    return (
      <div className={cn('flex items-center gap-1', className)}>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 justify-start md:h-8"
          data-focus-key={`edit:${place.id}`}
          aria-label={t('actionLabel', {
            action: t('edit'),
            name: place.name,
          })}
          aria-disabled={busy || undefined}
          onClick={() => !busy && open(place)}
        >
          <Pencil aria-hidden="true" />
          {t('edit')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 justify-start md:h-8"
          aria-label={t('actionLabel', {
            action: toggleLabel,
            name: place.name,
          })}
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => toggle(place)}
        >
          <Icon aria-hidden="true" />
          {toggleLabel}
        </Button>
      </div>
    );
  };

  const offBadge = (
    <Badge dashed size="sm" className="bg-surface mt-1 flex w-fit">
      {t('disabledState')}
    </Badge>
  );

  let body;
  if (!data) {
    body = isError ? (
      <SectionError onRetry={() => void refetch()} retrying={isFetching} />
    ) : (
      <div role="status" className="skeleton-delayed flex flex-col gap-2 p-4">
        <span className="sr-only">{tStates('loading')}</span>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState icon={MapPin} title={t('empty')} action={createButton} />
    );
  } else {
    body = (
      <>
        <table className="hidden w-full table-fixed text-sm xl:table">
          <thead className={TABLE_HEAD}>
            <tr>
              {COLUMNS.map(({ id, width }) => (
                <th key={id} scope="col" className={cn(TABLE_HEAD_CELL, width)}>
                  {t(`columns.${id}`)}
                </th>
              ))}
              <th scope="col" className={cn(TABLE_HEAD_CELL, 'w-40')}>
                <span className="sr-only">{t('columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((place) => (
              <tr
                key={place.id}
                data-inactive={place.shownActive ? undefined : ''}
                className={cn(
                  TABLE_ROW,
                  'align-top [overflow-wrap:anywhere]',
                  place.shownActive
                    ? 'text-foreground'
                    : 'text-muted-foreground bg-surface-muted',
                )}
              >
                <th scope="row" className="px-4 py-2 text-left font-semibold">
                  {place.name}
                  {!place.shownActive && offBadge}
                </th>
                <td className="px-4 py-2">{place.city}</td>
                <td className="px-4 py-2">{place.address}</td>
                <td className="px-4 py-2 whitespace-pre-line">
                  {place.directions ?? t('noDirections')}
                </td>
                <td className="px-2 py-1">
                  {actions(
                    place,
                    place.shownActive,
                    'ml-auto w-fit flex-col items-stretch',
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="divide-border divide-y xl:hidden">
          {items.map((place) => (
            <li
              key={place.id}
              data-inactive={place.shownActive ? undefined : ''}
              className={cn(
                'flex flex-col gap-2 p-4 text-sm [overflow-wrap:anywhere]',
                !place.shownActive && 'text-muted-foreground bg-surface-muted',
              )}
            >
              <p className="text-base font-semibold">
                {place.name}
                {!place.shownActive && offBadge}
              </p>
              <p>
                {t('placeLine', { city: place.city, address: place.address })}
              </p>
              {place.directions && (
                <p className="whitespace-pre-line">
                  {t('directionsLine', { text: place.directions })}
                </p>
              )}
              {actions(place, place.shownActive, 'flex-wrap')}
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t('title')}
        actions={items.length > 0 ? createButton : undefined}
      />
      {mfa && (
        <MfaRequiredAlert
          message={tSettings('mfaRequired')}
          next="/settings/polygraph-places"
        />
      )}
      <Card className="overflow-hidden p-0">{body}</Card>
      {data && isError && !mfa && (
        <SectionError onRetry={() => void refetch()} retrying={isFetching} />
      )}
      {dialog && (
        <LoadBoundary
          key={dialog.target?.id ?? 'new'}
          fallback={null}
          onError={() => {
            setDialog(null);
            setEditor(() => lazy(loadDialog));
            toast.error(tCommon('saveFailed'));
          }}
        >
          <Suspense fallback={null}>
            <Editor
              target={dialog.target}
              onClose={close}
              onCloseAutoFocus={onCloseAutoFocus}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </>
  );
}
