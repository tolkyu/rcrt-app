'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { SectionError } from '@/components/states/section-error';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { candidatesQuery } from '@/lib/queries/candidates';
import { cn } from '@/lib/utils';
import { useCandidateSearch } from './use-candidate-search';

export function MergeCandidateSearch({
  candidateId,
  verticalId,
  selectedId,
  disabled,
  onSelect,
}: {
  candidateId: string;
  verticalId: string;
  selectedId: string | null;
  disabled: boolean;
  onSelect: (id: string | null) => void;
}) {
  const t = useTranslations('candidates.merge');
  const { text, input, setText } = useCandidateSearch();
  const q = input.kind === 'READY' ? input.q : undefined;
  const found = useInfiniteQuery({
    ...candidatesQuery({ verticalId }, q),
    enabled: q !== undefined,
    gcTime: 0,
  });
  const items = q
    ? (found.data?.pages[0]?.items ?? []).filter(
        (item) => item.id !== candidateId,
      )
    : [];

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <FormField
        id={`merge-search-${candidateId}`}
        label={t('search')}
        hint={t('searchHint')}
      >
        {(control) => (
          <Input
            {...control}
            type="search"
            autoComplete="off"
            value={text}
            readOnly={disabled}
            onChange={(event) => {
              setText(event.target.value);
              onSelect(null);
            }}
          />
        )}
      </FormField>
      <span role="status" className="sr-only">
        {q && found.data ? t('found', { count: items.length }) : ''}
      </span>
      {q && found.isError ? (
        <SectionError
          onRetry={() => void found.refetch()}
          retrying={found.isFetching}
        />
      ) : q && found.isPending ? (
        <p className="text-muted-foreground text-sm">{t('searching')}</p>
      ) : q && items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('nothing')}</p>
      ) : items.length > 0 ? (
        <ul
          aria-label={t('results')}
          className="border-border flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border p-1"
        >
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selectedId}
                disabled={disabled}
                onClick={() => onSelect(item.id)}
                className={cn(
                  'hover:bg-accent focus-visible:ring-ring min-h-11 w-full touch-manipulation rounded-md px-3 py-2 text-left text-sm [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:outline-none',
                  item.id === selectedId && 'bg-accent font-medium',
                )}
              >
                {t('result', { name: item.fullName, number: item.publicNo })}
                {item.currentTitle && (
                  <span className="text-muted-foreground block text-xs">
                    {item.currentTitle}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
