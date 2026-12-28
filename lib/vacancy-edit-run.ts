import type { QueryClient } from '@tanstack/react-query';
import type { RefObject } from 'react';
import type { UseFormReset, UseFormSetError } from 'react-hook-form';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import { focusField } from '@/components/vacancies/use-field-summary';
import type { CreateVacancyBody, VacancyDetail } from '@/lib/schemas/vacancy';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import type { VacancyFormMode, VacancyFormValues } from '@/lib/vacancy-form';
import {
  adoptVacancyDetail,
  announceEdited,
  buildPatch,
  createAttemptKeys,
  createDraftContinuation,
  loadDraftContent,
  loadLatestVacancy,
  planEditFailure,
  showEditFailure,
  submitEdit,
  vacancyDraftLandingHref,
  vacancyFormValues,
  watchVacancyAccess,
  withContentChanges,
  type DraftContinuation,
  type DraftDenialBaseline,
  type EditFinalFailure,
} from '@/lib/vacancy-edit-submit';

export * from '@/lib/vacancy-edit-submit';

type FailureView = Parameters<typeof showEditFailure>[0];

export interface EditSession {
  readonly queryClient: QueryClient;
  readonly vacancyId: string;
  readonly t: FailureView['t'];
  readonly tEdit: FailureView['tEdit'];
  readonly router: FailureView['router'];
  readonly setError: UseFormSetError<VacancyFormValues>;
  readonly reset: UseFormReset<VacancyFormValues>;
  readonly invalidFields: FailureView['invalidFields'];
  readonly focusFirstInvalid: FailureView['focusFirstInvalid'];
  readonly clearSummary: () => void;
  readonly unlock: () => void;
  readonly setPendingMode: (mode: VacancyFormMode) => void;
  readonly setStale: (stale: boolean) => void;
  readonly loadStaleUi: () => void;
  readonly setBaseline: (vacancy: VacancyDetail) => void;
  readonly setContentBaseline: (docs: ContentDocs) => void;
  readonly mounted: RefObject<boolean>;
  readonly guard: RefObject<LeaveGuardHandle | null>;
  readonly stored: RefObject<VacancyDetail>;
  readonly storedContent: RefObject<ContentDocs>;
  readonly shown: { readonly teamLead: boolean; readonly probation: boolean };
  readonly currentShown: RefObject<{ readonly probation: boolean }>;
  readonly submission: RefObject<symbol | null>;
  readonly attempts: RefObject<ReturnType<typeof createAttemptKeys> | null>;
  readonly continuation: () => {
    owner: DraftContinuation;
    baseline: DraftDenialBaseline;
  };
}

function adopt(session: EditSession, next: VacancyDetail, docs: ContentDocs) {
  session.stored.current = next;
  session.storedContent.current = docs;
  session.setBaseline(next);
  session.setContentBaseline(docs);
  session.reset(
    vacancyFormValues(next, session.currentShown.current.probation),
  );
}

const showFailure = (
  session: EditSession,
  effect: EditFinalFailure,
  retry: () => void,
  publishRefused = false,
) =>
  showEditFailure(
    {
      queryClient: session.queryClient,
      t: session.t,
      tEdit: session.tEdit,
      setError: session.setError,
      invalidFields: session.invalidFields,
      focusFirstInvalid: session.focusFirstInvalid,
      id: session.stored.current.id,
      router: session.router,
      setStale: session.setStale,
      loadStaleUi: session.loadStaleUi,
      release: () => session.guard.current?.release(),
    },
    effect,
    retry,
    publishRefused,
  );

export async function sendEdit(
  session: EditSession,
  values: VacancyFormValues,
  body: CreateVacancyBody,
  action: VacancyFormMode,
  ready: () => boolean,
  editors: () => FormContentHandle | null,
  resubmit: () => void,
) {
  const { queryClient, unlock, shown } = session;
  const attempt = Symbol();
  session.submission.current = attempt;
  const owned = session.continuation();
  const owner = createDraftContinuation(
    queryClient,
    session.vacancyId,
    owned.owner,
    owned.baseline,
  );
  const control: DraftContinuation = {
    ...owner,
    isCurrent: () => owner.isCurrent() && ready(),
  };
  const releaseCancelled = () => {
    if (session.submission.current === attempt && owner.isCurrent()) {
      session.submission.current = null;
      unlock();
    }
  };
  if (!control.isCurrent()) {
    releaseCancelled();
    return;
  }
  const current = session.stored.current;
  const plan = buildPatch(
    vacancyFormValues(current, shown.probation),
    values,
    body,
    shown,
  );
  if (!plan.ok) {
    unlock();
    showFailure(
      session,
      { type: 'fields', errors: plan.errors },
      () => undefined,
    );
    return;
  }
  const handle = editors();
  const docs = handle?.collect();
  if (!docs) {
    unlock();
    return;
  }
  const changes = withContentChanges(plan.changes, docs);
  session.setStale(false);
  session.setPendingMode(action);
  session.attempts.current ??= createAttemptKeys();
  const outcome = await submitEdit(
    queryClient,
    session.attempts.current,
    {
      id: current.id,
      version: current.version,
      action,
      changes,
      everything: plan.everything,
      content: { ...session.storedContent.current, ...docs },
      hasSalaryAmount:
        values.salaryMin.trim() !== '' || values.salaryMax.trim() !== '',
    },
    watchVacancyAccess(queryClient, current.id),
    control,
  );
  if (!control.isCurrent() || outcome.status === 'cancelled') {
    releaseCancelled();
    return;
  }
  if (outcome.status === 'failed') {
    unlock();
    if (!session.mounted.current) return;
    if (outcome.saved)
      adopt(session, outcome.saved, {
        ...session.storedContent.current,
        ...docs,
      });
    showFailure(session, outcome.effect, resubmit, outcome.stage === 'publish');
    return;
  }
  if (!session.mounted.current) return;
  const href = outcome.vacancy
    ? announceEdited(session.t, action, outcome.vacancy)
    : vacancyDraftLandingHref(current.vertical.id, current.id);
  session.guard.current?.release();
  session.router.replace(href);
}

export async function reloadDraft(
  session: EditSession,
  control: DraftContinuation,
  retry: () => void,
) {
  if (!control.isCurrent()) return;
  const { queryClient, stored } = session;
  try {
    const [latest, docs] = await Promise.all([
      loadLatestVacancy(queryClient, stored.current.id, control),
      loadDraftContent(queryClient, stored.current.id, control),
    ]);
    if (!control.isCurrent()) return;
    if (
      latest.status === 'DRAFT' &&
      docs.status === 'DRAFT' &&
      latest.id === docs.id &&
      latest.version === docs.version
    ) {
      if (!(await adoptVacancyDetail(queryClient, latest, control.isCurrent)))
        return;
      if (!control.isCurrent()) return;
      adopt(session, latest, {
        descriptionDoc: docs.descriptionDoc,
        requirementsDoc: docs.requirementsDoc,
      });
      session.setStale(false);
      session.clearSummary();
      focusField('title');
    } else
      showFailure(
        session,
        { type: latest.status === 'DRAFT' ? 'stale' : 'notDraft' },
        retry,
      );
  } catch (error) {
    if (control.isCurrent())
      showFailure(session, planEditFailure(error, true), retry);
  }
}
