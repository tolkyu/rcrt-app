import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { useReasonChars } from '@/components/ui/use-reason-chars';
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
  const common = useTranslations('common');
  const [field, chars] = useReasonChars(
    value,
    problem === 'chars' ? value : null,
  );
  const focusOnce = useRef(takeFocus);
  useEffect(() => {
    const target = field.current;
    if (!focusOnce.current()) return;
    target?.focus();
    target?.setSelectionRange(target.value.length, target.value.length);
  }, [field]);
  const shown =
    problem === 'conflict'
      ? problem
      : chars.invalid
        ? 'chars'
        : textProblem(value, PRIVATE_NOTE_BODY_MAX) === 'long'
          ? 'long'
          : problem;
  const messages: Record<NoteProblem, () => string> = {
    empty: () => t('required'),
    chars: () => common('invalidChars'),
    long: () => t('tooLong', { max: PRIVATE_NOTE_BODY_MAX }),
    failed: () => t('saveError'),
    conflict: () => t('conflict'),
    limit: () => t('limit', { max: limit }),
  };
  const blocked = shown === 'conflict';
  const save = () => {
    if (!blocked && !chars.focusIfInvalid()) onSave();
  };
  return (
    <div className="space-y-2">
      <Textarea
        ref={field}
        aria-label={t('field')}
        aria-describedby={shown ? errorId : undefined}
        aria-invalid={
          shown === 'long' ||
          shown === 'empty' ||
          shown === 'chars' ||
          undefined
        }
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
            save();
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
          onClick={save}
        >
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
