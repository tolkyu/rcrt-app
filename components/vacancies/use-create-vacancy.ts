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
import type { VacancyFormMode, VacancyFormValues } from '@/lib/vacancy-form';
import { loadSubmit } from '@/lib/vacancy-form-load';
import type { CreateSession } from '@/lib/vacancy-form-submit';
import type { FormContentHandle } from '@/lib/vacancy-content-form';
import { contentAttempt } from '@/lib/vacancy-content-form';

export type CreateAlert = 'draftLimit' | 'verticalUnavailable' | null;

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
  content: RefObject<FormContentHandle | null>;
  conditions: ConditionsReadiness;
}) {
  const t = useTranslations('vacancyForm');
  const tVacancies = useTranslations('vacancies');
  const router = useRouter();
  const queryClient = useQueryClient();
  const attempts = useRef<CreateSession['attempts']['current']>(null);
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

  const session = (): CreateSession => ({
    queryClient,
    t,
    tVacancies,
    setError,
    invalidFields,
    showAlert: feedback ? setAlert : null,
    clearAlert: () => setAlert(null),
    router,
    guard,
    attempts,
    setPendingMode,
    unlock,
  });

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
          await lib.sendCreate(
            session(),
            { ...body, ...docs },
            canContinue,
            ownsAttempt,
            life.ifMounted(() => submit(body.mode)),
          );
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
