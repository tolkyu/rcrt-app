'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { SUBMIT_STATUS_ID } from '@/components/vacancies/use-submit-unavailable-reason';
import type { VacancyFormMode } from '@/lib/vacancy-form';
import type { FeedbackModule } from '@/lib/vacancy-form-load';

/**
 * Footer of both vacancy forms: leave, a secondary save and the primary action. A second press while one is pending is ignored
 * (`aria-disabled`, not `disabled`, so focus stays); `locked` does the same for work that is not a press (a reload).
 */
export function SubmitButtons({
  listHref,
  unavailableReason,
  secondaryLabel,
  primaryLabel,
  pendingMode,
  locked = false,
  feedback,
  onSubmit,
  wrapSecondary = (button) => button,
}: {
  listHref: string;
  unavailableReason?: string;
  secondaryLabel: string;
  primaryLabel: string;
  pendingMode: VacancyFormMode | null;
  locked?: boolean;
  feedback: FeedbackModule | null;
  onSubmit: (mode: VacancyFormMode) => void;
  /** The create form explains a disabled save here. */
  wrapSecondary?: (button: ReactElement<ButtonProps>) => ReactElement;
}) {
  const t = useTranslations('vacancyForm.actions');
  const blocked = (mode: VacancyFormMode) =>
    (pendingMode !== null && pendingMode !== mode) || locked || undefined;
  return (
    <>
      <Button asChild variant="outline" className="h-11 md:h-10">
        <Link href={listHref}>{t('leave')}</Link>
      </Button>
      {unavailableReason && (
        <p
          className="text-muted-foreground text-xs"
          id={SUBMIT_STATUS_ID}
          tabIndex={-1}
          role="status"
        >
          {unavailableReason}
        </p>
      )}
      {wrapSecondary(
        <Button
          variant="outline"
          disabled={Boolean(unavailableReason)}
          aria-describedby={unavailableReason ? SUBMIT_STATUS_ID : undefined}
          aria-busy={pendingMode === 'DRAFT' || undefined}
          aria-disabled={blocked('DRAFT')}
          className="relative h-11 w-full md:h-10 md:w-auto"
          onClick={() => onSubmit('DRAFT')}
        >
          {feedback && pendingMode === 'DRAFT' && <feedback.Busy />}
          {secondaryLabel}
        </Button>,
      )}
      <Button
        disabled={Boolean(unavailableReason)}
        aria-describedby={unavailableReason ? SUBMIT_STATUS_ID : undefined}
        aria-busy={pendingMode === 'PUBLISH' || undefined}
        aria-disabled={blocked('PUBLISH')}
        className="relative h-11 max-md:basis-full! md:h-10"
        onClick={() => onSubmit('PUBLISH')}
      >
        {feedback && pendingMode === 'PUBLISH' && <feedback.Busy />}
        {primaryLabel}
      </Button>
    </>
  );
}
