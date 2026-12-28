'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { offerErrorKey } from '@/lib/offer-failure';
import { OfferError } from './offer-error';
import type { OfferFileTarget, useOfferFile } from './use-offer-file';

export function OfferFileButton({
  files,
  target,
}: {
  files: ReturnType<typeof useOfferFile>;
  target: OfferFileTarget;
}) {
  const t = useTranslations('applications.offer.actions');
  const downloads = useTranslations('candidates.cv');
  const key = target.kind === 'preview' ? 'preview' : target.id;
  const failed = files.failed?.key === key ? files.failed : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        aria-busy={files.busy === key || undefined}
        aria-disabled={files.busy !== null || undefined}
        onClick={() => files.open(target)}
      >
        {t(target.kind === 'preview' ? 'preview' : 'download')}
      </Button>
      {failed && (
        <p role="alert" className="text-error-text text-sm">
          {target.kind === 'letter' && !offerErrorKey(failed.error) ? (
            downloads('downloadError')
          ) : (
            <OfferError error={failed.error} />
          )}
        </p>
      )}
    </div>
  );
}
