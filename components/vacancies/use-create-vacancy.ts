'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import {
  conditionsAttempt,
  type ConditionsReadiness,
} from './use-conditions-readiness';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import { useSubmitLifecycle } from '@/components/vacancies/use-submit-lifecycle';
import {
  type VacancyFormMode,
  type VacancyFormValues,
} from '@/lib/vacancy-form';
import { loadSubmit, type SubmitModule } from '@/lib/vacancy-form-load';
import type { FinalFailure } from '@/lib/vacancy-form-submit';
import type { CreateVacancyBody } from '@/lib/schemas/vacancy';
import type { FormContentHandle } from '@/lib/vacancy-content-form';
import { contentAttempt } from '@/lib/vacancy-content-form';

export type CreateAlert = 'draftLimit' | 'verticalUnavailable' | null;

/**
 * Submit pipeline of the create form: validate for the pressed action, send once with one idempotency key per attempt,
 * map every answer to the form. The heavy parts live in the lazy module, so this hook stays small in the page chunk (PERF-04).
 */
export function useCreateVacancy({
  form: { handleSubmit, setError, subscribe },
  modeRef,
  guard,
  content,
  conditions,
}: {
  form: Pick<
    UseFormReturn<VacancyFormValues>,
    'handleSubmit' | 'setError' | 'subscribe'
  >;
  modeRef: RefObject<VacancyFormMode>;
  guard: RefObject<LeaveGuardHandle | null>;
  /** The lazy «Опис»/«Вимоги» fields; a press is refused until their handle is live and ready, so a save never leaves the content out. */
  content: RefObject<FormContentHandle | null>;
  conditions: ConditionsReadiness;
}) {
  const t = useTranslations('vacancyForm');
  const tVacancies = useTranslations('vacancies');
  const router = useRouter();
  const queryClient = useQueryClient();
  const attempts = useRef<ReturnType<SubmitModule['createAttemptKeys']> | null>(
    null,
  );
  const [alert, setAlert] = useState<CreateAlert>(null);
  const life = useSubmitLifecycle({
    form: { handleSubmit, subscribe },
    modeRef,
    loadLib: loadSubmit,
  });
  const { mounted, feedback, invalidFields, setPendingMode, unlock } = life;
  const generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );

  const showFailure = (
    lib: SubmitModule,
    effect: FinalFailure,
    retry: () => void,
  ) =>
    lib.showCreateFailure(
      {
        queryClient,
        t,
        tVacancies,
        setError,
        invalidFields,
        showAlert: feedback ? setAlert : null,
        router,
      },
      effect,
      retry,
    );

  const send = async (
    lib: SubmitModule,
    body: CreateVacancyBody,
    canContinue: () => boolean,
    ownsAttempt: () => boolean,
  ) => {
    if (!canContinue()) {
      if (ownsAttempt()) unlock();
      return;
    }
    setAlert(null);
    setPendingMode(body.mode);
    attempts.current ??= lib.createAttemptKeys();
    const outcome = await lib.submitCreate(
      queryClient,
      attempts.current,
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
      if (canContinue())
        showFailure(
          lib,
          outcome.effect,
          life.ifMounted(() => submit(body.mode)),
        );
      return;
    }
    // A success stays locked until the page unmounts: a press during the navigation must not create a second vacancy.
    if (!canContinue()) {
      unlock();
      return;
    }
    const href = lib.announceCreated(t, body, outcome.created);
    guard.current?.release();
    router.replace(href);
  };

  const submit = (action: VacancyFormMode) => {
    const owner = generation.current;
    const ownsAttempt = () => mounted.current && generation.current === owner;
    const ready = conditionsAttempt(conditions);
    const editors = contentAttempt(content);
    const canContinue = () => ownsAttempt() && ready() && editors() !== null;
    life.submit(
      action,
      async (lib, _values, body) => {
        const handle = editors();
        if (!handle || !canContinue()) {
          if (ownsAttempt()) unlock();
          return;
        }
        const docs = handle.collect();
        if (docs)
          await send(lib, { ...body, ...docs }, canContinue, ownsAttempt);
        else unlock();
      },
      canContinue,
    );
  };

  return {
    submit,
    pendingMode: life.pendingMode,
    pending: life.pendingMode !== null,
    lib: life.lib,
    feedback,
    alert,
    clearAlert: () => setAlert(null),
    summary: life.summary,
    announce: life.announce,
  };
}
