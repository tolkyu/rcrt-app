'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function ChunkFailed({ message }: { message: string }) {
  const t = useTranslations('candidates.cv');
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-error-text text-sm">{message}</p>
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        onClick={() => window.location.reload()}
      >
        {t('retry')}
      </Button>
    </div>
  );
}
