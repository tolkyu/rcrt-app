import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { COMMENT_BODY_MAX } from '@/lib/comment-options';
import { textProblem } from '@/lib/comment-view';
import type { MentionPick } from '@/lib/mention-text';
import {
  isSaveShortcut,
  useCommentProblemText,
  type ComposerProblem,
} from './candidate-comment-composer';
import { CommentField, type MentionSource } from './candidate-comment-field';

export type EditProblem = ComposerProblem | 'conflict';
export type EditFocus = 'open' | 'return' | null;

export function CommentEditForm({
  source,
  value,
  picks,
  problem,
  takeFocus,
  onChange,
  onSave,
  onCancel,
}: {
  source: MentionSource;
  value: string;
  picks: readonly MentionPick[];
  problem: EditProblem | null;
  takeFocus: () => EditFocus;
  onChange: (value: string, picks: readonly MentionPick[]) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('candidates.comments');
  const problemText = useCommentProblemText();
  const errorId = useId();
  const [field, chars] = useReasonChars(
    value,
    problem === 'chars' ? value : null,
  );
  const focusOnce = useRef(takeFocus);
  useEffect(() => {
    const target = field.current;
    const wanted = focusOnce.current();
    if (!target || !wanted) return;
    const held = document.activeElement;
    if (
      wanted === 'return' &&
      held &&
      held !== document.body &&
      !target.closest('li')?.contains(held)
    )
      return;
    target.focus();
    target.setSelectionRange(target.value.length, target.value.length);
  }, [field]);
  const shown =
    problem === 'conflict'
      ? problem
      : chars.invalid
        ? 'chars'
        : textProblem(value, COMMENT_BODY_MAX) === 'long'
          ? 'long'
          : problem;
  const blocked = shown === 'conflict';
  const save = () => {
    if (!blocked && !chars.focusIfInvalid()) onSave();
  };
  return (
    <div className="mt-2 space-y-2">
      <CommentField
        source={source}
        fieldRef={field}
        value={value}
        picks={picks}
        aria-label={t('field')}
        aria-describedby={shown ? errorId : undefined}
        aria-invalid={
          shown === 'long' ||
          shown === 'empty' ||
          shown === 'chars' ||
          undefined
        }
        className="max-h-[calc(8lh+1.5rem+2px)]"
        onChange={onChange}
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
          {shown === 'conflict' ? t('conflict') : problemText(shown)}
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
          aria-disabled={blocked || undefined}
          aria-describedby={blocked ? errorId : undefined}
          onClick={save}
        >
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
