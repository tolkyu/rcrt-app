'use client';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import type { BonusPartFilters } from '@/lib/bonus-part-filters';
import { requestBonusExport } from '@/lib/queries/bonus-export';

export function BonusExportButton({ filters }: { filters: BonusPartFilters }) {
  const t = useTranslations('bonusParts.csv');
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'limit' | 'mfa' | 'error' | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const download = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError(null);
    try {
      const { blob, filename } = await requestBonusExport(
        filters,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof ApiError && cause.code === 'TOO_MANY_ROWS'
            ? 'limit'
            : cause instanceof ApiError && cause.code === 'MFA_REQUIRED'
              ? 'mfa'
              : 'error',
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  };
  return (
    <div className="mb-4">
      <Button
        variant="outline"
        disabled={pending}
        aria-busy={pending}
        onClick={() => void download()}
      >
        {pending ? t('pending') : t('export')}
      </Button>
      {error && (
        <p role="alert" className="text-destructive mt-2 text-sm">
          {t(error)}
        </p>
      )}
    </div>
  );
}
