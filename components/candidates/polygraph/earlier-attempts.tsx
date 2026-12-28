'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { DATE_TIME } from '@/lib/format';
import {
  AttemptResults,
  useAttemptStatus,
  type AttemptRead,
} from './attempt-result';
import type { useOpenPolygraphFile } from './use-open-polygraph-file';

export function EarlierAttempts({
  attempts,
  files,
}: {
  attempts: readonly AttemptRead[];
  files: ReturnType<typeof useOpenPolygraphFile>;
}) {
  const t = useTranslations('applications.polygraph');
  const format = useFormatter();
  const statusOf = useAttemptStatus();
  return attempts.map((attempt) => (
    <details key={attempt.id} className="group border-border border-t">
      <DisclosureSummary>
        <span className="font-medium">
          {[
            t('attempt', { number: attempt.attemptNo ?? 1 }),
            statusOf(attempt),
          ].join(' · ')}
        </span>
      </DisclosureSummary>
      <div className="flex min-w-0 flex-col gap-3 pb-2">
        {attempt.scheduledAt && (
          <p>{format.dateTime(new Date(attempt.scheduledAt), DATE_TIME)}</p>
        )}
        {attempt.city && attempt.address && (
          <p>{t('place', { city: attempt.city, address: attempt.address })}</p>
        )}
        {attempt.hrName && <p>{t('hr', { name: attempt.hrName })}</p>}
        {attempt.noShowComment && (
          <p className="whitespace-pre-line">
            {t('commentLine', { comment: attempt.noShowComment })}
          </p>
        )}
        <AttemptResults attempt={attempt} files={files} />
      </div>
    </details>
  ));
}
