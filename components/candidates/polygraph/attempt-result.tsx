'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DATE_TIME } from '@/lib/format';
import type { PolygraphRead } from '@/lib/schemas/polygraph-read';
import { OUTCOME_DECISION } from './outcome-decision';
import type { useOpenPolygraphFile } from './use-open-polygraph-file';

export type AttemptRead = NonNullable<PolygraphRead['latest']>;
export type Revision = NonNullable<AttemptRead['revisions']>[number];

export function useAttemptStatus() {
  const t = useTranslations('applications.polygraph');
  const format = useFormatter();
  return (attempt: AttemptRead) =>
    attempt.state === 'SCHEDULED' && attempt.scheduledAt
      ? t('scheduled', {
          at: format.dateTime(new Date(attempt.scheduledAt), DATE_TIME),
        })
      : attempt.state === 'DECIDED' && attempt.result
        ? t(`decisions.${attempt.result}`)
        : t(`states.${attempt.state}`);
}

function AttemptResult({
  revision,
  files,
}: {
  revision: Revision;
  files: ReturnType<typeof useOpenPolygraphFile>;
}) {
  const t = useTranslations('applications.polygraph');
  const downloads = useTranslations('candidates.cv');
  const common = useTranslations('common');
  const format = useFormatter();
  const at = (value: string) => format.dateTime(new Date(value), DATE_TIME);
  const recorded = at(revision.recordedAt);
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      {revision.returnedAt && (
        <>
          <p>{[t('states.RETURNED'), at(revision.returnedAt)].join(' · ')}</p>
          {revision.returnComment && (
            <p className="whitespace-pre-line">
              {t('headHrCommentLine', { comment: revision.returnComment })}
            </p>
          )}
        </>
      )}
      <p>
        {t('resultLine', {
          result: t(`decisions.${OUTCOME_DECISION[revision.outcome]}`),
        })}
      </p>
      {revision.comment && (
        <p className="whitespace-pre-line">
          {t('hrCommentLine', { comment: revision.comment })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          aria-label={`${t('openResult')} · ${recorded}`}
          aria-busy={files.busy === revision.id || undefined}
          disabled={files.busy !== null}
          onClick={() => files.open(revision.id)}
        >
          {t('openResult')}
        </Button>
        <span className="text-muted-foreground">
          {[
            recorded,
            revision.recordedByName,
            ...(revision.recordedByActive ? [] : [common('inactive')]),
          ].join(' · ')}
        </span>
      </div>
      {files.failed === revision.id && (
        <p role="alert" className="text-error-text">
          {downloads('downloadError')}
        </p>
      )}
    </div>
  );
}

export function AttemptResults({
  attempt,
  files,
}: {
  attempt: AttemptRead;
  files: ReturnType<typeof useOpenPolygraphFile>;
}) {
  const t = useTranslations('applications.polygraph');
  return (
    <>
      {attempt.state === 'DECIDED' &&
        attempt.revisions &&
        attempt.reviewComment && (
          <p className="whitespace-pre-line">
            {t('headHrCommentLine', { comment: attempt.reviewComment })}
          </p>
        )}
      {attempt.revisions?.toReversed().map((revision) => (
        <AttemptResult key={revision.id} revision={revision} files={files} />
      ))}
    </>
  );
}
