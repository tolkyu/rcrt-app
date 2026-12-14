'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { LeaveGuardHandle } from '@/components/ui/use-leave-guard';
import type { StoredCandidate } from '@/lib/candidate-form';
import type { CandidateSendModule } from '@/lib/candidate-form-load';
import type {
  CandidateBaseline,
  CandidatePatch,
} from '@/lib/candidate-form-parse';
import { storedFormValues } from '@/lib/candidate-stored';
import { toast } from '@/lib/toast';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import type { CandidateDuplicate } from './candidate-create-run';
import {
  loadCandidateEditSubmit,
  type CandidateEditResultsModule,
} from './load-candidate-edit-submit';
import { useCandidateForm } from './use-candidate-form';

const candidateBaseline = (stored: StoredCandidate): CandidateBaseline => ({
  version: stored.version,
  values: storedFormValues(stored, VACANCY_SALARY_CURRENCIES[0]),
  summary: stored.summaryDoc,
});

type Awaiting =
  | { readonly kind: 'reload' }
  | { readonly kind: 'verify'; readonly body: CandidatePatch };

export function useCandidateEdit(
  stored: StoredCandidate,
  guard: RefObject<LeaveGuardHandle | null>,
  actorId: string,
) {
  const t = useTranslations('candidates');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [baseline, setBaseline] = useState(() => candidateBaseline(stored));
  const baselineRef = useRef(baseline);
  const [summaryKey, setSummaryKey] = useState(0);
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<CandidateEditResultsModule | null>(
    null,
  );
  const [duplicate, setDuplicate] = useState<CandidateDuplicate | null>(null);
  const [stale, setStale] = useState(false);
  const [done, setDone] = useState(false);
  const unsure = useRef(false);
  const awaiting = useRef<Awaiting | null>(null);
  const handle = useCandidateForm({
    defaultValues: baseline.values,
    initialSummary: baseline.summary,
    sourcer: false,
    resolve: (lib, values, summary) =>
      lib.resolveCandidateEdit(values, summary, baselineRef.current),
  });
  const { form, lock, resetSummary, clearSummaryList } = handle;
  const { subscribe } = form;
  const href = `/candidates/${stored.id}`;

  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: () => {
          setDuplicate(null);
          clearSummaryList();
        },
      }),
    [subscribe, clearSummaryList],
  );

  const unlock = () => {
    lock.release();
    flushSync(() => setPending(false));
  };
  const leave = () => {
    guard.current?.release();
    router.replace(href);
  };
  const saved = () => {
    setDone(true);
    toast.success(t('edit.saved'));
    leave();
  };
  const offline = () =>
    toast.error(t('form.toast.noConnection'), {
      description: t('form.toast.noConnectionDescription'),
      action: {
        label: t('form.toast.retry'),
        onAction: () => {
          if (lock.mountedRef.current) void submit();
        },
      },
    });
  const showStale = () => {
    unlock();
    setStale(true);
  };

  const adopt = useRef<(next: StoredCandidate) => void>(undefined);
  useEffect(() => {
    adopt.current = (next) => {
      const wanted = awaiting.current;
      if (!wanted || next.version === baselineRef.current.version) return;
      awaiting.current = null;
      if (wanted.kind === 'verify') {
        void loadCandidateEditSubmit()
          .then(([lib]) => {
            if (!lock.mountedRef.current) return;
            if (lib.patchIsStored(wanted.body, next)) saved();
            else showStale();
          })
          .catch(showStale);
        return;
      }
      const fresh = candidateBaseline(next);
      baselineRef.current = fresh;
      setBaseline(fresh);
      form.reset(fresh.values);
      resetSummary(fresh.summary);
      setSummaryKey((key) => key + 1);
      setStale(false);
      unsure.current = false;
      unlock();
    };
  });
  useEffect(() => adopt.current?.(stored), [stored]);

  const reload = () => {
    if (!lock.tryLock()) return;
    setPending(true);
    awaiting.current = { kind: 'reload' };
    router.refresh();
  };

  const submit = async () => {
    if (done || stale || !lock.tryLock()) return;
    setPending(true);
    let lib: CandidateSendModule;
    let loaded: CandidateEditResultsModule;
    try {
      [lib, loaded] = await loadCandidateEditSubmit();
    } catch {
      if (!lock.mountedRef.current) return;
      unlock();
      offline();
      return;
    }
    if (!lock.mountedRef.current) return;
    setResults(loaded);
    setDuplicate(null);
    await loaded.submitCandidateEdit({
      id: stored.id,
      lib,
      actorId,
      handle,
      baseline: baselineRef.current,
      unsure: unsure.current,
      queryClient,
      t,
      unlock,
      offline,
      refresh: () => router.refresh(),
      leave,
      saved,
      markUnsure: () => {
        unsure.current = true;
      },
      verify: (body) => {
        awaiting.current = { kind: 'verify', body };
        router.refresh();
      },
      showStale: () => setStale(true),
      showDuplicate: setDuplicate,
    });
  };

  return {
    handle,
    baseline,
    summaryKey,
    pending,
    results,
    duplicate,
    stale,
    done,
    reload,
    submit,
  };
}
