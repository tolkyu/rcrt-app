'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { cancellationTextQuery } from '@/lib/queries/cancellation-text';
import CandidateReadyMessage from './candidate-ready-message';

export default function CandidateCancellationNotice({
  applicationId,
  telegram,
}: {
  applicationId: string;
  telegram?: string | null | undefined;
}) {
  const t = useTranslations('applications.pipeline.cancellation');
  const tStates = useTranslations('states');
  const tCommon = useTranslations('common');
  const query = useQuery(cancellationTextQuery(applicationId));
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
  return (
    <CandidateReadyMessage
      title={t('title')}
      text={text}
      telegram={telegram ?? null}
    />
  );
}
