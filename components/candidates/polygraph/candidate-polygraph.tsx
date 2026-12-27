'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { DATE_TIME } from '@/lib/format';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { useRenderAt } from '../candidate-interview-message';
import type { useCandidateCardAccess } from '../use-candidate-card-access';
import CandidatePolygraphMessage from './candidate-polygraph-message';
import { useTakePolygraph } from './use-take-polygraph';

export type PolygraphAccess = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled' | 'capture'
>;

export default function CandidatePolygraph({
  candidateId,
  applicationId,
  vacancyId,
  version,
  telegram,
  access,
  onSchedule,
  onNoShow,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  version: number;
  telegram?: string | null | undefined;
  access: PolygraphAccess;
  onSchedule?: (() => void) | undefined;
  onNoShow?: ((opener: HTMLElement) => void) | undefined;
}) {
  const t = useTranslations('applications.polygraph');
  const interview = useTranslations('applications.pipeline.interview');
  const common = useTranslations('common');
  const format = useFormatter();
  const id = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const take = useTakePolygraph(
    candidateId,
    applicationId,
    vacancyId,
    access,
    () => status.current?.focus(),
  );
  const closed = access.state.kind === 'unavailable';
  const query = useQuery({
    ...candidatePolygraphPlanningQuery(candidateId, applicationId),
    // The stage panel owns mount refreshes, so its lazy block shares the same read.
    refetchOnMount: false,
    enabled: access.enabled,
    subscribed: !closed,
  });
  const latestRead = query.data?.latest;
  useRenderAt(
    latestRead?.state === 'SCHEDULED' ? (latestRead.scheduledAt ?? '') : '',
    () => void query.refetch(),
  );
  if (closed) return null;
  if (query.isError)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        {t('loadError')}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void query.refetch()}
        >
          {common('retry')}
        </Button>
      </div>
    );
  if (query.isPending || access.state.kind !== 'readable')
    return <Skeleton className="h-32 w-full rounded-xl" />;
  const latest = query.data.latest;
  if (!latest) return null;
  const at = latest.scheduledAt
    ? format.dateTime(new Date(latest.scheduledAt), DATE_TIME)
    : null;
  const scheduleButton = onSchedule &&
    query.data.actions.includes('SCHEDULE') && (
      <Button
        type="button"
        className="min-h-11"
        disabled={query.isFetching}
        onClick={onSchedule}
      >
        {t(latest.state === 'SCHEDULED' ? 'changeTime' : 'schedule')}
      </Button>
    );
  const takeButton = query.data.actions.includes('TAKE') && (
    <Button
      type="button"
      className="min-h-11"
      disabled={take.pending || query.isFetching}
      aria-busy={take.pending}
      onClick={() => void take.submit(version)}
    >
      {take.pending ? t('taking') : t('take')}
    </Button>
  );
  const noShowButton = onNoShow && query.data.actions.includes('NO_SHOW') && (
    <Button
      type="button"
      variant="outline"
      className="min-h-11 self-start"
      disabled={query.isFetching}
      onClick={(event) => onNoShow(event.currentTarget)}
    >
      {interview('noShowCandidate')}
    </Button>
  );
  return (
    <section
      aria-labelledby={id}
      data-polygraph-panel=""
      className="border-border bg-surface flex min-w-0 flex-col gap-3 rounded-xl border p-4 text-sm [overflow-wrap:anywhere]"
    >
      <h3 id={id} className="font-semibold">
        {t('title')}
      </h3>
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className="focus-visible:ring-ring outline-none focus-visible:ring-2"
      >
        {latest.state === 'SCHEDULED' && at
          ? t('scheduled', { at })
          : latest.state === 'DECIDED' && latest.result
            ? t(`decisions.${latest.result}`)
            : t(`states.${latest.state}`)}
      </p>
      {at && latest.state !== 'SCHEDULED' && <p>{at}</p>}
      {latest.city && latest.address && (
        <p>{t('place', { city: latest.city, address: latest.address })}</p>
      )}
      {latest.directions && (
        <p>{t('directions', { directions: latest.directions })}</p>
      )}
      {latest.hrName && <p>{t('hr', { name: latest.hrName })}</p>}
      {latest.state === 'NEEDS_NEW_TIME' && latest.noShowComment && (
        <p className="whitespace-pre-line">
          {t('noShowComment', { comment: latest.noShowComment })}
        </p>
      )}
      {query.data.message && (
        <CandidatePolygraphMessage
          message={query.data.message}
          telegram={telegram}
        />
      )}
      {take.failure && (
        <p role="alert" className="text-error-text">
          {t(take.failure)}
        </p>
      )}
      {(takeButton || scheduleButton) && (
        <>
          <div className="hidden md:block">{takeButton || scheduleButton}</div>
          <StickyActionBar label={t('title')}>
            {takeButton || scheduleButton}
          </StickyActionBar>
        </>
      )}
      {noShowButton}
    </section>
  );
}
