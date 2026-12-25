import { useTranslations } from 'next-intl';
import { useId, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { COMMENT_BODY_MAX } from '@/lib/comment-options';
import { textProblem, type TextProblem } from '@/lib/comment-view';

export type ComposerProblem = TextProblem | 'failed';

export const isSaveShortcut = (event: KeyboardEvent) =>
  event.key === 'Enter' &&
  (event.ctrlKey || event.metaKey) &&
  !event.nativeEvent.isComposing;

export function CommentComposer({
  draft,
  problem,
  sending,
  closedNotice,
  onChange,
  onSend,
}: {
  draft: string;
  problem: ComposerProblem | null;
  sending: boolean;
  closedNotice: boolean;
  onChange: (draft: string) => void;
  onSend: () => void;
}) {
  const t = useTranslations('candidates.comments');
  const hintsId = useId();
  const errorId = useId();
  const shown =
    textProblem(draft, COMMENT_BODY_MAX) === 'long' ? 'long' : problem;
  const message =
    shown === 'long'
      ? t('tooLong', { max: COMMENT_BODY_MAX })
      : shown === 'empty'
        ? t('required')
        : shown === 'failed'
          ? t('saveError')
          : null;
  return (
    <div className="space-y-2">
      <Textarea
        aria-label={t('field')}
        aria-describedby={message ? `${errorId} ${hintsId}` : hintsId}
        aria-invalid={shown === 'long' || shown === 'empty' || undefined}
        placeholder={t('placeholder')}
        className="max-h-[calc(8lh+1.5rem+2px)]"
        value={draft}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (!isSaveShortcut(event)) return;
          event.preventDefault();
          onSend();
        }}
      />
      {message && (
        <p id={errorId} role="alert" className="text-error-text text-sm">
          {message}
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
          onClick={onSend}
        >
          {t('send')}
        </Button>
      </div>
    </div>
  );
}
