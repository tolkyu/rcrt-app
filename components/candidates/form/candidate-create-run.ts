import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from 'next/navigation';
import type { useTranslations } from 'next-intl';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CandidateSendModule } from '@/lib/candidate-form-load';
import type { CandidateCreateBody } from '@/lib/candidate-form-parse';
import type { PossibleDuplicate } from '@/lib/schemas/candidate-possible-duplicate';
import { toast } from '@/lib/toast';
import type { CandidateFormHandle } from './use-candidate-form';

export interface CandidateDuplicate {
  readonly candidateId: string | null;
  readonly attempt: number;
}

export interface CreatedCandidate {
  readonly id: string;
  readonly fullName: string;
  readonly verticalId: string;
}

export interface CandidateCreateRun {
  readonly lib: CandidateSendModule;
  readonly actorId: string;
  readonly handle: CandidateFormHandle;
  readonly queryClient: QueryClient;
  readonly router: ReturnType<typeof useRouter>;
  readonly attempts: RefObject<ReturnType<
    CandidateSendModule['createAttemptKeys']
  > | null>;
  readonly t: ReturnType<typeof useTranslations<'candidates'>>;
  readonly unlock: () => void;
  readonly offline: (retry: () => void) => void;
  readonly retry: () => void;
  readonly setPending: (pending: boolean) => void;
  readonly setDuplicate: Dispatch<SetStateAction<CandidateDuplicate | null>>;
  readonly setMatches: (matches: readonly PossibleDuplicate[]) => void;
  readonly setVerticalGone: (gone: boolean) => void;
  readonly setCreated: (created: CreatedCandidate) => void;
}

async function send(
  run: CandidateCreateRun,
  body: CandidateCreateBody,
  retried: boolean,
): Promise<void> {
  const { lib, handle, router, t } = run;
  run.attempts.current ??= lib.createAttemptKeys();
  try {
    const card = await lib.createCandidate(
      run.queryClient,
      body,
      run.attempts.current.keyFor(body),
    );
    if (handle.lock.mountedRef.current) {
      run.setCreated({
        id: card.id,
        fullName: card.fullName,
        verticalId: body.verticalId,
      });
      run.setPending(false);
    } else if (await lib.isSameActor(run.actorId)) {
      toast.success(t('create.created'), { description: card.fullName });
    }
  } catch (error) {
    if (!handle.lock.mountedRef.current) return;
    const failure = lib.classifyCandidateFailure(error);
    if (failure.type === 'keyReused' && !retried) {
      run.attempts.current.reset();
      await send(run, body, true);
      return;
    }
    run.unlock();
    switch (failure.type) {
      case 'fields':
        handle.showErrors(failure.errors);
        break;
      case 'duplicate':
        run.setDuplicate((current) => ({
          candidateId: failure.candidateId,
          attempt: (current?.attempt ?? 0) + 1,
        }));
        break;
      case 'gone':
        run.setVerticalGone(true);
        router.refresh();
        break;
      case 'session':
        router.refresh();
        break;
      case 'forbidden':
        toast.error(t('form.toast.forbidden'));
        router.refresh();
        break;
      case 'rateLimited':
        toast.warning(t('form.toast.rateLimited'));
        break;
      case 'network':
        run.offline(run.retry);
        break;
      default:
        toast.error(t('form.toast.failed'), {
          description: t('form.toast.failedDescription'),
        });
    }
  }
}

export async function submitCandidate(
  run: CandidateCreateRun,
  confirmed: boolean,
) {
  const { lib, handle } = run;
  const parsed = lib.parseCandidateForm(
    handle.form.getValues(),
    handle.summaryRef.current,
    { sourcer: handle.sourcer, now: new Date() },
  );
  if (!parsed.ok) {
    run.unlock();
    handle.showErrors(parsed.errors);
    return;
  }
  handle.clearSummaryList();
  run.setDuplicate(null);
  run.setMatches([]);
  if (!confirmed) {
    const found = await lib
      .lookupPossibleDuplicates(parsed.body)
      .catch(() => null);
    if (!handle.lock.mountedRef.current) return;
    if (found?.exact) {
      run.unlock();
      const { exact } = found;
      run.setDuplicate((current) => ({
        candidateId: exact.match === 'VISIBLE' ? exact.candidateId : null,
        attempt: (current?.attempt ?? 0) + 1,
      }));
      return;
    }
    if (found && found.items.length > 0) {
      run.unlock();
      run.setMatches(found.items);
      return;
    }
  }
  await send(run, parsed.body, false);
}
