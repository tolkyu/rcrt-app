'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Button } from '@/components/ui/button';

export function CandidateFormFooter({
  leaveHref,
  submitLabel,
  pending,
  disabledReason,
  onSubmit,
}: {
  leaveHref: string;
  submitLabel: string;
  pending: boolean;
  disabledReason?: string | undefined;
  onSubmit: () => void;
}) {
  const t = useTranslations('candidates.form');
  const reasonId = useId();
  return (
    <>
      {disabledReason && (
        <p
          id={reasonId}
          className="text-muted-foreground basis-full! text-xs md:mr-auto md:basis-auto! md:self-center"
        >
          {disabledReason}
        </p>
      )}
      <Button asChild variant="outline" className="h-11 md:h-10">
        <Link href={leaveHref}>{t('leave')}</Link>
      </Button>
      <Button
        className="relative h-11 max-md:basis-full! md:h-10"
        aria-busy={pending || undefined}
        aria-disabled={pending || disabledReason ? true : undefined}
        aria-describedby={disabledReason ? reasonId : undefined}
        onClick={onSubmit}
      >
        {pending && (
          <span
            aria-hidden="true"
            className="skeleton-delayed absolute inset-y-0 left-2 flex items-center"
          >
            <LoaderCircle className="size-3.5 animate-[spin_600ms_linear_infinite]" />
          </span>
        )}
        {submitLabel}
      </Button>
    </>
  );
}
