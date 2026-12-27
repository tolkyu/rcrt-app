'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { ApiError } from '@/lib/api-client';
import { DATE_TIME } from '@/lib/format';
import { POLYGRAPH_FAILED_REASON } from '@/lib/polygraph-options';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { useRenderAt } from '../candidate-interview-message';
import type { useCandidateCardAccess } from '../use-candidate-card-access';
import { AttemptResults, useAttemptStatus } from './attempt-result';
import CandidatePolygraphMessage from './candidate-polygraph-message';
import { EarlierAttempts } from './earlier-attempts';
import { PolygraphDialogs, type BlockDialog } from './polygraph-dialogs';
import { useOpenPolygraphFile } from './use-open-polygraph-file';
import { usePolygraphDialog } from './use-polygraph-dialog';
import { useTakePolygraph } from './use-take-polygraph';

export type PolygraphAccess = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled' | 'capture'
>;

export default function CandidatePolygraph({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  telegram,
  access,
  onSchedule,
  onNoShow,
  onClose,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  version: number;
  telegram?: string | null | undefined;
  access: PolygraphAccess;
  onSchedule?: (() => void) | undefined;
  onNoShow?: ((opener: HTMLElement) => void) | undefined;
  onClose?: ((kind: 'reject', reasonCode: string) => void) | undefined;
}) {
  const t = useTranslations('applications.polygraph');
  const interview = useTranslations('applications.pipeline.interview');
  const common = useTranslations('common');
  const pipelineError = useTranslations('applications.pipeline.error');
  const reject = useTranslations('candidates.close');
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
  const dialog = usePolygraphDialog<BlockDialog>(access, status);
  const files = useOpenPolygraphFile(candidateId, applicationId, access);
  const statusOf = useAttemptStatus();
  const closed = access.state.kind === 'unavailable';
  const query = useQuery({
    ...candidatePolygraphPlanningQuery(candidateId, applicationId),
    refetchOnMount: false,
    enabled: access.enabled,
    subscribed: !closed,
  });
  const latestRead = query.data?.latest;
  useRenderAt(
    latestRead?.state === 'SCHEDULED' ? (latestRead.scheduledAt ?? '') : '',
    () => void query.refetch(),
  );
  const denied =
    query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const gone = Boolean(
    dialog.open &&
    !dialog.writing &&
    query.data &&
    !query.data.actions.includes(dialog.open.action),
  );
  if (gone) dialog.retire();
  const dialogs =
    dialog.open && !gone && !closed && !denied ? (
      <PolygraphDialogs
        action={dialog.open.action}
        attempt={query.data?.latest}
        candidateId={candidateId}
        applicationId={applicationId}
        vacancyId={vacancyId}
        candidateName={candidateName}
        version={dialog.open.version}
        access={access}
        onPending={dialog.onPending}
        onClose={dialog.onClose}
        onDone={dialog.onDone}
        onStale={dialog.onStale}
        onCloseAutoFocus={dialog.onCloseAutoFocus}
      />
    ) : null;
  const block = () => {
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
    const { actions } = query.data;
    const open = (action: BlockDialog, label: string, outline = false) =>
      actions.includes(action) && (
        <Button
          type="button"
          variant={outline ? 'outline' : 'default'}
          className="min-h-11"
          disabled={query.isFetching}
          onClick={(event) => dialog.show(action, version, event.currentTarget)}
        >
          {label}
        </Button>
      );
    const primary =
      takeButton ||
      scheduleButton ||
      open('RESULT', t('recordResult')) ||
      open('CONFIRM', t('confirm'));
    const returnButton = open('RETURN', t('return'), true);
    const notConfirmButton = open('NOT_CONFIRM', t('notConfirm'), true);
    const retakeButton = open('RETAKE', t('retake'));
    const rejectButton = onClose && actions.includes('REJECT') && (
      <Button
        type="button"
        variant="destructive-soft"
        className="min-h-11"
        data-close-reason={POLYGRAPH_FAILED_REASON}
        disabled={query.isFetching}
        onClick={() => onClose('reject', POLYGRAPH_FAILED_REASON)}
      >
        {reject('rejectConfirm')}
      </Button>
    );
    const earlier = query.data.attempts?.slice(1) ?? [];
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
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={id} className="font-semibold">
            {t('title')}
          </h3>
          {(latest.attemptNo ?? 1) > 1 && (
            <span>{t('attempt', { number: latest.attemptNo ?? 1 })}</span>
          )}
        </div>
        <p
          ref={status}
          role="status"
          tabIndex={-1}
          className="focus-visible:ring-ring outline-none focus-visible:ring-2"
        >
          {statusOf(latest)}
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
            {t('commentLine', { comment: latest.noShowComment })}
          </p>
        )}
        {query.data.message && (
          <CandidatePolygraphMessage
            message={query.data.message}
            telegram={telegram}
          />
        )}
        <AttemptResults attempt={latest} files={files} />
        {take.failure && (
          <p role="alert" className="text-error-text">
            {t(take.failure)}
          </p>
        )}
        {dialog.notice && (
          <p role="alert" className="text-error-text">
            {dialog.notice === 'stale'
              ? t('stale')
              : pipelineError(dialog.notice)}
          </p>
        )}
        {primary && (
          <>
            <div className="hidden md:block">{primary}</div>
            <StickyActionBar label={t('title')}>{primary}</StickyActionBar>
          </>
        )}
        {(returnButton || notConfirmButton || retakeButton || rejectButton) && (
          <div className="flex flex-wrap gap-2">
            {returnButton}
            {notConfirmButton}
            {retakeButton}
            {rejectButton}
          </div>
        )}
        {noShowButton}
        <EarlierAttempts attempts={earlier} files={files} />
      </section>
    );
  };
  return (
    <>
      {block()}
      {dialogs}
    </>
  );
}
