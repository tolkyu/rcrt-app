'use client';

import { useTranslations } from 'next-intl';
import { PipelineError } from '@/components/applications/pipeline-error';
import { ApiError } from '@/lib/api-client';
import { classifyPipelineFailure } from '@/lib/application-pipeline';
import {
  ROUTING_CONFLICT_TEXT,
  type RoutingConflictCode,
} from '@/lib/routing-errors';

const isRoutingCode = (code: string): code is RoutingConflictCode =>
  code in ROUTING_CONFLICT_TEXT;

export function isTerminalRoutingOptionsError(
  error: unknown,
): error is ApiError {
  return (
    error instanceof ApiError && [401, 403, 404, 409].includes(error.status)
  );
}

export function RouteNextError({ error }: { error: unknown }) {
  const t = useTranslations('applications');
  if (error instanceof ApiError) {
    if (isRoutingCode(error.code) && error.code !== 'TL_REJECTED_RECENTLY')
      return t(`routing.${ROUTING_CONFLICT_TEXT[error.code]}`);
    if (error.code === 'ACTIVE_APPLICATION_IN_GROUP')
      return t('routing.offerUnavailable');
  }
  return <PipelineError failure={classifyPipelineFailure(error)} />;
}
