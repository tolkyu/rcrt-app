'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { FormAlert } from '@/components/vacancies/form-alert';
import type { PossibleDuplicate } from '@/lib/schemas/candidate-possible-duplicate';

const linkClass = 'inline-flex min-h-11 items-center underline md:min-h-8';

function useRevealed() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

export function VerticalGoneAlert() {
  const t = useTranslations('candidates.form');
  return <FormAlert>{t('verticalUnavailable')}</FormAlert>;
}

export function ExactDuplicateAlert({
  candidateId,
}: {
  candidateId: string | null;
}) {
  const t = useTranslations('candidates.dedupe');
  const ref = useRevealed();
  return (
    <div ref={ref} tabIndex={-1} className="scroll-mt-20 outline-none">
      <FormAlert
        action={
          candidateId && (
            <Link
              href={`/candidates/${candidateId}`}
              target="_blank"
              rel="noopener"
              className={linkClass}
            >
              {t('open')}
            </Link>
          )
        }
      >
        {candidateId ? t('visible') : t('hidden')}
      </FormAlert>
    </div>
  );
}

export function PossibleDuplicatesPanel({
  items,
  confirmLabel,
  pending,
  onConfirm,
}: {
  items: readonly PossibleDuplicate[];
  confirmLabel: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('candidates');
  const ref = useRevealed();
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby="candidate-possible-duplicates"
      className="border-border bg-warning-subtle flex scroll-mt-20 flex-col gap-3 rounded-lg border p-4"
    >
      <h2
        id="candidate-possible-duplicates"
        className="text-warning-text text-sm font-semibold"
      >
        {t('dedupe.possible')}
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="bg-surface flex flex-wrap items-center justify-between gap-x-4 rounded-md px-3 py-2"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="text-foreground block text-sm font-medium">
                {item.fullName}
              </span>
              <span className="text-muted-foreground block text-xs">
                {item.currentTitle && item.currentCompany
                  ? t('list.roleAtCompany', {
                      title: item.currentTitle,
                      company: item.currentCompany,
                    })
                  : (item.currentTitle ?? item.currentCompany)}
              </span>
            </span>
            <Link
              href={`/candidates/${item.id}`}
              target="_blank"
              rel="noopener"
              aria-label={t('dedupe.openNamed', { name: item.fullName })}
              className={`text-link text-sm ${linkClass}`}
            >
              {t('dedupe.open')}
            </Link>
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        className="h-11 self-start max-sm:self-stretch md:h-10"
        aria-disabled={pending || undefined}
        onClick={onConfirm}
      >
        {confirmLabel}
      </Button>
    </section>
  );
}
