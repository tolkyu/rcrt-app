'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { routingOptionsQuery } from '@/lib/queries/routing-options';
import type { CandidateCardApplication } from '@/lib/schemas/candidate-card';
import { formatBoardVacancyNumber } from '@/lib/vacancy-number';
import { RouteNextError } from './route-next-error';
import { useRouteNext, type RouteNextTarget } from './use-route-next';

export type RoutingActions = Pick<RouteNextTarget, 'capture' | 'onRouted'> & {
  onPick: () => void;
};

type Props =
  | { chain: NonNullable<CandidateCardApplication['chain']> }
  | {
      candidateId: string;
      application: CandidateCardApplication;
      actions: RoutingActions;
    };

export default function CandidatePipelineRouting(props: Props) {
  return 'chain' in props ? (
    <ChainLine {...props} />
  ) : (
    <OfferBlock {...props} />
  );
}

function ChainLine({ chain }: Extract<Props, { chain: unknown }>) {
  const t = useTranslations('applications.pipeline');
  return (
    <p className="text-muted-foreground flex items-start gap-2 text-sm">
      <ArrowRightLeft aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">
        {t('chain', { from: chain.fromName, to: chain.toName })}
      </span>
    </p>
  );
}

function Block({ children }: { children: ReactNode }) {
  return (
    <div
      data-routing-offer=""
      className="bg-surface-muted flex flex-col gap-2 rounded-lg p-3 text-sm break-words"
    >
      {children}
    </div>
  );
}

const SEND = 'h-11 max-md:w-full md:self-start';

function OfferBlock({
  candidateId,
  application,
  actions,
}: Exclude<Props, { chain: unknown }>) {
  const t = useTranslations('applications.pipeline.offer');
  if (application.offer === 'SUGGEST')
    return (
      <Suggestion
        candidateId={candidateId}
        application={application}
        actions={actions}
      />
    );
  return (
    <Block>
      <p className="font-medium">{t('choose')}</p>
      {application.offer === 'PICK' && <p>{t('switchedOff')}</p>}
      <Button
        data-card-action="route-next"
        type="button"
        className={SEND}
        onClick={actions.onPick}
      >
        {t('send')}
      </Button>
    </Block>
  );
}

function Suggestion({
  candidateId,
  application,
  actions,
}: Exclude<Props, { chain: unknown }>) {
  const t = useTranslations('applications');
  const headingId = useId();
  const options = useQuery(routingOptionsQuery(application.id));
  const { pending, error, submit } = useRouteNext({
    candidateId,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture: actions.capture,
    onRouted: actions.onRouted,
  });
  if (options.error instanceof ApiError && options.error.status === 409)
    return (
      <Block>
        <p role="alert">
          <RouteNextError error={options.error} />
        </p>
      </Block>
    );
  if (!options.data)
    return options.isError ? (
      <SectionError
        onRetry={() => void options.refetch()}
        retrying={options.isFetching}
        className="py-4"
      />
    ) : (
      <Skeleton className="h-24 w-full rounded-lg" />
    );
  const { owner, version, items } = options.data;
  const next = items.find(({ skip }) => skip === null);
  return (
    <Block>
      {error !== null && (
        <p role="alert" className="text-error-text">
          <RouteNextError error={error} />
        </p>
      )}
      {next ? (
        <>
          <p id={headingId} className="font-medium">
            {t('pipeline.offer.suggest')}
          </p>
          <p>
            {[
              next.teamLeadName,
              formatBoardVacancyNumber(String(next.publicNo)),
              next.title,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <Button
            data-card-action="route-next"
            type="button"
            className={SEND}
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
            aria-describedby={headingId}
            onClick={() => {
              if (pending) return;
              if (owner && owner.defaultOwnerId === null)
                return actions.onPick();
              submit({ expectedVersion: version, vacancyId: next.vacancyId });
            }}
          >
            {pending && (
              <LoaderCircle
                aria-hidden="true"
                className="size-3.5 animate-[spin_600ms_linear_infinite]"
              />
            )}
            {t('pipeline.offer.send')}
          </Button>
        </>
      ) : (
        <p>{t('routing.noVacancy')}</p>
      )}
    </Block>
  );
}
