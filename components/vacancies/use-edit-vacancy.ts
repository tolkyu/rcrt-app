'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { denialReloadStarted, logOf } from '@/lib/denial-log';
import type { UseFormReturn } from 'react-hook-form';
import {
  conditionsAttempt,
  type ConditionsReadiness,
} from './use-conditions-readiness';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import { focusField } from '@/components/vacancies/use-field-summary';
import { useSubmitLifecycle } from '@/components/vacancies/use-submit-lifecycle';
import type { CreateVacancyBody, VacancyDetail } from '@/lib/schemas/vacancy';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import { contentAttempt } from '@/lib/vacancy-content-form';
import {
  loadEditFeedback,
  loadEditSubmit,
  type EditFeedbackModule,
  type EditModule,
} from '@/lib/vacancy-edit-load';
import type {
  DraftContinuation,
  DraftDenialBaseline,
  EditFinalFailure,
} from '@/lib/vacancy-edit-submit';
import {
  type FilledField,
  type VacancyFormMode,
  type VacancyFormValues,
} from '@/lib/vacancy-form';

/** A patch has no null for headcount or probation, so a blank one is a required-field error (never a silent keep). */
export const FILLED_FIELDS: readonly FilledField[] = ['headcount'];
export const FILLED_FIELDS_WITH_PROBATION: readonly FilledField[] = [
  'headcount',
  'probationDays',
];

/**
 * Send pipeline of the edit form: the shared press lifecycle, then the diff (PATCH, then publish), every answer mapped to the form.
 * The heavy parts live in the lazy module, so this hook stays small in the page chunk (PERF-04).
 */
export function useEditVacancy({
  form: { handleSubmit, setError, subscribe, reset },
  modeRef,
  guard,
  vacancy,
  initialContent,
  content,
  conditions,
  shown,
}: {
  form: Pick<
    UseFormReturn<VacancyFormValues>,
    'handleSubmit' | 'setError' | 'subscribe' | 'reset'
  >;
  modeRef: RefObject<VacancyFormMode>;
  guard: RefObject<LeaveGuardHandle | null>;
  vacancy: VacancyDetail;
  initialContent: ContentDocs;
  /** The lazy «Опис»/«Вимоги» fields; a press is refused until their handle is live and ready, so a save never leaves the content out. */
  content: RefObject<FormContentHandle | null>;
  conditions: ConditionsReadiness;
  shown: { readonly teamLead: boolean; readonly probation: boolean };
}) {
  const [unavailable, setUnavailable] = useState<'session' | 'notFound' | null>(
    null,
  );
  const denied = useRef(false);
  const active = useRef(true);
  const generation = useRef(0);
  const currentShown = useRef(shown);
  useLayoutEffect(() => {
    currentShown.current = shown;
  });
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      generation.current += 1;
    };
  }, []);
  const t = useTranslations('vacancyForm');
  const tEdit = useTranslations('vacancyForm.edit');
  const router = useRouter();
  const queryClient = useQueryClient();
  const submission = useRef<symbol | null>(null);
  const attempts = useRef<ReturnType<EditModule['createAttemptKeys']> | null>(
    null,
  );
  // The draft as the server last stored it: the version every send is checked against. A ref, so a retry never reads an older render.
  const stored = useRef(vacancy);
  const [baseline, setBaseline] = useState(vacancy);
  const storedContent = useRef(initialContent);
  const [contentBaseline, setContentBaseline] = useState(initialContent);
  const [staleUi, setStaleUi] = useState<EditFeedbackModule | null>(null);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const life = useSubmitLifecycle({
    form: { handleSubmit, subscribe },
    modeRef,
    loadLib: loadEditSubmit,
    filled: shown.probation ? FILLED_FIELDS_WITH_PROBATION : FILLED_FIELDS,
  });
  const {
    mounted,
    tryLock,
    unlock,
    ifMounted,
    speakOffline,
    setPendingMode,
    invalidFields,
    focusFirstInvalid,
    clearSummary,
  } = life;

  const continuation = (
    ready: () => boolean = () => true,
  ): { owner: DraftContinuation; baseline: DraftDenialBaseline } => {
    const epoch = generation.current;
    const log = logOf(queryClient);
    const baseline = {
      everything: log.everything,
      own: log.byId.get(vacancy.id.toLowerCase()) ?? 0,
    };
    return {
      baseline,
      owner: {
        isCurrent: () =>
          active.current &&
          mounted.current &&
          !denied.current &&
          generation.current === epoch &&
          ready(),
        onReadDenied: (_error, scope) => {
          if (!active.current || generation.current !== epoch || denied.current)
            return false;
          denied.current = true;
          guard.current?.release();
          content.current = null;
          storedContent.current = {
            descriptionDoc: null,
            requirementsDoc: null,
          };
          flushSync(() => {
            setContentBaseline(storedContent.current);
            setUnavailable(scope === 'session' ? 'session' : 'notFound');
          });
          // Existing server boundaries choose login, not-found or MFA on refresh.
          queueMicrotask(() => {
            if (active.current && !denialReloadStarted(queryClient))
              router.refresh();
          });
          return true;
        },
      },
    };
  };

  /** Makes `next` the stored draft and puts its values in the form (nothing typed is left to lose by then). */
  const adopt = (lib: EditModule, next: VacancyDetail, docs: ContentDocs) => {
    stored.current = next;
    storedContent.current = docs;
    setBaseline(next);
    setContentBaseline(docs);
    reset(lib.vacancyFormValues(next, currentShown.current.probation));
  };

  /** `retry` repeats the action that failed (a save or a reload), so a toast button never runs another one. */
  const showFailure = (
    lib: EditModule,
    effect: EditFinalFailure,
    retry: () => void,
    publishRefused = false,
  ) =>
    lib.showEditFailure(
      {
        queryClient,
        t,
        tEdit,
        setError,
        invalidFields,
        focusFirstInvalid,
        id: stored.current.id,
        router,
        setStale,
        loadStaleUi: () =>
          void loadEditFeedback().then(
            (loaded) => mounted.current && setStaleUi(loaded),
            () => undefined,
          ),
        release: () => guard.current?.release(),
      },
      effect,
      retry,
      publishRefused,
    );

  const send = async (
    lib: EditModule,
    values: VacancyFormValues,
    body: CreateVacancyBody,
    action: VacancyFormMode,
    ready: () => boolean,
    editors: () => FormContentHandle | null,
  ) => {
    const attempt = Symbol();
    submission.current = attempt;
    const owned = continuation();
    const owner = lib.createDraftContinuation(
      queryClient,
      vacancy.id,
      owned.owner,
      owned.baseline,
    );
    const control: DraftContinuation = {
      ...owner,
      isCurrent: () => owner.isCurrent() && ready(),
    };
    const releaseCancelled = () => {
      if (submission.current === attempt && owner.isCurrent()) {
        submission.current = null;
        unlock();
      }
    };
    if (!control.isCurrent()) {
      releaseCancelled();
      return;
    }
    const current = stored.current;
    const plan = lib.buildPatch(
      lib.vacancyFormValues(current, shown.probation),
      values,
      body,
      shown,
    );
    if (!plan.ok) {
      // The form already insists on these fields; this keeps a state without a patch from ever being dropped.
      unlock();
      showFailure(
        lib,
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
    const changes = lib.withContentChanges(plan.changes, docs);
    setStale(false);
    setPendingMode(action);
    attempts.current ??= lib.createAttemptKeys();
    const outcome = await lib.submitEdit(
      queryClient,
      attempts.current,
      {
        id: current.id,
        version: current.version,
        action,
        changes,
        everything: plan.everything,
        content: { ...storedContent.current, ...docs },
        hasSalaryAmount:
          values.salaryMin.trim() !== '' || values.salaryMax.trim() !== '',
      },
      lib.watchVacancyAccess(queryClient, current.id),
      control,
    );
    if (!control.isCurrent() || outcome.status === 'cancelled') {
      releaseCancelled();
      return;
    }
    if (outcome.status === 'failed') {
      unlock();
      if (!mounted.current) return;
      // The PATCH worked and the publish did not: the draft is saved, so the form is clean again.
      if (outcome.saved)
        adopt(lib, outcome.saved, { ...storedContent.current, ...docs });
      showFailure(
        lib,
        outcome.effect,
        ifMounted(() => submit(action)),
        outcome.stage === 'publish',
      );
      return;
    }
    // A success stays locked until the page unmounts: a press during the navigation must not send a second request.
    if (!mounted.current) return;
    const href = outcome.vacancy
      ? lib.announceEdited(t, action, outcome.vacancy)
      : lib.vacancyDraftLandingHref(current.vertical.id, current.id);
    guard.current?.release();
    router.replace(href);
  };

  const submit = (action: VacancyFormMode) => {
    if (!active.current || denied.current) return;
    const conditionsReady = conditionsAttempt(conditions);
    const editors = contentAttempt(content);
    const ready = () => conditionsReady() && editors() !== null;
    life.submit(
      action,
      (lib, values, body) => send(lib, values, body, action, ready, editors),
      ready,
    );
  };

  /** «Завантажити актуальну»: replaces the form with the stored draft; a stored draft that is no longer one leaves the form. */
  const reloadLatest = async () => {
    const owned = continuation();
    let control = owned.owner;
    if (!control.isCurrent() || !tryLock()) return;
    setReloading(true);
    const retry = ifMounted(() => void reloadLatest());
    try {
      const lib = await loadEditSubmit();
      control = lib.createDraftContinuation(
        queryClient,
        vacancy.id,
        owned.owner,
        owned.baseline,
      );
      if (!control.isCurrent()) return;
      try {
        const [latest, docs] = await Promise.all([
          lib.loadLatestVacancy(queryClient, stored.current.id, control),
          lib.loadDraftContent(queryClient, stored.current.id, control),
        ]);
        if (!control.isCurrent()) return;
        if (
          latest.status === 'DRAFT' &&
          docs.status === 'DRAFT' &&
          latest.id === docs.id &&
          latest.version === docs.version
        ) {
          if (
            !(await lib.adoptVacancyDetail(
              queryClient,
              latest,
              control.isCurrent,
            ))
          )
            return;
          if (!control.isCurrent()) return;
          adopt(lib, latest, {
            descriptionDoc: docs.descriptionDoc,
            requirementsDoc: docs.requirementsDoc,
          });
          setStale(false);
          clearSummary();
          // The alert and its button are gone: focus goes back into the form instead of to the page.
          focusField('title');
        } else
          showFailure(
            lib,
            { type: latest.status === 'DRAFT' ? 'stale' : 'notDraft' },
            retry,
          );
      } catch (error) {
        if (control.isCurrent())
          showFailure(lib, lib.planEditFailure(error, true), retry);
      }
    } catch {
      if (control.isCurrent()) speakOffline(() => void reloadLatest());
    } finally {
      if (control.isCurrent()) {
        unlock();
        setReloading(false);
      }
    }
  };

  return {
    unavailable,
    submit,
    reloadLatest,
    pendingMode: life.pendingMode,
    pending: life.pendingMode !== null || reloading,
    reloading,
    lib: life.lib,
    feedback: life.feedback,
    staleUi,
    stale,
    summary: life.summary,
    announce: life.announce,
    baseline,
    contentBaseline,
  };
}
