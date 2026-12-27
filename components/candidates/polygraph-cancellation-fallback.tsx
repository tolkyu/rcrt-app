'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function PolygraphCancellationFallback({
  scheduledAt,
  onClose,
}: {
  scheduledAt: string;
  onClose: () => void;
}) {
  const t = useTranslations('applications.pipeline');
  const common = useTranslations('common');
  const router = useRouter();
  return (
    <div
      role="alert"
      className="bg-info-subtle text-info-text flex flex-col items-start gap-2 rounded-xl p-4 text-sm"
    >
      <h2 className="font-semibold">{t('cancellation.title')}</h2>
      <p className="text-foreground select-text">
        {t('message.text.polygraphCancelled', { at: new Date(scheduledAt) })}
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => {
          onClose();
          router.push('/candidates');
        }}
      >
        {common('close')}
      </Button>
    </div>
  );
}
