'use client';

import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { hasVisibleChar } from '@/lib/visible-text';
import { trimmedTextLength } from '@/lib/text-length';
import { cn } from '@/lib/utils';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from './alert-dialog';
import { Button } from './button';
import { FormField } from './form-field';
import { Textarea } from './textarea';
import { useReasonChars } from './use-reason-chars';

export interface ConfirmReason {
  label: string;
  maxLength: number;
  hint?: string;
  countLength?: (value: string) => number;
  refused?: string | null;
  invalidMessage?: string;
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  clampDescription?: boolean;
  consequence?: readonly ReactNode[];
  tone?: 'neutral' | 'destructive';
  confirmLabel: string;
  cancelLabel?: string;
  reason?: ConfirmReason;
  pending?: boolean;
  error?: ReactNode;
  onConfirm: (reason: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
  children?: ReactNode;
  confirmBlocked?: boolean;
  blockedReason?: string | null;
  blockedById?: string | undefined;
  focusConfirm?: boolean;
  retired?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
}

const WARN_SHARE = 0.9;

const actionClass =
  'h-auto min-h-12 px-7 py-2 text-center whitespace-normal [overflow-wrap:anywhere] md:min-h-10';

function ConfirmBody({
  title,
  description,
  clampDescription = false,
  consequence,
  tone = 'neutral',
  confirmLabel,
  cancelLabel,
  reason,
  pending = false,
  error,
  children,
  confirmBlocked = false,
  blockedReason = null,
  blockedById,
  onConfirm,
  retired = false,
  confirmRef,
}: Omit<
  ConfirmDialogProps,
  | 'open'
  | 'onOpenChange'
  | 'onCloseAutoFocus'
  | 'focusConfirm'
  | 'initialFocus'
  | 'className'
> & { confirmRef: Ref<HTMLButtonElement> }) {
  const t = useTranslations('common');
  const fieldId = useId();
  const blockerId = useId();
  const explanationId = useId();
  const errorId = useId();
  const [text, setText] = useState('');
  const [charsRef, chars] = useReasonChars(
    text.trim(),
    reason?.refused,
    reason?.invalidMessage,
  );
  const length = (reason?.countLength ?? trimmedTextLength)(text);
  const tooLong = reason
    ? t('confirmReasonTooLong', { max: reason.maxLength })
    : '';
  const blocker = !reason
    ? null
    : !hasVisibleChar(text)
      ? t('confirmReasonRequired')
      : length > reason.maxLength
        ? tooLong
        : null;
  const describedBy =
    [blocker && blockerId, blockedReason && explanationId]
      .filter(Boolean)
      .join(' ') ||
    blockedById ||
    (confirmBlocked && error ? errorId : undefined);
  return (
    <>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <div className="-m-1 flex min-h-0 flex-col gap-4 overflow-y-auto p-1">
        {description && (
          <AlertDialogDescription
            className={cn(
              '[overflow-wrap:anywhere]',
              clampDescription && 'line-clamp-3 shrink-0',
            )}
            title={
              clampDescription && typeof description === 'string'
                ? description
                : undefined
            }
          >
            {description}
          </AlertDialogDescription>
        )}
        {consequence && consequence.length > 0 && (
          <ul className="text-foreground list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
            {consequence.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        )}
        {children}
        {reason && (
          <FormField
            id={fieldId}
            label={reason.label}
            required
            error={chars.error}
            hint={
              <span className="grid">
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1"
                >
                  {reason.hint ? `${reason.hint} ${tooLong}` : tooLong}
                </span>
                <span className="col-start-1 row-start-1">
                  {reason.hint}
                  {reason.hint && blocker && ' '}
                  {blocker && (
                    <span
                      id={blockerId}
                      className="text-muted-foreground-strong font-medium"
                    >
                      {blocker}
                    </span>
                  )}
                </span>
              </span>
            }
            counter={{
              count: length,
              max: reason.maxLength,
              warnFrom: Math.ceil(reason.maxLength * WARN_SHARE),
            }}
          >
            {(control) => (
              <Textarea
                {...control}
                ref={charsRef}
                value={text}
                readOnly={pending}
                aria-readonly={pending || undefined}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </FormField>
        )}
        {error && (
          <p
            id={errorId}
            role="alert"
            className="bg-destructive-subtle text-error-text flex items-start gap-2 rounded-lg p-3 text-sm"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <span className="[overflow-wrap:anywhere]">{error}</span>
          </p>
        )}
      </div>
      {blockedReason && (
        <p
          id={explanationId}
          className="text-muted-foreground-strong text-sm font-medium"
        >
          {blockedReason}
        </p>
      )}
      <span role="status" className="sr-only">
        {pending ? t('confirmPending') : ''}
      </span>
      <AlertDialogFooter>
        {!retired && (
          <AlertDialogCancel asChild>
            <Button
              variant="outline"
              aria-disabled={pending || undefined}
              className={actionClass}
            >
              {cancelLabel ?? t('cancel')}
            </Button>
          </AlertDialogCancel>
        )}
        <span className="inline-flex max-w-full flex-col items-start gap-1.5 max-md:w-full">
          <Button
            ref={confirmRef}
            variant={tone === 'destructive' ? 'destructive' : 'default'}
            aria-disabled={
              pending || blocker !== null || confirmBlocked || undefined
            }
            aria-describedby={describedBy}
            aria-busy={pending || undefined}
            className={cn(
              actionClass,
              'relative max-md:w-full',
              (blocker !== null || confirmBlocked) && 'cursor-not-allowed',
              pending &&
                (tone === 'destructive'
                  ? 'aria-disabled:bg-destructive aria-disabled:text-destructive-foreground'
                  : 'aria-disabled:bg-primary aria-disabled:text-primary-foreground'),
            )}
            onClick={() => {
              if (pending || chars.focusIfInvalid()) return;
              if (blocker === null && !confirmBlocked) onConfirm(text.trim());
            }}
          >
            {pending && (
              <span
                aria-hidden="true"
                className="skeleton-delayed absolute inset-y-0 left-2 flex items-center"
              >
                <LoaderCircle className="size-3.5 animate-[spin_600ms_linear_infinite]" />
              </span>
            )}
            {confirmLabel}
          </Button>
        </span>
      </AlertDialogFooter>
    </>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  focusConfirm = false,
  initialFocus,
  className,
  ...body
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const requestOpenChange = (next: boolean) => {
    if (!(body.pending && !next)) onOpenChange(next);
  };
  return (
    <AlertDialog open={open} onOpenChange={requestOpenChange}>
      <AlertDialogContent
        {...(className ? { className } : {})}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={
          focusConfirm || initialFocus || body.retired
            ? (event) => {
                event.preventDefault();
                (initialFocus?.current ?? confirmRef.current)?.focus();
              }
            : undefined
        }
        onOverlayPress={() => requestOpenChange(false)}
        {...(body.description ? {} : { 'aria-describedby': undefined })}
      >
        <ConfirmBody {...body} confirmRef={confirmRef} />
      </AlertDialogContent>
    </AlertDialog>
  );
}
