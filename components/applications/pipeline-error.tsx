'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  pipelineFailureKey,
  type PipelineFailure,
} from '@/lib/application-pipeline';

/** Every failure with its Ukrainian text; an Admin session below aal2 also gets the way to verify instead of a dead end. */
export function PipelineError({
  failure,
  undo = false,
}: {
  failure: PipelineFailure;
  undo?: boolean;
}) {
  const t = useTranslations('applications.pipeline');
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const next = search ? `${pathname}?${search}` : pathname;
  return (
    <span className="flex flex-col items-start gap-1">
      <span>{t(pipelineFailureKey(failure, undo))}</span>
      {failure === 'mfaRequired' && (
        <Link
          href={`/mfa/verify?next=${encodeURIComponent(next)}`}
          className="text-primary inline-flex min-h-11 items-center underline underline-offset-4"
        >
          {t('error.mfaVerify')}
        </Link>
      )}
    </span>
  );
}
