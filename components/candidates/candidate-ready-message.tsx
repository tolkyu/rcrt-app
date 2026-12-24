'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { telegramHref } from '@/lib/candidate-card-view';

export default function CandidateReadyMessage({
  title,
  text,
  telegram,
  hideTitle,
}: {
  title: string;
  text: string;
  telegram?: string | null;
  hideTitle?: boolean;
}) {
  const t = useTranslations('applications.pipeline.message');
  const titleId = useId();
  const [result, setResult] = useState<{
    text: string;
    state: 'copied' | 'copyFailed';
  } | null>(null);
  const href = telegram ? telegramHref(telegram) : null;
  const copy = () =>
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => setResult({ text, state: 'copied' }),
        () => setResult({ text, state: 'copyFailed' }),
      );
  return (
    <section
      aria-labelledby={titleId}
      className="bg-info-subtle text-info-text flex flex-col items-start gap-2 rounded-xl p-4"
    >
      <h2
        id={titleId}
        className={hideTitle ? 'sr-only' : 'text-sm font-semibold'}
      >
        {title}
      </h2>
      <p className="text-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line select-text">
        {text}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => void copy()}
        >
          {t('copy')}
        </Button>
        {href && (
          <Button asChild variant="outline" className="h-11">
            <a href={href} target="_blank" rel="noopener noreferrer">
              {t('openTelegram')}
            </a>
          </Button>
        )}
      </div>
      <p role="status" className="text-sm empty:hidden">
        {result?.text === text && t(result.state)}
      </p>
    </section>
  );
}
