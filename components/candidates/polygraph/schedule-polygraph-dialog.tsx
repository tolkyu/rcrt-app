'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { SectionError } from '@/components/states/section-error';
import { Combobox } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { kyivInputToIso, toKyivInput } from '@/lib/kyiv-datetime';
import { polygraphPlacesQuery } from '@/lib/queries/candidate-polygraph';
import { schedulePolygraphSchema } from '@/lib/schemas/polygraph';
import type { PolygraphPlanningRead } from '@/lib/schemas/polygraph-read';
import type { PolygraphAccess } from './candidate-polygraph';
import { useSchedulePolygraph } from './use-schedule-polygraph';

const currentTime = () => Date.now();

export default function SchedulePolygraphDialog(props: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  version: number;
  schedule: NonNullable<PolygraphPlanningRead['schedule']>;
  change: boolean;
  access: PolygraphAccess;
  refreshing: boolean;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications.polygraph');
  const time = useTranslations('applications.pipeline');
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [initial] = useState(() => ({
    ...props.schedule,
    expectedVersion: props.version,
  }));
  const [locationId, setLocationId] = useState(initial.locationId ?? '');
  const [city, setCity] = useState(initial.city ?? '');
  const [address, setAddress] = useState(initial.address ?? '');
  const [scheduled, setScheduled] = useState(
    initial.scheduledAt ? toKyivInput(new Date(initial.scheduledAt)) : '',
  );
  const [submitted, setSubmitted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const places = useQuery({
    ...polygraphPlacesQuery(),
    enabled: props.access.enabled,
  });
  const mutation = useSchedulePolygraph(
    props.candidateId,
    props.applicationId,
    props.vacancyId,
    props.access,
    props.onDone,
    props.onStale,
  );
  const selected = places.data?.items.find(({ id }) => id === locationId);
  const listed = places.data?.items ?? [];
  const saved =
    initial.locationId && !listed.some(({ id }) => id === initial.locationId)
      ? [{ value: initial.locationId, label: t('savedLocation') }]
      : [];
  const options = [
    ...listed.map((place) => ({
      value: place.id,
      label: place.name,
      description: `${place.city}, ${place.address}`,
    })),
    ...saved,
  ];
  const iso = kyivInputToIso(scheduled);
  const parsed = schedulePolygraphSchema.safeParse({
    expectedVersion: initial.expectedVersion,
    ...(locationId ? { locationId } : {}),
    city,
    address,
    scheduledAt: iso,
  });
  const past = iso !== null && Date.parse(iso) <= now;
  const invalid = (field: string) =>
    submitted &&
    !parsed.success &&
    parsed.error.issues.some(({ path }) => path[0] === field);
  const timeError =
    scheduled && iso === null
      ? time('error.timeSkipped')
      : past || mutation.failure === 'timeInPast'
        ? time('error.timeInPast')
        : submitted && !scheduled
          ? time('slots.needTime')
          : invalid('scheduledAt')
            ? t('timeInvalid')
            : undefined;
  const title = t(props.change ? 'changeTime' : 'schedule');
  const ready = Boolean(places.data);
  useEffect(() => {
    if (ready)
      (
        root.current?.querySelector<HTMLElement>('[role="combobox"]') ??
        first.current
      )?.focus();
  }, [ready]);
  useEffect(() => {
    if (mutation.failure === 'placeUnavailable')
      root.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    if (mutation.failure === 'timeInPast')
      root.current?.querySelector<HTMLElement>('[name="scheduledAt"]')?.focus();
  }, [mutation.failure]);
  const handleConfirm = () => {
    setSubmitted(true);
    const at = currentTime();
    setNow(at);
    if (!parsed.success || iso === null || Date.parse(iso) <= at) {
      const field = !parsed.success
        ? String(parsed.error.issues[0]?.path[0])
        : 'scheduledAt';
      root.current
        ?.querySelector<HTMLInputElement>(`[name="${field}"]`)
        ?.focus();
      return;
    }
    if (!props.refreshing) void mutation.submit(parsed.data);
  };
  return (
    <PipelineFormDialog
      title={title}
      description={props.candidateName}
      consequence={[]}
      confirmLabel={title}
      pending={mutation.pending}
      initialFocus={first}
      error={
        mutation.failure &&
        mutation.failure !== 'placeUnavailable' &&
        mutation.failure !== 'timeInPast'
          ? t(mutation.failure)
          : null
      }
      confirmBlocked={props.refreshing || !props.access.enabled()}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={handleConfirm}
    >
      <div ref={root} className="flex flex-col gap-4">
        {places.isError ? (
          <SectionError
            onRetry={() => void places.refetch()}
            retrying={places.isFetching}
            className="py-2"
          />
        ) : places.isPending ? (
          <Skeleton className="h-11 w-full" />
        ) : options.length > 0 || locationId ? (
          <FormField
            id={`${id}-place`}
            label={t('location')}
            error={
              mutation.failure === 'placeUnavailable'
                ? t('placeUnavailable')
                : undefined
            }
          >
            {(control) => (
              <Combobox
                {...control}
                value={locationId}
                clearable
                readOnly={mutation.pending}
                options={options}
                onValueChange={(value) => {
                  mutation.clearFailure();
                  setLocationId(value);
                  const place = places.data.items.find(
                    ({ id }) => id === value,
                  );
                  if (place) {
                    setCity(place.city);
                    setAddress(place.address);
                  }
                }}
              />
            )}
          </FormField>
        ) : (
          <p className="text-muted-foreground text-sm">{t('noPlaces')}</p>
        )}
        {mutation.failure === 'placeUnavailable' &&
          !places.data?.items.length && (
            <p role="alert">{t('placeUnavailable')}</p>
          )}
        {selected?.directions &&
          selected.city === city &&
          selected.address === address && (
            <p className="text-sm [overflow-wrap:anywhere]">
              {t('directions', { directions: selected.directions })}
            </p>
          )}
        <FormField
          id={`${id}-city`}
          label={t('city')}
          required
          error={invalid('city') ? t('cityInvalid') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              ref={first}
              name="city"
              value={city}
              readOnly={mutation.pending}
              className="text-base md:text-sm"
              onChange={(event) => {
                mutation.clearFailure();
                setCity(event.target.value);
              }}
            />
          )}
        </FormField>
        <FormField
          id={`${id}-address`}
          label={t('address')}
          required
          error={invalid('address') ? t('addressInvalid') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              name="address"
              value={address}
              readOnly={mutation.pending}
              className="text-base md:text-sm"
              onChange={(event) => {
                mutation.clearFailure();
                setAddress(event.target.value);
              }}
            />
          )}
        </FormField>
        <FormField
          id={`${id}-time`}
          label={t('scheduledAt')}
          required
          hint={time('start.scheduledHint')}
          error={timeError}
        >
          {(control) => (
            <Input
              {...control}
              name="scheduledAt"
              type="datetime-local"
              value={scheduled}
              readOnly={mutation.pending}
              className="text-base md:text-sm"
              onChange={(event) => {
                mutation.clearFailure();
                setNow(Date.now());
                setScheduled(event.target.value);
              }}
            />
          )}
        </FormField>
      </div>
    </PipelineFormDialog>
  );
}
