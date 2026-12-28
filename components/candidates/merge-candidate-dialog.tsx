'use client';

import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { captureCandidateMutation } from './candidate-mutation-capture';
import {
  useCandidateActionLifetime,
  type CandidateActionLifetimeProps,
} from './use-candidate-action-lifetime';
import {
  MergeSelectionLifetime,
  type MergeSelectionState,
} from './use-merge-selection-lifetime';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useRef, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { closeDeletedCandidateRead } from '@/components/candidates/use-candidate-card-access';
import { SectionError } from '@/components/states/section-error';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { isSessionLoss } from '@/lib/api-client';
import { dropDeletedCandidate } from '@/lib/candidate-delete';
import {
  classifyCandidateMergeFailure,
  mergeCandidateRequest,
  mergeSides,
  type CandidateMergeFailure,
} from '@/lib/candidate-merge-request';
import { DATE_TIME } from '@/lib/format';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';

import type { CandidateCard } from '@/lib/schemas/candidate-card';
import {
  CANDIDATE_MERGE_REASON_MAX,
  type MergeCandidatesInput,
} from '@/lib/schemas/candidate-merge';

import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { MergeCandidateSearch } from './merge-candidate-search';

const BLOCKING: readonly CandidateMergeFailure[] = [
  'sameGroup',
  'crossVertical',
  'forbidden',
  'gone',
];
const OUTDATED: readonly CandidateMergeFailure[] = [...BLOCKING, 'stale'];

export interface MergeCandidateDialogProps extends Required<CandidateActionLifetimeProps> {
  candidate: CandidateCard;
  onClose: () => void;
  onMergedAway: (survivorId: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function MergeCandidateDialog(props: MergeCandidateDialogProps) {
  const client = useQueryClient();
  const lifetime = useCandidateActionLifetime(props.opening, props.history);
  const [selection] = useState(
    () => new MergeSelectionLifetime(client, props.authority),
  );
  const selected = useSyncExternalStore(
    selection.subscribe,
    selection.snapshot,
    selection.snapshot,
  );
  const [terminal, setTerminal] = useState<CandidateMergeFailure | null>(null);
  const t = useTranslations('candidates.merge');
  const common = useTranslations('common');
  const matched =
    props.opening === props.history.opening &&
    props.opening.candidateId === props.candidate.id &&
    props.opening.mode === 'merge' &&
    props.opening.version === props.candidate.version &&
    props.opening.createdAt !== undefined;
  const failure =
    terminal ??
    lifetime.failure ??
    (!matched
      ? 'stale'
      : selected.kind === 'retired'
        ? selected.failure
        : null);
  if (selected.kind === 'retired' && terminal === null)
    setTerminal(selected.failure);
  useLayoutEffect(() => () => selection.dispose(), [selection]);
  useLayoutEffect(() => {
    if (failure !== null) selection.dispose();
  }, [failure, selection]);
  if (failure !== null)
    return (
      <ConfirmDialog
        open
        title={t('title')}
        error={t(`error.${failure}`)}
        confirmLabel={common('close')}
        onConfirm={props.onClose}
        onOpenChange={(open) => {
          if (!open) props.onClose();
        }}
        onCloseAutoFocus={props.onCloseAutoFocus}
      />
    );
  return (
    <MergeCandidateForm
      {...props}
      selection={selection}
      selected={selected}
      semantic={lifetime.capture}
      retire={(next) => setTerminal((previous) => previous ?? next)}
    />
  );
}

function MergeCandidateForm({
  candidate,
  opening,
  authority,
  onClose,
  onMergedAway,
  onCloseAutoFocus,
  selection,
  selected,
  semantic,
  retire,
}: MergeCandidateDialogProps & {
  selection: MergeSelectionLifetime;
  selected: MergeSelectionState;
  semantic: () => { isCurrent: () => boolean };
  retire: (failure: CandidateMergeFailure) => void;
}) {
  const t = useTranslations('candidates.merge');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const otherId = selected.kind === 'empty' ? null : selected.id;

  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [failure, setFailure] = useState<CandidateMergeFailure | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  useLayoutEffect(
    () => () => {
      attempt.current = null;
    },
    [],
  );
  const other = useQuery({
    ...candidateCardQuery(otherId ?? ''),
    enabled: otherId !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const second = otherId !== null ? other.data : undefined;
  const facts = selected.kind === 'ready' ? selected.facts : null;
  const eligible =
    facts &&
    second &&
    second.id === facts.id &&
    second.version === facts.version &&
    second.canMerge &&
    Date.parse(second.createdAt ?? '') === Date.parse(facts.createdAt);
  const sides = eligible
    ? mergeSides(
        {
          ...candidate,
          version: opening.version,
          createdAt: new Date(opening.createdAt ?? '').toISOString(),
        },
        {
          ...second,
          version: facts.version,
          createdAt: new Date(facts.createdAt).toISOString(),
        },
      )
    : null;
  const blocked = failure !== null && BLOCKING.includes(failure);

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const run = async (
    otherCardId: string,
    loserId: string,
    body: MergeCandidatesInput,
  ) => {
    const signature = JSON.stringify([loserId, body]);
    const frozen =
      attempt.current?.signature === signature
        ? attempt.current
        : { signature, key: crypto.randomUUID() };
    attempt.current = frozen;
    const active = authority.capture();
    const retained = authority.captureMutation(captureCandidateMutation);
    const intent = semantic();
    const choice = selection.capture();
    const current = () =>
      mountedRef.current &&
      active.isCurrent() &&
      retained.isCurrent() &&
      intent.isCurrent() &&
      choice.isCurrent();
    const currentKey = queryKeys.candidate(candidate.id);
    const winnerId = body.intoCandidateId;
    try {
      if (!current()) return;
      await queryClient.cancelQueries({ queryKey: currentKey });
      if (!current()) return;
      let survivor: CandidateCard;
      try {
        survivor = await mergeCandidateRequest(
          loserId,
          body,
          frozen.key,
          current,
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError')
          return;
        if (!current()) return;
        const next = classifyCandidateMergeFailure(error);
        if (
          isSessionLoss(error) ||
          OUTDATED.includes(next) ||
          next === 'mfaRequired'
        )
          retire(isSessionLoss(error) ? 'forbidden' : next);
        else if (!takeRefused(refusedTexts(error, body).reason, setRefused))
          setFailure(next);
        if (isSessionLoss(error) || OUTDATED.includes(next))
          for (const queryKey of [currentKey, queryKeys.candidate(otherCardId)])
            queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
        return;
      }
      attempt.current = null;
      const consistent = survivor.id.toLowerCase() === winnerId.toLowerCase();
      const showSuccess = consistent && current();
      if (
        consistent &&
        retained.canPublish() &&
        intent.isCurrent() &&
        choice.isCurrent()
      )
        queryClient.setQueryData(
          candidateCardQuery(winnerId).queryKey,
          survivor,
        );
      if (showSuccess && loserId === candidate.id) onMergedAway(winnerId);
      closeDeletedCandidateRead(queryClient, loserId);
      dropDeletedCandidate(queryClient, loserId);
      queryClient
        .invalidateQueries({ queryKey: queryKeys.candidate(winnerId) })
        .catch(() => undefined);
      if (showSuccess && loserId !== candidate.id) onClose();
      if (showSuccess) toast.success(t('done'));
      else if (!consistent && mountedRef.current) retire('stale');
    } finally {
      retained.dispose();
      release();
    }
  };

  const submit = (reason: string) => {
    if (!sides || !second || !tryLock()) return;
    setPending(true);
    setFailure(null);
    run(second.id, sides.loser.id, {
      intoCandidateId: sides.winner.id,
      expectedVersion: sides.loser.version,
      intoExpectedVersion: sides.winner.version,
      reason,
    }).catch(release);
  };

  const named = (card: CandidateCard) => ({
    name: card.fullName,
    number: card.publicNo,
    created: card.createdAt
      ? format.dateTime(new Date(card.createdAt), DATE_TIME)
      : '',
  });

  const preview = () => {
    if (otherId === null) return null;
    if (sides)
      return (
        <dl
          aria-label={t('summary')}
          className="flex shrink-0 flex-col gap-2 text-sm [overflow-wrap:anywhere]"
        >
          <div className="bg-accent rounded-lg p-3">
            <dt className="font-semibold">{t('stays')}</dt>
            <dd>{t('record', named(sides.winner))}</dd>
          </div>
          <div className="bg-destructive-subtle text-error-text rounded-lg p-3">
            <dt className="font-semibold">{t('disappears')}</dt>
            <dd>{t('record', named(sides.loser))}</dd>
          </div>
        </dl>
      );
    if (other.isError)
      return (
        <SectionError
          onRetry={() => void other.refetch()}
          retrying={other.isFetching}
        />
      );
    return (
      <p
        role={second ? 'alert' : 'status'}
        className="text-muted-foreground text-sm"
      >
        {second ? t('error.forbidden') : t('loading')}
      </p>
    );
  };

  return (
    <ConfirmDialog
      open
      tone="destructive"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={[t('irreversible')]}
      reason={{
        label: t('reason'),
        maxLength: CANDIDATE_MERGE_REASON_MAX,
        countLength: serverTextLength,
        refused,
      }}
      confirmLabel={t('confirm')}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={blocked || !sides}
      blockedReason={!blocked && !sides ? t('incomplete') : null}
      onConfirm={submit}
    >
      <MergeCandidateSearch
        candidateId={candidate.id}
        verticalId={candidate.verticalId}
        selectedId={otherId}
        disabled={pending}
        onSelect={(id) => {
          if (
            !mountedRef.current ||
            selection.select(id, selected.token) === null
          )
            return;
          attempt.current = null;
          setFailure(null);
        }}
      />
      {preview()}
    </ConfirmDialog>
  );
}
