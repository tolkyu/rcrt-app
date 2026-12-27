import { useTranslations } from 'next-intl';
import { useId, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { COMMENT_BODY_MAX, COMMENT_MENTION_MAX } from '@/lib/comment-options';
import { textProblem, type TextProblem } from '@/lib/comment-view';
import type { MentionPick } from '@/lib/mention-text';
import { CommentField, type MentionSource } from './candidate-comment-field';

export type ComposerProblem =
  TextProblem | 'failed' | 'mention_refused' | 'mention_limit';

export const isSaveShortcut = (event: KeyboardEvent) =>
  event.key === 'Enter' &&
  (event.ctrlKey || event.metaKey) &&
  !event.nativeEvent.isComposing;

export function useCommentProblemText(): (problem: ComposerProblem) => string {
  const t = useTranslations('candidates.comments');
  const common = useTranslations('common');
  return (problem) => {
    switch (problem) {
      case 'long':
        return t('tooLong', { max: COMMENT_BODY_MAX });
      case 'chars':
        return common('invalidChars');
      case 'empty':
        return t('required');
      case 'failed':
        return t('saveError');
      case 'mention_refused':
        return t('mentionRefused');
      case 'mention_limit':
        return t('mentionLimit', { max: COMMENT_MENTION_MAX });
    }
  };
}

export function CommentComposer({
  source,
  draft,
  picks,
  problem,
  sending,
  closedNotice,
  onChange,
  onSend,
}: {
  source: MentionSource;
  draft: string;
  picks: readonly MentionPick[];
  problem: ComposerProblem | null;
  sending: boolean;
  closedNotice: boolean;
  onChange: (draft: string, picks: readonly MentionPick[]) => void;
  onSend: () => void;
}) {
  const t = useTranslations('candidates.comments');
  const problemText = useCommentProblemText();
  const hintsId = useId();
  const errorId = useId();
  const [charsRef, chars] = useReasonChars(
    draft,
    problem === 'chars' ? draft : null,
  );
  const shown = chars.invalid
    ? 'chars'
    : textProblem(draft, COMMENT_BODY_MAX) === 'long'
      ? 'long'
      : problem;
  const send = () => {
    if (!chars.focusIfInvalid()) onSend();
  };
  return (
    <div className="space-y-2">
      <CommentField
        source={source}
        fieldRef={charsRef}
        value={draft}
        picks={picks}
        aria-label={t('field')}
        aria-describedby={shown ? `${errorId} ${hintsId}` : hintsId}
        aria-invalid={
          shown === 'long' ||
          shown === 'empty' ||
          shown === 'chars' ||
          undefined
        }
        placeholder={t('placeholder')}
        className="max-h-[calc(8lh+1.5rem+2px)]"
        onChange={onChange}
        onKeyDown={(event) => {
          if (!isSaveShortcut(event)) return;
          event.preventDefault();
          send();
        }}
      />
      {shown && (
        <p id={errorId} role="alert" className="text-error-text text-sm">
          {problemText(shown)}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div
          id={hintsId}
          className="text-muted-foreground space-y-0.5 text-xs [overflow-wrap:anywhere]"
        >
          <p>{t('hintReaders')}</p>
          {closedNotice && <p>{t('hintClosed')}</p>}
          <p>{t('hintPrivacy')}</p>
        </div>
        <Button
          type="button"
          className="min-h-11 shrink-0 self-end"
          aria-disabled={sending || undefined}
          aria-busy={sending || undefined}
          onClick={send}
        >
          {t('send')}
        </Button>
      </div>
    </div>
  );
}
