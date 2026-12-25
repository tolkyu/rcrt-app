import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PRIVATE_NOTE_BODY_MAX } from '@/lib/comment-options';
import { textProblem, type TextProblem } from '@/lib/comment-view';
import { isSaveShortcut } from './candidate-comment-composer';

export type NoteProblem = TextProblem | 'failed' | 'conflict' | 'limit';

export function PrivateNoteForm({
  value,
  problem,
  saving,
  limit,
  takeFocus,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  problem: NoteProblem | null;
  saving: boolean;
  limit: number;
  takeFocus: () => boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('candidates.notes');
  const errorId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const focusOnce = useRef(takeFocus);
  useEffect(() => {
    const target = field.current;
    if (!focusOnce.current()) return;
    target?.focus();
    target?.setSelectionRange(target.value.length, target.value.length);
  }, []);
  const shown =
    problem !== 'conflict' &&
    textProblem(value, PRIVATE_NOTE_BODY_MAX) === 'long'
      ? 'long'
      : problem;
  const messages: Record<NoteProblem, () => string> = {
    empty: () => t('required'),
    long: () => t('tooLong', { max: PRIVATE_NOTE_BODY_MAX }),
    failed: () => t('saveError'),
    conflict: () => t('conflict'),
    limit: () => t('limit', { max: limit }),
  };
  const blocked = shown === 'conflict';
  return (
    <div className="space-y-2">
      <Textarea
        ref={field}
        aria-label={t('field')}
        aria-describedby={shown ? errorId : undefined}
        aria-invalid={shown === 'long' || shown === 'empty' || undefined}
        className="max-h-[calc(8lh+1.5rem+2px)]"
        value={value}
        readOnly={saving}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onCancel();
          } else if (isSaveShortcut(event)) {
            event.preventDefault();
            if (!blocked) onSave();
          }
        }}
      />
      {shown && (
        <p id={errorId} role="alert" className="text-error-text text-sm">
          {messages[shown]()}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={onCancel}
        >
          {t('cancel')}
        </Button>
        <Button
          type="button"
          className="min-h-11"
          aria-disabled={saving || blocked || undefined}
          aria-busy={saving || undefined}
          aria-describedby={blocked ? errorId : undefined}
          onClick={() => {
            if (!blocked) onSave();
          }}
        >
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
