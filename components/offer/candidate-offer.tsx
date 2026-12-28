'use client';

import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, useId, useRef, useState } from 'react';
import { LazyPart } from '@/components/candidates/lazy-part';
import type { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { candidateOfferQuery } from '@/lib/queries/candidate-offer';
import type { OfferView, OfferVersionView } from '@/lib/schemas/offer-read';
import type { OfferViewState } from '@/server/domain/offer/view';
import { offerPlaceholderClass } from './offer-placeholder';
import { OfferTerms } from './offer-terms';

export type OfferAccess = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled' | 'capture'
>;

export const OFFER_DIALOG_MODES = ['CREATE', 'EDIT', 'NEW_VERSION'] as const;
export type OfferDialogMode = (typeof OFFER_DIALOG_MODES)[number];

const createDraftDialog = () => lazy(() => import('./offer-draft-dialog'));
const DraftDialog = createDraftDialog();

function useVersionState() {
  const t = useTranslations('applications.offer.states');
  return ({ state, supersededCause }: OfferVersionView) =>
    state === 'SUPERSEDED' &&
    supersededCause &&
    supersededCause !== 'NEW_VERSION'
      ? t('CANCELLED')
      : t(state);
}

export default function CandidateOffer({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  state,
  canSetProbation,
  access,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  state: OfferViewState;
  canSetProbation: boolean;
  access: OfferAccess;
}) {
  const t = useTranslations('applications.offer');
  const stages = useTranslations('candidates.stages');
  const common = useTranslations('common');
  const stateOf = useVersionState();
  const id = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const saved = useRef(false);
  const [open, setOpen] = useState<{
    mode: OfferDialogMode;
    view: OfferView;
    isCurrent: () => boolean;
  } | null>(null);
  const closed = access.state.kind === 'unavailable';
  const query = useQuery({
    ...candidateOfferQuery(candidateId, applicationId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  if (closed) return null;
  if (query.isError && !query.data)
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
  const view = query.data;
  if (!view || access.state.kind !== 'readable')
    return (
      <Skeleton
        className={`${offerPlaceholderClass(state)} w-full rounded-xl`}
      />
    );
  const current = view.state === 'PREPARING' ? undefined : view.versions[0];
  const earlier = current ? view.versions.slice(1) : view.versions;
  const actions = OFFER_DIALOG_MODES.filter((mode) =>
    view.actions.includes(mode),
  );
  const buttons = actions.map((mode) => (
    <Button
      key={mode}
      type="button"
      className="min-h-11"
      onClick={(event) => {
        if (!access.enabled()) return;
        opener.current = event.currentTarget;
        saved.current = false;
        setOpen({ mode, view, ...access.capture() });
      }}
    >
      {t(`actions.${mode}`)}
    </Button>
  ));
  return (
    <>
      <section
        aria-labelledby={id}
        data-offer-panel=""
        className="border-border bg-surface flex min-w-0 flex-col gap-3 rounded-xl border p-4 text-sm [overflow-wrap:anywhere]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={id} className="font-semibold">
            {stages('OFFER')}
          </h3>
          {current && <span>{t('version', { n: current.versionNo })}</span>}
        </div>
        <p
          ref={status}
          role="status"
          tabIndex={-1}
          className="focus-visible:ring-ring font-medium outline-none focus-visible:ring-2"
        >
          {current
            ? stateOf(current)
            : t(`states.${view.state === 'PREPARING' ? 'PREPARING' : 'NONE'}`)}
        </p>
        {view.warnings.map((warning) => (
          <p
            key={warning}
            role="note"
            className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3"
          >
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            {t(`warnings.${warning}`)}
          </p>
        ))}
        {current && <OfferTerms version={current} />}
        {buttons.length > 0 && (
          <>
            <div className="hidden flex-wrap gap-2 md:flex">{buttons}</div>
            <StickyActionBar label={stages('OFFER')}>{buttons}</StickyActionBar>
          </>
        )}
        {earlier.length > 0 && (
          <ul className="border-border flex flex-col border-t pt-1">
            {earlier.map((version) => (
              <li key={version.id}>
                <details>
                  <summary className="focus-visible:ring-ring flex min-h-11 cursor-pointer items-center rounded-md outline-none focus-visible:ring-2">
                    {t('versionState', {
                      n: version.versionNo,
                      state: stateOf(version),
                    })}
                  </summary>
                  <div className="pb-2">
                    <OfferTerms version={version} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
      {open?.isCurrent() && (
        <LazyPart initial={DraftDialog} create={createDraftDialog}>
          {(Part) => (
            <Part
              mode={open.mode}
              opened={open.view}
              live={view}
              candidateId={candidateId}
              applicationId={applicationId}
              vacancyId={vacancyId}
              candidateName={candidateName}
              canSetProbation={canSetProbation}
              access={access}
              refresh={async () => (await query.refetch()).data}
              onClose={() => setOpen(null)}
              onSaved={() => {
                saved.current = true;
                setOpen(null);
                status.current?.focus();
              }}
              onCloseAutoFocus={(event: Event) => {
                event.preventDefault();
                if (!saved.current && opener.current?.isConnected)
                  opener.current.focus();
                else status.current?.focus();
              }}
            />
          )}
        </LazyPart>
      )}
    </>
  );
}
