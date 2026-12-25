'use client';

import { useTranslations } from 'next-intl';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { COMMENT_MENTION_MAX } from '@/lib/comment-options';
import {
  findTerm,
  insertMention,
  mentionIdsOf,
  presentMentions,
  shiftPicks,
  uniqueMentions,
  type MentionPick,
} from '@/lib/mention-text';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import { MentionRowsSkeleton } from './mention-rows-skeleton';
import type { MentionKeys, MentionPerson } from './candidate-mention-list';

const loadMentionList = () =>
  import('./candidate-mention-list').then((module) => module.default);

export interface MentionSource {
  readonly applicationId: string;
  readonly onLost: () => void;
}

type FieldProps = Omit<
  ComponentProps<typeof Textarea>,
  'value' | 'onChange' | 'ref'
>;

function MentionPopup({
  failed,
  ...props
}: {
  applicationId: string;
  term: string;
  listId: string;
  keysRef: RefObject<MentionKeys | null>;
  onChoose: (person: MentionPerson) => void;
  onActive: (optionId: string | null, announcement: string) => void;
  onLost: () => void;
  onRetry: () => void;
  failed: { message: string; retry: string };
}) {
  const list = useLoadedComponent(loadMentionList);
  const retryButton = useRef<HTMLButtonElement>(null);
  const { keysRef } = props;
  useLayoutEffect(() => {
    if (!list.failed) return;
    keysRef.current = (key) => {
      if (key !== 'Tab') return false;
      retryButton.current?.focus();
      return true;
    };
    return () => {
      keysRef.current = null;
    };
  }, [list.failed, keysRef]);
  if (list.Component) return <list.Component {...props} />;
  if (!list.failed) return <MentionRowsSkeleton />;
  return (
    <div className="flex flex-col items-start gap-2 p-3">
      <p role="alert" className="text-error-text text-sm">
        {failed.message}
      </p>
      <Button
        ref={retryButton}
        type="button"
        variant="outline"
        className="min-h-11"
        onClick={() => {
          props.onRetry();
          list.retry();
        }}
      >
        {failed.retry}
      </Button>
    </div>
  );
}

export function CommentField({
  source,
  value,
  picks,
  onChange,
  onKeyDown,
  fieldRef,
  readOnly,
  ...props
}: FieldProps & {
  source: MentionSource;
  value: string;
  picks: readonly MentionPick[];
  onChange: (value: string, picks: readonly MentionPick[]) => void;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useTranslations('candidates.comments');
  const listId = useId();
  const own = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? own;
  const keysRef = useRef<MentionKeys | null>(null);
  const moveCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [overLimit, setOverLimit] = useState(false);
  const [known, setKnown] = useState(value);
  const [active, setActive] = useState({ id: null as string | null, text: '' });

  if (known !== value) {
    setKnown(value);
    setDismissed(null);
    setOverLimit(false);
  }

  const present = presentMentions(value, picks);
  const chips = uniqueMentions(present);
  const found = findTerm(value, caret);
  const completed =
    found !== null &&
    present.some(
      (pick) =>
        pick.start === found.anchor &&
        caret > found.anchor + pick.fullName.length,
    );
  const term =
    focused && !readOnly && found && !completed && found.anchor !== dismissed
      ? found
      : null;

  useLayoutEffect(() => {
    const position = moveCaret.current;
    if (position === null) return;
    moveCaret.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(position, position);
  });

  const onActive = useCallback(
    (id: string | null, text: string) => setActive({ id, text }),
    [],
  );

  const choose = (person: MentionPerson) => {
    if (!term) return;
    const next = insertMention(value, caret, term.anchor, person, picks);
    if (mentionIdsOf(next.text, next.picks).length > COMMENT_MENTION_MAX) {
      setDismissed(term.anchor);
      setOverLimit(true);
      return;
    }
    moveCaret.current = next.caret;
    setCaret(next.caret);
    setKnown(next.text);
    onChange(next.text, next.picks);
  };

  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (term && !event.nativeEvent.isComposing) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(term.anchor);
        return;
      }
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        keysRef.current?.(event.key)
      ) {
        event.preventDefault();
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <div className="space-y-2">
      <div
        role="presentation"
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setFocused(false);
        }}
        onFocus={() => setFocused(true)}
      >
        {term && (
          <div
            role="presentation"
            data-testid="mention-popup"
            className="border-input bg-popover absolute bottom-full left-0 z-20 mb-1 w-full max-w-sm overflow-hidden rounded-lg border shadow-md"
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              const leaving = event.key === 'Tab' && !event.shiftKey;
              if (!leaving && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              setDismissed(term.anchor);
              field.current?.focus();
            }}
          >
            <MentionPopup
              applicationId={source.applicationId}
              term={term.query}
              listId={listId}
              keysRef={keysRef}
              onChoose={choose}
              onActive={onActive}
              onLost={source.onLost}
              onRetry={() => field.current?.focus()}
              failed={{
                message: t('mentionLoadError'),
                retry: t('retry'),
              }}
            />
          </div>
        )}
        <Textarea
          {...props}
          ref={field}
          value={value}
          readOnly={readOnly}
          aria-autocomplete="list"
          aria-controls={term && active.id ? listId : undefined}
          aria-activedescendant={term ? (active.id ?? undefined) : undefined}
          onChange={(event) => {
            const next = event.target.value;
            const position = event.target.selectionEnd;
            const anchor = findTerm(next, position)?.anchor;
            if (anchor !== dismissed) setDismissed(null);
            setOverLimit(false);
            setCaret(position);
            setFocused(true);
            setKnown(next);
            onChange(next, shiftPicks(value, next, picks, position));
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionEnd)}
          onKeyDown={keyDown}
        />
      </div>
      <p aria-live="polite" className="sr-only">
        {term ? active.text : ''}
      </p>
      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-2" data-testid="mention-chips">
          {chips.map((pick) => (
            <li key={pick.userId} className="min-w-0">
              <Badge tone="brand" truncate>
                {pick.fullName}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {overLimit && (
        <p role="alert" className="text-error-text text-sm">
          {t('mentionLimit', { max: COMMENT_MENTION_MAX })}
        </p>
      )}
    </div>
  );
}
