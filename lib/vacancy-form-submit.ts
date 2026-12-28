import type { QueryClient } from '@tanstack/react-query';
import type { RefObject } from 'react';
import type { useTranslations } from 'next-intl';
import type {
  FieldErrors,
  ResolverResult,
  UseFormReturn,
  UseFormSetError,
} from 'react-hook-form';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import { apiRequest } from '@/lib/api-client';
import { activePositionsQuery } from '@/lib/queries/positions';
import {
  assignableTeamLeadsQuery,
  teamLeadKeys,
} from '@/lib/queries/team-leads';
import type { PositionList } from '@/lib/schemas/position';
import { queryKeys } from '@/lib/query-keys';
import {
  vacancyDetailSchema,
  type CreateVacancyBody,
} from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import { vacancyPageUrlSearch } from '@/lib/vacancy-filters';
import {
  savedVacancyListSearch,
  vacancyListHref,
} from '@/lib/vacancy-list-memory';
import { VACANCY_DRAFT_LIMIT } from '@/lib/vacancy-limits';
import {
  type FilledField,
  type VacancyFormErrors,
  type VacancyFormField,
  type VacancyFormMode,
  type VacancyFormValues,
} from '@/lib/vacancy-form';
import { planFailure, type FailureEffect } from '@/lib/vacancy-form-failure';
import { parseVacancyForm } from '@/lib/vacancy-form-parse';
import {
  applyCreatedVacancy,
  createAttemptKeys,
} from '@/lib/vacancy-create-result';
import {
  noteVacancyWriteFailure,
  watchVacancySession,
} from '@/lib/vacancy-detail-cache';
import { normalizeSalaryText } from '@/lib/vacancy-salary';

export { parseVacancyForm };
export { filterOptions } from '@/components/ui/combobox-shared';
export {
  applyCreatedVacancy,
  createAttemptKeys,
} from '@/lib/vacancy-create-result';
export { serverTextLength } from '@/lib/text-length';
export { normalizeSalaryText };

export const vacancyDraftLandingHref = (
  verticalId: string,
  vacancyId: string,
) =>
  `/vacancies?${vacancyPageUrlSearch({
    filters: { status: 'DRAFT', vertical: verticalId },
    selected: vacancyId,
  })}`;

export const createVacancy = (body: CreateVacancyBody, key: string) =>
  apiRequest('/vacancies', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: vacancyDetailSchema,
  });

type CreatedVacancy = Awaited<ReturnType<typeof createVacancy>>;

export type FinalFailure = Exclude<FailureEffect, { readonly type: 'retry' }>;

export type CreateOutcome =
  | { readonly status: 'created'; readonly created: CreatedVacancy }
  | { readonly status: 'failed'; readonly effect: FinalFailure }
  | { readonly status: 'cancelled' };

export async function submitCreate(
  queryClient: QueryClient,
  attempts: ReturnType<typeof createAttemptKeys>,
  body: CreateVacancyBody,
  canContinue: () => boolean = () => true,
): Promise<CreateOutcome> {
  const stillAllowed = watchVacancySession(queryClient);
  const isCurrent = () => canContinue() && stillAllowed();
  for (let retried = false; ; retried = true) {
    if (!isCurrent()) return { status: 'cancelled' };
    try {
      const created = await createVacancy(body, attempts.keyFor(body));
      await applyCreatedVacancy(queryClient, created, stillAllowed);
      if (!isCurrent()) return { status: 'cancelled' };
      return { status: 'created', created };
    } catch (error) {
      if (!isCurrent()) return { status: 'cancelled' };
      noteVacancyWriteFailure(queryClient, error);
      const effect = planFailure(error, retried, {
        hasSalaryAmount:
          body.salaryMinMinor != null || body.salaryMaxMinor != null,
      });
      if (effect.type !== 'retry') return { status: 'failed', effect };
      if (!isCurrent()) return { status: 'cancelled' };
      attempts.reset();
    }
  }
}

export interface PositionsSeed {
  readonly list: PositionList;
  readonly loadedAt: number;
}

export function fetchActivePositions(
  queryClient: QueryClient,
  verticalId: string,
  initialVerticalId: string,
  seed: PositionsSeed | undefined,
) {
  const { queryKey } = activePositionsQuery(verticalId);
  if (
    seed &&
    verticalId === initialVerticalId &&
    !queryClient.getQueryData(queryKey)
  )
    queryClient.setQueryData(queryKey, seed.list, { updatedAt: seed.loadedAt });
  return queryClient.fetchQuery(activePositionsQuery(verticalId));
}

export async function applyDraftLimitHit(queryClient: QueryClient) {
  const queryKey = queryKeys.vacancyDraftCount();
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, { count: VACANCY_DRAFT_LIMIT });
}

export const positionOptions = (list: PositionList) =>
  list.items.map((position) => ({
    value: position.id,
    label: position.name,
  }));

export const teamLeadOptions = (
  list: Awaited<ReturnType<typeof fetchAssignableTeamLeads>>,
  t: Translate,
  vertical: string,
) =>
  list.items.map((lead) => ({
    value: lead.id,
    label: lead.fullName,
    avatar: true,
    description:
      lead.priority === null
        ? t('teamLead.option', { vertical })
        : t('teamLead.optionPriority', { vertical, priority: lead.priority }),
  }));

export const refreshAssignableTeamLeads = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: teamLeadKeys.all });

export function refreshAfterFieldErrors(
  queryClient: QueryClient,
  errors: VacancyFormErrors,
) {
  if (errors.positionId === 'positionInactive')
    void queryClient.invalidateQueries({ queryKey: queryKeys.positionsAll() });
  if (errors.teamLeadId) void refreshAssignableTeamLeads(queryClient);
}

export const fetchAssignableTeamLeads = (
  queryClient: QueryClient,
  verticalId: string,
) => queryClient.fetchQuery(assignableTeamLeadsQuery(verticalId));

export const cachedPositionName = (
  queryClient: QueryClient,
  verticalId: string,
  positionId: string,
) =>
  queryClient
    .getQueryData(activePositionsQuery(verticalId).queryKey)
    ?.items.find((position) => position.id === positionId)?.name;

const toFieldErrors = (
  errors: VacancyFormErrors,
): FieldErrors<VacancyFormValues> =>
  Object.fromEntries(
    Object.entries(errors).map(([field, code]) => [
      field,
      { type: 'validate', message: code },
    ]),
  );

export function resolveVacancyForm(
  values: VacancyFormValues,
  mode: VacancyFormMode,
  filled: readonly FilledField[] = [],
): ResolverResult<VacancyFormValues> {
  const result = parseVacancyForm(values, mode, filled);
  return result.ok
    ? { values, errors: {} }
    : { values: {}, errors: toFieldErrors(result.errors) };
}

export function applyPosition(
  {
    getValues,
    setValue,
  }: Pick<UseFormReturn<VacancyFormValues>, 'getValues' | 'setValue'>,
  errors: FieldErrors<VacancyFormValues>,
  autoTitle: string,
  id: string,
  name: string | undefined,
): string {
  setValue('positionId', id, {
    shouldDirty: true,
    shouldTouch: true,
    shouldValidate: Boolean(errors.positionId),
  });
  const current = getValues('title');
  if (id && name && (current === '' || current === autoTitle)) {
    setValue('title', name, {
      shouldDirty: true,
      shouldValidate: Boolean(errors.title),
    });
    return name;
  }
  if (!id && autoTitle && current === autoTitle) {
    setValue('title', '', { shouldDirty: true });
    return '';
  }
  return autoTitle;
}

type Translate = ReturnType<typeof useTranslations<'vacancyForm'>>;

export function showFailureToast(
  t: Translate,
  effect: Extract<FinalFailure, { readonly type: 'toast' }>,
  retry: () => void,
) {
  toast[effect.tone](t(`toast.${effect.title}`), {
    description: effect.description && t(`toast.${effect.description}`),
    action: effect.retry
      ? { label: t('toast.retry'), onAction: retry }
      : undefined,
  });
}

export function announceCreated(
  t: Translate,
  body: CreateVacancyBody,
  created: CreatedVacancy,
): string {
  toast.success(
    t(body.mode === 'PUBLISH' ? 'toast.created' : 'toast.draftSaved'),
    {
      description: t('toast.summary', {
        number: created.number,
        title: created.title,
      }),
    },
  );
  return body.mode === 'PUBLISH'
    ? `/vacancies/${created.id}`
    : vacancyDraftLandingHref(created.vertical.id, created.id);
}

export const showAlertToast = (
  t: Translate,
  tVacancies: ReturnType<typeof useTranslations<'vacancies'>>,
  alert: 'draftLimit' | 'verticalUnavailable',
) =>
  toast.error(
    alert === 'draftLimit'
      ? tVacancies('createErrors.draftLimitReached', {
          count: VACANCY_DRAFT_LIMIT,
        })
      : t('alerts.verticalUnavailable'),
  );

export function markFieldErrors(
  queryClient: QueryClient,
  setError: UseFormSetError<VacancyFormValues>,
  errors: Parameters<typeof refreshAfterFieldErrors>[1],
) {
  for (const [field, code] of Object.entries(errors))
    setError(field as VacancyFormField, { type: 'server', message: code });
  refreshAfterFieldErrors(queryClient, errors);
  return Object.keys(errors);
}

export function showCreateFailure(
  view: {
    readonly queryClient: QueryClient;
    readonly t: Translate;
    readonly tVacancies: ReturnType<typeof useTranslations<'vacancies'>>;
    readonly setError: UseFormSetError<VacancyFormValues>;
    readonly invalidFields: (invalid: readonly string[]) => void;
    readonly showAlert:
      ((alert: 'draftLimit' | 'verticalUnavailable') => void) | null;
    readonly router: { refresh(): void };
  },
  effect: FinalFailure,
  retry: () => void,
) {
  const { queryClient, t, tVacancies, showAlert, router } = view;
  if (effect.type === 'fields') {
    view.invalidFields(
      markFieldErrors(queryClient, view.setError, effect.errors),
    );
  } else if (effect.type === 'alert') {
    if (effect.alert === 'draftLimit')
      applyDraftLimitHit(queryClient).catch(() => undefined);
    if (showAlert) showAlert(effect.alert);
    else showAlertToast(t, tVacancies, effect.alert);
    if (effect.alert === 'verticalUnavailable') router.refresh();
  } else {
    showFailureToast(t, effect, retry);
    if (effect.title === 'forbidden') router.refresh();
  }
}

export const rememberedListHref = () =>
  vacancyListHref(savedVacancyListSearch());

export interface CreateSession {
  readonly queryClient: QueryClient;
  readonly t: Translate;
  readonly tVacancies: Parameters<typeof showCreateFailure>[0]['tVacancies'];
  readonly setError: UseFormSetError<VacancyFormValues>;
  readonly invalidFields: (invalid: readonly string[]) => void;
  readonly showAlert: Parameters<typeof showCreateFailure>[0]['showAlert'];
  readonly clearAlert: () => void;
  readonly router: { refresh(): void; replace(href: string): void };
  readonly guard: RefObject<LeaveGuardHandle | null>;
  readonly attempts: RefObject<ReturnType<typeof createAttemptKeys> | null>;
  readonly setPendingMode: (mode: VacancyFormMode) => void;
  readonly unlock: () => void;
}

export async function sendCreate(
  session: CreateSession,
  body: CreateVacancyBody,
  canContinue: () => boolean,
  ownsAttempt: () => boolean,
  resubmit: () => void,
) {
  const { queryClient, unlock } = session;
  if (!canContinue()) {
    if (ownsAttempt()) unlock();
    return;
  }
  session.clearAlert();
  session.setPendingMode(body.mode);
  session.attempts.current ??= createAttemptKeys();
  const outcome = await submitCreate(
    queryClient,
    session.attempts.current,
    body,
    canContinue,
  );
  if (!ownsAttempt()) return;
  if (outcome.status === 'cancelled') {
    unlock();
    return;
  }
  if (outcome.status === 'failed') {
    unlock();
    if (canContinue()) showCreateFailure(session, outcome.effect, resubmit);
    return;
  }
  if (!canContinue()) {
    unlock();
    return;
  }
  const href = announceCreated(session.t, body, outcome.created);
  session.guard.current?.release();
  session.router.replace(href);
}
