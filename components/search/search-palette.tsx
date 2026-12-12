'use client';

import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useCandidateSearch } from '@/components/candidates/use-candidate-search';
import { useOpenerFocus } from '@/components/ui/use-opener-focus';
import { ApiError } from '@/lib/api-client';
import { globalSearchQuery } from '@/lib/queries/global-search';
import type { Me } from '@/lib/schemas/me';
import { useGlobalSearchAccess } from './use-global-search-access';

interface PaletteItem {
  readonly key: string;
  readonly href: string;
  readonly group: 'candidates' | 'vacancies';
  readonly primary: string;
  readonly secondary: string;
  readonly trailing: string | null;
}

export function SearchPalette({
  onClose,
  grants,
}: {
  onClose: () => void;
  grants: Me['grants'];
}) {
  const t = useTranslations('shell.search');
  const tCommon = useTranslations('common');
  const tVacancy = useTranslations('vacancies');
  const router = useRouter();
  const listId = useId();
  const search = useCandidateSearch();
  const access = useGlobalSearchAccess(grants, onClose, search.lifetime);
  const generation = access.generation;
  const [active, setActive] = useState(0);
  const openerFocus = useOpenerFocus({});
  const q = search.input.kind === 'READY' ? search.input.q : null;
  const ready = q !== null;
  const query = useQuery({
    ...globalSearchQuery(q ?? '', generation, search.lifetime),
    enabled: ready && access.readable,
  });
  const settling = ready && q !== search.text.trim();
  const items = useMemo<readonly PaletteItem[]>(() => {
    if (!query.data || settling || !access.readable) return [];
    return [
      ...query.data.candidates.map((candidate): PaletteItem => ({
        key: `candidate-${candidate.id}`,
        href: `/candidates/${candidate.id}`,
        group: 'candidates',
        primary: candidate.fullName,
        secondary: [candidate.currentTitle, candidate.currentCompany]
          .filter(Boolean)
          .join(' · '),
        trailing: null,
      })),
      ...query.data.vacancies.map((vacancy): PaletteItem => ({
        key: `vacancy-${vacancy.id}`,
        href: `/vacancies/${vacancy.id}`,
        group: 'vacancies',
        primary: vacancy.title,
        secondary: vacancy.number,
        trailing: tVacancy(`status.${vacancy.status}`),
      })),
    ];
  }, [query.data, settling, tVacancy, access.readable]);
  const current = items.length ? Math.min(active, items.length - 1) : -1;
  const optionId = (index: number) => `${listId}-option-${index}`;

  useEffect(() => {
    if (current >= 0)
      document
        .getElementById(`${listId}-option-${current}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [current, listId]);

  const open = (item: PaletteItem) => {
    if (!generation.isCurrent()) return;
    router.push(item.href);
    access.close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + items.length) % items.length);
    } else if (event.key === 'Enter' && current >= 0) {
      event.preventDefault();
      const item = items[current];
      if (item) open(item);
    }
  };

  const error = query.error;
  const errorText =
    error instanceof ApiError && error.status === 429
      ? t('rateLimited')
      : t('error');
  const groups = (['candidates', 'vacancies'] as const).flatMap((group) => {
    const rows = items.filter((item) => item.group === group);
    return rows.length ? [{ group, rows }] : [];
  });
  const loading = ready && (settling || query.isPending) && !query.isError;
  const showEmpty = ready && !settling && query.isSuccess && items.length === 0;
  const hint =
    search.input.kind === 'TOO_LONG' ? t('tooLong') : ready ? null : t('hint');

  if (!access.readable) return null;
  return (
    <DialogPrimitive.Root open onOpenChange={(next) => !next && access.close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="z-dialog fixed inset-0 bg-black/40 dark:bg-black/60" />
        <DialogPrimitive.Content
          data-slot="search-palette"
          className="border-border bg-surface z-dialog fixed inset-x-0 top-0 flex max-h-[85dvh] flex-col overflow-hidden rounded-b-xl border-b pt-[env(safe-area-inset-top)] shadow-lg md:inset-x-auto md:top-[12vh] md:left-1/2 md:max-h-[min(36rem,76dvh)] md:w-[min(40rem,calc(100vw-2rem))] md:-translate-x-1/2 md:rounded-xl md:border"
          aria-describedby={undefined}
          {...openerFocus}
        >
          <DialogPrimitive.Title className="sr-only">
            {t('title')}
          </DialogPrimitive.Title>
          <div className="border-border flex items-center gap-1 border-b px-3">
            <Search
              className="text-muted-foreground size-5 shrink-0"
              aria-hidden="true"
            />
            <input
              type="text"
              role="combobox"
              aria-label={t('inputLabel')}
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-activedescendant={
                current >= 0 ? optionId(current) : undefined
              }
              aria-autocomplete="list"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder={t('placeholder')}
              value={search.text}
              onChange={(event) => {
                setActive(0);
                search.setText(event.target.value);
              }}
              onKeyDown={onKeyDown}
              className="text-foreground placeholder:text-muted-foreground h-14 min-w-0 flex-1 bg-transparent px-2 text-base outline-none"
            />
            {search.text && (
              <button
                type="button"
                aria-label={t('clear')}
                onClick={() => {
                  setActive(0);
                  search.clear();
                  document
                    .querySelector<HTMLInputElement>(
                      '[data-slot="search-palette"] input',
                    )
                    ?.focus();
                }}
                className="text-muted-foreground hover:bg-surface-muted inline-flex size-11 shrink-0 items-center justify-center rounded-md"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            )}
            <DialogPrimitive.Close
              aria-label={t('close')}
              className="text-muted-foreground hover:bg-surface-muted inline-flex h-11 shrink-0 items-center justify-center rounded-md px-3 md:hidden"
            >
              <span className="text-sm font-medium">{tCommon('close')}</span>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div role="status" aria-live="polite">
              {items.length > 0 && (
                <span className="sr-only">
                  {t('found', { count: items.length })}
                </span>
              )}
              {hint && (
                <p className="text-muted-foreground px-4 py-6 text-sm">
                  {hint}
                </p>
              )}
              {loading && (
                <p className="text-muted-foreground flex items-center gap-2 px-4 py-6 text-sm">
                  <Loader2
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  {t('loading')}
                </p>
              )}
              {showEmpty && (
                <p className="text-muted-foreground px-4 py-6 text-sm">
                  {t('empty')}
                </p>
              )}
            </div>
            {query.isError && ready && !settling && (
              <div className="flex flex-col items-start gap-3 px-4 py-6 text-sm">
                <p role="alert" className="text-foreground">
                  {errorText}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (generation.isCurrent()) void query.refetch();
                  }}
                  className="border-border hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 font-medium"
                >
                  {t('retry')}
                </button>
              </div>
            )}
            <div
              id={listId}
              role="listbox"
              aria-label={t('inputLabel')}
              hidden={items.length === 0}
              className="pb-2"
            >
              {groups.map(({ group, rows }) => (
                <div
                  key={group}
                  role="group"
                  aria-labelledby={`${listId}-${group}`}
                >
                  <div
                    id={`${listId}-${group}`}
                    className="text-muted-foreground px-4 pt-3 pb-1 text-xs font-semibold tracking-wide uppercase"
                  >
                    {t(group)}
                  </div>
                  {rows.map((item) => {
                    const index = items.indexOf(item);
                    return (
                      <div
                        key={item.key}
                        id={optionId(index)}
                        role="option"
                        aria-selected={index === current}
                        onMouseDown={(event) => event.preventDefault()}
                        onPointerMove={() => setActive(index)}
                        tabIndex={-1}
                        onClick={() => open(item)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') open(item);
                        }}
                        className="aria-selected:bg-surface-muted mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5"
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-foreground truncate text-sm font-medium">
                            {item.primary}
                          </span>
                          {item.secondary && (
                            <span className="text-muted-foreground truncate text-xs">
                              {item.secondary}
                            </span>
                          )}
                        </span>
                        {item.trailing && (
                          <span className="text-muted-foreground shrink-0 text-xs">
                            {item.trailing}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <p className="border-border text-muted-foreground hidden border-t px-4 py-2 text-xs md:block">
            {t('navigationHint')}
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
