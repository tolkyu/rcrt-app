'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { cancellationTextQuery } from '@/lib/queries/cancellation-text';

export default function CandidateCancellationNotice({
  candidateId,
  applicationId,
}: {
  candidateId: string;
  applicationId: string;
}) {
  const t = useTranslations('applications.pipeline.cancellation');
  const tStates = useTranslations('states');
  const tCommon = useTranslations('common');
  const titleId = useId();
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null);
  const query = useQuery(cancellationTextQuery(candidateId, applicationId));
  const refused =
    query.error instanceof ApiError &&
    (query.error.status === 403 || query.error.status === 404);
  if (query.isError && !query.data && !refused)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        {tStates('errorTitle')}
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {tCommon('retry')}
        </Button>
      </div>
    );
  const text = refused ? null : query.data?.text;
  if (!text) return null;
  const copy = () =>
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => setResult('copied'),
        () => setResult('copyFailed'),
      );
  return (
    <section
      aria-labelledby={titleId}
      className="bg-info-subtle text-info-text flex flex-col items-start gap-2 rounded-xl p-4"
    >
      <h2 id={titleId} className="text-sm font-semibold">
        {t('title')}
      </h2>
      <p className="text-foreground text-sm [overflow-wrap:anywhere] select-text">
        {text}
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => void copy()}
      >
        {t('copy')}
      </Button>
      <p role="status" className="text-sm empty:hidden">
        {result && t(result)}
      </p>
    </section>
  );
}
