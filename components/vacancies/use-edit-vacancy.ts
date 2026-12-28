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
import { useSubmitLifecycle } from '@/components/vacancies/use-submit-lifecycle';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import { contentAttempt } from '@/lib/vacancy-content-form';
import {
  loadEditFeedback,
  loadEditSubmit,
  type EditFeedbackModule,
} from '@/lib/vacancy-edit-load';
import type { EditSession } from '@/lib/vacancy-edit-run';
import type {
  DraftContinuation,
  DraftDenialBaseline,
} from '@/lib/vacancy-edit-submit';
import type {
  FilledField,
  VacancyFormMode,
  VacancyFormValues,
} from '@/lib/vacancy-form';

export const FILLED_FIELDS: readonly FilledField[] = ['headcount'];
export const FILLED_FIELDS_WITH_PROBATION: readonly FilledField[] = [
  'headcount',
  'probationDays',
];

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
  const attempts = useRef<EditSession['attempts']['current']>(null);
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
          queueMicrotask(() => {
            if (active.current && !denialReloadStarted(queryClient))
              router.refresh();
          });
          return true;
        },
      },
    };
  };

  const session = (): EditSession => ({
    queryClient,
    vacancyId: vacancy.id,
    t,
    tEdit,
    router,
    setError,
    reset,
    invalidFields,
    focusFirstInvalid,
    clearSummary,
    unlock,
    setPendingMode,
    setStale,
    loadStaleUi: () =>
      void loadEditFeedback().then(
        (loaded) => mounted.current && setStaleUi(loaded),
        () => undefined,
      ),
    setBaseline,
    setContentBaseline,
    mounted,
    guard,
    stored,
    storedContent,
    shown,
    currentShown,
    submission,
    attempts,
    continuation,
  });

  const submit = (action: VacancyFormMode) => {
    if (!active.current || denied.current) return;
    const conditionsReady = conditionsAttempt(conditions);
    const editors = contentAttempt(content);
    const ready = () => conditionsReady() && editors() !== null;
    life.submit(
      action,
      (lib, values, body) =>
        lib.sendEdit(
          session(),
          values,
          body,
          action,
          ready,
          editors,
          ifMounted(() => submit(action)),
        ),
      ready,
    );
  };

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
      await lib.reloadDraft(session(), control, retry);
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
