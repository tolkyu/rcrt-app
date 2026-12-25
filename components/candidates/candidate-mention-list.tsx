'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { MENTION_QUERY_MAX } from '@/lib/comment-options';
import { mentionableQuery } from '@/lib/queries/candidate-comments';
import type { Mentionable } from '@/lib/schemas/comment';
import { cn } from '@/lib/utils';
import { MentionRowsSkeleton } from './mention-rows-skeleton';

export type MentionPerson = Mentionable['items'][number];
export type MentionKeys = (key: string) => boolean;

const DEBOUNCE_MS = 200;

const foldName = (name: string) =>
  name.normalize('NFC').toLocaleLowerCase('uk');

export default function CandidateMentionList({
  applicationId,
  term,
  listId,
  keysRef,
  onChoose,
  onActive,
  onLost,
  onRetry,
}: {
  applicationId: string;
  term: string;
  listId: string;
  keysRef: RefObject<MentionKeys | null>;
  onChoose: (person: MentionPerson) => void;
  onActive: (optionId: string | null, announcement: string) => void;
  onLost: () => void;
  onRetry: () => void;
}) {
  const retryButton = useRef<HTMLButtonElement>(null);
  const t = useTranslations('candidates.comments');
  const common = useTranslations('common');
  const wanted = term.slice(0, MENTION_QUERY_MAX);
  const [query, setQuery] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(wanted), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [wanted]);
  const found = useQuery(mentionableQuery(applicationId, query));
  const denied =
    found.error instanceof ApiError &&
    (found.error.status === 403 || found.error.status === 404);
  const items = denied ? [] : (found.data?.items ?? []);
  const [cursor, setCursor] = useState({ query, index: 0 });
  const index =
    cursor.query === query
      ? Math.min(cursor.index, Math.max(items.length - 1, 0))
      : 0;
  const active = items[index];
  const optionId = active ? `${listId}-${active.userId}` : null;
  const empty = !found.isError && found.data !== undefined && !items.length;
  const announcement = active
    ? `${active.fullName}, ${common(`roles.${active.role}`)}`
    : empty
      ? t('mentionNoMatch')
      : '';

  useLayoutEffect(() => {
    onActive(optionId, announcement);
    if (optionId)
      document.getElementById(optionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [optionId, announcement, onActive]);
  useLayoutEffect(() => {
    keysRef.current = (key) => {
      if (found.isError && key === 'Tab') {
        retryButton.current?.focus();
        return true;
      }
      if (!active) return false;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        const step = key === 'ArrowDown' ? 1 : items.length - 1;
        setCursor({ query, index: (index + step) % items.length });
      } else if (
        (key === 'Enter' || key === 'Tab') &&
        foldName(active.fullName).includes(foldName(wanted))
      )
        onChoose(active);
      else return false;
      return true;
    };
    return () => {
      keysRef.current = null;
    };
  });
  useEffect(() => {
    if (denied) onLost();
  }, [denied, onLost]);

  if (denied) return null;
  if (found.isError)
    return (
      <div className="flex flex-col items-start gap-2 p-3">
        <p role="alert" className="text-error-text text-sm">
          {t('mentionLoadError')}
        </p>
        <Button
          ref={retryButton}
          type="button"
          variant="outline"
          className="min-h-11"
          aria-disabled={found.isFetching || undefined}
          onClick={() => {
            onRetry();
            void found.refetch();
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  if (!found.data) return <MentionRowsSkeleton />;
  if (!items.length)
    return (
      <p className="text-muted-foreground flex min-h-11 items-center px-3 text-sm">
        {t('mentionNoMatch')}
      </p>
    );
  return (
    <ul
      id={listId}
      role="listbox"
      aria-label={t('mentionList')}
      className="max-h-49.5 overflow-y-auto"
    >
      {items.map((person, position) => (
        <li
          key={person.userId}
          id={`${listId}-${person.userId}`}
          role="option"
          aria-selected={position === index}
          className={cn(
            'flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1',
            position === index && 'bg-primary-subtle',
          )}
          tabIndex={-1}
          onClick={() => onChoose(person)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onChoose(person);
          }}
        >
          <Avatar name={person.fullName} />
          <span className="min-w-0">
            <span className="text-foreground block truncate text-sm font-medium">
              {person.fullName}
            </span>
            <span className="text-muted-foreground-strong block truncate text-xs">
              {common(`roles.${person.role}`)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
