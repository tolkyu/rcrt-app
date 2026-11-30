import { useTranslations } from 'next-intl';
import type { RichTextAvailability } from '@/components/rich-text/rich-text-editor';
import type { ConditionsStatus } from './use-conditions-readiness';

export const SUBMIT_STATUS_ID = 'vacancy-conditions-status';

/** Why the save buttons are off: the conditions block or an editor is still loading or failed; `undefined` when a press may go through. */
export function useSubmitUnavailableReason(
  conditions: ConditionsStatus,
  content: RichTextAvailability,
): string | undefined {
  const t = useTranslations('vacancyForm');
  const tStates = useTranslations('states');
  if (conditions !== 'ready')
    return tStates(conditions === 'failed' ? 'errorTitle' : 'loading');
  return content === 'available'
    ? undefined
    : t(`contentAvailability.${content}`);
}

/** Ctrl/Cmd+Enter has no disabled button to explain the refusal, so focus moves to the same status text the buttons point at. */
export const focusSubmitStatus = () =>
  document.getElementById(SUBMIT_STATUS_ID)?.focus();
