import type { QueryClient } from '@tanstack/react-query';
import type { useTranslations } from 'next-intl';
import type { CandidateSendModule } from '@/lib/candidate-form-load';
import type {
  CandidateBaseline,
  CandidatePatch,
} from '@/lib/candidate-form-parse';
import { toast } from '@/lib/toast';
import type { CandidateDuplicate } from './candidate-create-run';
import type { CandidateFormHandle } from './use-candidate-form';

export interface CandidateEditRun {
  readonly id: string;
  readonly lib: CandidateSendModule;
  readonly actorId: string;
  readonly handle: CandidateFormHandle;
  readonly baseline: CandidateBaseline;
  readonly unsure: boolean;
  readonly queryClient: QueryClient;
  readonly t: ReturnType<typeof useTranslations<'candidates'>>;
  readonly unlock: () => void;
  readonly offline: () => void;
  readonly refresh: () => void;
  readonly leave: () => void;
  readonly saved: () => void;
  readonly markUnsure: () => void;
  readonly verify: (body: CandidatePatch) => void;
  readonly showStale: () => void;
  readonly showDuplicate: (
    next: (current: CandidateDuplicate | null) => CandidateDuplicate,
  ) => void;
}

export async function submitCandidateEdit(run: CandidateEditRun) {
  const { lib, handle, t } = run;
  const parsed = lib.parseCandidateEdit(
    handle.form.getValues(),
    handle.summaryRef.current,
    run.baseline,
    new Date(),
  );
  if (!parsed.ok) {
    run.unlock();
    handle.showErrors(parsed.errors);
    return;
  }
  handle.clearSummaryList();
  const { body } = parsed;
  if (!body) {
    run.leave();
    return;
  }
  try {
    await lib.updateCandidate(run.queryClient, run.id, body);
    if (handle.lock.mountedRef.current) run.saved();
    else if (await lib.isSameActor(run.actorId)) toast.success(t('edit.saved'));
  } catch (error) {
    if (!handle.lock.mountedRef.current) return;
    const failure = lib.classifyCandidateFailure(error);
    if (failure.type === 'stale' && run.unsure) {
      run.verify(body);
      return;
    }
    run.unlock();
    switch (failure.type) {
      case 'stale':
        run.showStale();
        break;
      case 'fields':
        handle.showErrors(failure.errors);
        break;
      case 'duplicate':
        run.showDuplicate((current) => ({
          candidateId: failure.candidateId,
          attempt: (current?.attempt ?? 0) + 1,
        }));
        break;
      case 'gone':
      case 'session':
        run.refresh();
        break;
      case 'forbidden':
        toast.error(t('form.toast.forbidden'));
        run.refresh();
        break;
      case 'rateLimited':
        toast.warning(t('form.toast.rateLimited'));
        break;
      case 'network':
        run.markUnsure();
        run.offline();
        break;
      default:
        run.markUnsure();
        toast.error(t('form.toast.failed'), {
          description: t('form.toast.failedDescription'),
        });
    }
  }
}
