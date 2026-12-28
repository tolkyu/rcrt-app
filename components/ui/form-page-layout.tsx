'use client';

import {
  useId,
  useImperativeHandle,
  type FormEventHandler,
  type KeyboardEventHandler,
  type ReactNode,
  type Ref,
} from 'react';
import { useStickyFooter } from '@/lib/use-sticky-bar';
import { FormPageFooter, FormPageHeading } from './form-page-frame';
import { LeaveQuestion } from './leave-question';
import { useLeaveGuard, type LeaveGuardHandle } from './use-leave-guard';

/**
 * Create/edit page (F9): back link, title, the form body and a footer that sticks above the BottomNav.
 * Footer actions go primary last (thumb zone); on a phone they share the row and the primary wraps to full width.
 * While `dirty`, leaving by a link, Back or tab close asks first; the dialog chunk loads only then.
 * `guardRef.release()` after a successful save, then `router.replace(target)`, leaves without the question.
 */
export function FormPageLayout({
  title,
  subtitle,
  back,
  dirty,
  guardRef,
  onSubmit,
  onKeyDown,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  back: { href: string; label: string };
  dirty: boolean;
  guardRef?: Ref<LeaveGuardHandle>;
  onSubmit: FormEventHandler<HTMLFormElement>;
  /** Form-wide shortcuts (e.g. Ctrl+Enter); bubbles from every field. */
  onKeyDown?: KeyboardEventHandler<HTMLFormElement>;
  footer: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const guard = useLeaveGuard(dirty);
  const footerRef = useStickyFooter();
  const { release } = guard;
  useImperativeHandle(guardRef, () => ({ release }), [release]);
  return (
    <>
      <FormPageHeading
        titleId={titleId}
        title={title}
        subtitle={subtitle}
        back={back}
      />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- only keys that bubble up from the form's own fields arrive here; the form is not a control */}
      <form
        noValidate
        aria-labelledby={titleId}
        onSubmit={onSubmit}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-6"
      >
        {children}
        <FormPageFooter stickyRef={footerRef}>{footer}</FormPageFooter>
      </form>
      {guard.asking && (
        <LeaveQuestion onStay={guard.stay} onLeave={guard.confirm} />
      )}
    </>
  );
}
