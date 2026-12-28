'use client';

import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface PipelineFormDialogProps {
  title: ReactNode;
  description: string;
  consequence: readonly ReactNode[];
  tone?: 'neutral' | 'destructive';
  confirmLabel: string;
  pending: boolean;
  error: ReactNode;
  confirmBlocked: boolean;
  blockedReason: string | null;
  blockedBy?: string | undefined;
  describedBy?: string | undefined;
  confirmHidden?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
  takeover?: ReactNode;
}

const actionClass =
  'h-auto min-h-12 px-7 py-2 text-center whitespace-normal [overflow-wrap:anywhere] md:min-h-10';

export function PipelineFormDialog({
  title,
  description,
  consequence,
  tone = 'neutral',
  confirmLabel,
  pending,
  error,
  confirmBlocked,
  blockedReason,
  blockedBy,
  describedBy,
  confirmHidden = false,
  initialFocus,
  onConfirm,
  onClose,
  onCloseAutoFocus,
  children,
  takeover,
}: PipelineFormDialogProps) {
  const t = useTranslations('common');
  const blockerId = useId();
  const errorId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('close')}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={
          initialFocus
            ? (event) => {
                event.preventDefault();
                (initialFocus.current ?? confirmRef.current)?.focus();
              }
            : undefined
        }
      >
        <div className="flex flex-col gap-1">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription
            title={description}
            className="line-clamp-3 [overflow-wrap:anywhere]"
          >
            {description}
          </DialogDescription>
        </div>
        {takeover ? (
          <div className="relative -m-1 flex min-h-0 flex-col gap-3 overflow-y-auto p-1">
            {takeover}
          </div>
        ) : null}
        <div
          className={cn(
            'relative -m-1 flex min-h-0 flex-col gap-4 overflow-y-auto p-1',
            takeover && 'hidden',
          )}
        >
          {consequence.length > 0 && (
            <ul className="text-foreground list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
              {consequence.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          )}
          {children}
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
            id={blockerId}
            className="text-muted-foreground-strong text-sm font-medium"
          >
            {blockedReason}
          </p>
        )}
        <span role="status" className="sr-only">
          {pending ? t('confirmPending') : ''}
        </span>
        <DialogFooter className={cn(takeover && 'hidden')}>
          <Button
            variant="outline"
            aria-disabled={pending || undefined}
            className={actionClass}
            onClick={() => {
              if (!pending) onClose();
            }}
          >
            {t('cancel')}
          </Button>
          <span
            hidden={confirmHidden}
            className={cn(
              'inline-flex max-w-full flex-col items-start gap-1.5 max-md:w-full',
              confirmHidden && 'hidden',
            )}
          >
            <Button
              ref={confirmRef}
              variant={tone === 'destructive' ? 'destructive' : 'default'}
              aria-disabled={pending || confirmBlocked || undefined}
              aria-describedby={
                blockedReason
                  ? blockerId
                  : confirmBlocked
                    ? (blockedBy ?? (error ? errorId : undefined))
                    : describedBy
              }
              aria-busy={pending || undefined}
              className={cn(
                actionClass,
                'relative max-md:w-full',
                confirmBlocked && 'cursor-not-allowed',
                pending &&
                  (tone === 'destructive'
                    ? 'aria-disabled:bg-destructive aria-disabled:text-destructive-foreground'
                    : 'aria-disabled:bg-primary aria-disabled:text-primary-foreground'),
              )}
              onClick={() => {
                if (!pending && !confirmBlocked) onConfirm();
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
