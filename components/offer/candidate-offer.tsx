'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { lazy, useEffect, useId, useRef, useState } from 'react';
import { LazyPart } from '@/components/candidates/lazy-part';
import type { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { Button } from '@/components/ui/button';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { Skeleton } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import type { Me } from '@/lib/schemas/me';
import { candidateOfferQuery } from '@/lib/queries/candidate-offer';
import type { OfferView, OfferVersionView } from '@/lib/schemas/offer-read';
import type { OfferViewState } from '@/server/domain/offer/view';
import CandidateReadyMessage from '@/components/candidates/candidate-ready-message';
import { kyivDate } from '@/lib/kyiv-date';
import OfferCancellationMessage from './offer-cancellation-message';
import { OfferFileButton } from './offer-file-button';
import { offerPlaceholderClass } from './offer-placeholder';
import { OfferTerms, useOfferDate } from './offer-terms';
import { OfferWarnings } from './offer-warnings';
import type { OfferCancellation, OfferDialogProps } from './use-offer-dialog';
import { useOfferFile } from './use-offer-file';

export type OfferAccess = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled' | 'capture'
>;

export type OfferDialogMode =
  'CREATE' | 'EDIT' | 'NEW_VERSION' | 'REPLACE_SENT' | 'REPLACE_ACCEPTED';

const ACTION_ORDER = [
  'CREATE',
  'MARK_SENT',
  'ACCEPT',
  'FORM_LETTER',
  'DECLINE',
  'EDIT',
  'NEW_VERSION',
  'REPLACE_SENT',
  'REPLACE_ACCEPTED',
] as const satisfies readonly OfferView['actions'][number][];
type Action = (typeof ACTION_ORDER)[number];
const PHONE_BAR_ACTIONS = 2;

const createDraftDialog = () => lazy(() => import('./offer-draft-dialog'));
const createLetterDialog = () => lazy(() => import('./offer-letter-dialog'));
const createSentDialog = () => lazy(() => import('./offer-sent-dialog'));
const createAcceptDialog = () => lazy(() => import('./offer-accept-dialog'));
const createDeclineDialog = () => lazy(() => import('./offer-decline-dialog'));
const DraftDialog = createDraftDialog();
const LetterDialog = createLetterDialog();
const SentDialog = createSentDialog();
const AcceptDialog = createAcceptDialog();
const DeclineDialog = createDeclineDialog();

function ActionDialog({
  action,
  canSetProbation,
  canPickSigner,
  ...props
}: OfferDialogProps & {
  action: Action;
  canSetProbation: boolean;
  canPickSigner: boolean;
}) {
  switch (action) {
    case 'FORM_LETTER':
      return (
        <LazyPart initial={LetterDialog} create={createLetterDialog}>
          {(Part) => <Part {...props} canPickSigner={canPickSigner} />}
        </LazyPart>
      );
    case 'MARK_SENT':
      return (
        <LazyPart initial={SentDialog} create={createSentDialog}>
          {(Part) => <Part {...props} />}
        </LazyPart>
      );
    case 'ACCEPT':
      return (
        <LazyPart initial={AcceptDialog} create={createAcceptDialog}>
          {(Part) => <Part {...props} />}
        </LazyPart>
      );
    case 'DECLINE':
      return (
        <LazyPart initial={DeclineDialog} create={createDeclineDialog}>
          {(Part) => <Part {...props} />}
        </LazyPart>
      );
    default:
      return (
        <LazyPart initial={DraftDialog} create={createDraftDialog}>
          {(Part) => (
            <Part {...props} mode={action} canSetProbation={canSetProbation} />
          )}
        </LazyPart>
      );
  }
}

const holds = (
  grants: Me['grants'],
  permission: Me['grants'][number]['permission'],
  verticalId: string,
) =>
  grants.some(
    (grant) =>
      grant.permission === permission &&
      (grant.verticalIds === null || grant.verticalIds.includes(verticalId)),
  );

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
  verticalId,
  candidateName,
  telegram,
  state,
  grants,
  access,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  verticalId: string;
  candidateName: string;
  telegram?: string | null | undefined;
  state: OfferViewState;
  grants: Me['grants'];
  access: OfferAccess;
}) {
  const t = useTranslations('applications.offer');
  const stages = useTranslations('candidates.stages');
  const common = useTranslations('common');
  const message = useTranslations('applications.pipeline.message');
  const stateOf = useVersionState();
  const day = useOfferDate();
  const id = useId();
  const section = useRef<HTMLElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const saved = useRef(false);
  const arrived = useRef(false);
  const [cancelling, setCancelling] = useState<OfferCancellation>();
  const [open, setOpen] = useState<{
    action: Action;
    view: OfferView;
    isCurrent: () => boolean;
  } | null>(null);
  const files = useOfferFile(candidateId, applicationId, access);
  const closed = access.state.kind === 'unavailable';
  const query = useQuery({
    ...candidateOfferQuery(candidateId, applicationId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  const ready = Boolean(query.data) && access.state.kind === 'readable';
  useEffect(() => {
    if (!ready || arrived.current || window.location.hash !== '#offer') return;
    arrived.current = true;
    section.current?.scrollIntoView?.({ block: 'start' });
    status.current?.focus({ preventScroll: true });
  }, [ready]);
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
  const cancelled =
    cancelling &&
    view.versions.some(
      ({ id, state }) => id === cancelling.versionId && state === 'SUPERSEDED',
    ) &&
    !view.versions.some(
      ({ versionNo, sentAt }) => versionNo > cancelling.versionNo && sentAt,
    )
      ? cancelling
      : undefined;
  const earlier = current ? view.versions.slice(1) : view.versions;
  const canSend = holds(grants, 'offer.send', verticalId);
  const readsFiles = holds(grants, 'offer.file.read', verticalId);
  const draft = current?.state === 'DRAFT' ? current : undefined;
  const blockedBy = (reason: 'NO_HEAD_HR' | 'VACANCY_NOT_OPEN') =>
    Boolean(view.blocked?.some((item) => item.reason === reason));
  const formsLetter = view.actions.includes('FORM_LETTER');
  const hints = [
    ...(blockedBy('VACANCY_NOT_OPEN') ? [t('errors.vacancyNotOpen')] : []),
    ...(blockedBy('NO_HEAD_HR') ? [t('errors.signerMissing')] : []),
  ];
  if (draft) {
    const mayForm =
      formsLetter ||
      view.blocked?.some(({ action }) => action === 'FORM_LETTER');
    if (!mayForm) {
      if (!canSend && view.actions.includes('EDIT'))
        hints.push(t('notes.headHrOnly'));
    } else if (!draft.letter) {
      if (formsLetter) hints.push(t('errors.letterRequired'));
    } else {
      const today = kyivDate(new Date());
      if (today < draft.letter.letterDate) hints.push(t('errors.letterNotDue'));
      else if (today > draft.letter.validThrough)
        hints.push(t('errors.letterOutdated'));
    }
  }
  const actions = ACTION_ORDER.filter((action) =>
    view.actions.includes(action),
  );
  const primary = actions[0];
  const barSize =
    primary === 'MARK_SENT' || (primary === 'FORM_LETTER' && current?.letter)
      ? 1
      : PHONE_BAR_ACTIONS;
  const buttons = actions.map((action) => (
    <Button
      key={action}
      type="button"
      variant={action === primary ? 'default' : 'outline'}
      className="min-h-11"
      onClick={(event) => {
        if (!access.enabled()) return;
        opener.current = event.currentTarget;
        saved.current = false;
        setOpen({ action, view, ...access.capture() });
      }}
    >
      {t(
        action === 'FORM_LETTER' && current?.letter
          ? 'actions.FORM_LETTER_AGAIN'
          : `actions.${action}`,
      )}
    </Button>
  ));
  const fileButtons = (version: OfferVersionView) =>
    readsFiles &&
    version.letter && (
      <OfferFileButton
        files={files}
        target={{
          kind: 'letter',
          id: version.id,
          versionNo: version.versionNo,
        }}
      />
    );
  return (
    <>
      <section
        ref={section}
        aria-labelledby={id}
        data-offer-panel=""
        className="border-border bg-surface flex min-w-0 scroll-mt-20 flex-col gap-3 rounded-xl border p-4 text-sm [overflow-wrap:anywhere]"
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
        <OfferWarnings warnings={view.warnings} />
        {current && <OfferTerms version={current} />}
        {current && (current.letter || draft) && readsFiles && (
          <div className="flex flex-wrap items-start gap-2">
            {draft && current.terms && (
              <OfferFileButton files={files} target={{ kind: 'preview' }} />
            )}
            {fileButtons(current)}
          </div>
        )}
        {view.message && (
          <CandidateReadyMessage
            title={message('title')}
            text={t('message.ready', {
              date: day(view.message.validThrough),
            })}
            telegram={telegram ?? null}
          />
        )}
        {cancelled && (
          <OfferCancellationMessage
            letterDate={cancelled.letterDate}
            telegram={telegram ?? null}
          />
        )}
        {hints.map((hint) => (
          <p key={hint} className="text-muted-foreground-strong">
            {hint}
          </p>
        ))}
        {buttons.length > 0 && (
          <>
            <div className="hidden flex-wrap gap-2 md:flex">{buttons}</div>
            {buttons.length > barSize && (
              <div className="flex flex-wrap gap-2 md:hidden">
                {buttons.slice(barSize)}
              </div>
            )}
            <StickyActionBar label={stages('OFFER')}>
              {buttons.slice(0, barSize)}
            </StickyActionBar>
          </>
        )}
        {earlier.length > 0 && (
          <ul className="border-border flex flex-col border-t pt-1">
            {earlier.map((version) => (
              <li key={version.id}>
                <details className="group">
                  <DisclosureSummary>
                    {t('versionState', {
                      n: version.versionNo,
                      state: stateOf(version),
                    })}
                  </DisclosureSummary>
                  <div className="flex flex-col gap-2 pb-2">
                    <OfferTerms version={version} />
                    {fileButtons(version)}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
      {open?.isCurrent() && (
        <ActionDialog
          action={open.action}
          canSetProbation={holds(grants, 'probation.length.set', verticalId)}
          canPickSigner={grants.some(
            (grant) =>
              grant.permission === 'offer.send' && grant.verticalIds === null,
          )}
          opened={open.view}
          live={view}
          candidateId={candidateId}
          applicationId={applicationId}
          vacancyId={vacancyId}
          candidateName={candidateName}
          access={access}
          refresh={async () => (await query.refetch()).data}
          onClose={() => {
            setOpen(null);
            if (cancelling) void query.refetch();
          }}
          onCancelling={setCancelling}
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
    </>
  );
}
