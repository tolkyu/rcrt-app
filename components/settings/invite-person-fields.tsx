'use client';

import { Mail, Send, UserPlus, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode, Ref } from 'react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FULL_NAME_MAX } from '@/lib/profile-name';
import { EMAIL_MAX_LENGTH } from '@/lib/schemas/email';

const NAME_INPUT_MAX = FULL_NAME_MAX + 20;

export function InviteDialogHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-4 pr-10">
      <span
        aria-hidden="true"
        className="bg-primary-subtle text-link hidden size-12 shrink-0 items-center justify-center rounded-xl sm:flex"
      >
        <UserPlus className="size-6" />
      </span>
      <div className="min-w-0">
        <DialogTitle className="pr-0">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
    </div>
  );
}

export function InvitePersonFields({
  nameRef,
  emailRef,
  fullName,
  email,
  nameError,
  emailError,
  emailAction,
  stacked = false,
  onName,
  onEmail,
}: {
  nameRef: Ref<HTMLInputElement>;
  emailRef: Ref<HTMLInputElement>;
  fullName: string;
  email: string;
  nameError: string | null;
  emailError: string | null;
  emailAction?: ReactNode;
  stacked?: boolean;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
}) {
  const t = useTranslations('settings.users.inviteDialog');
  return (
    <div className={stacked ? 'grid gap-4' : 'grid gap-4 sm:grid-cols-2'}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="invite-name">
          {t('nameLabel')}{' '}
          <span aria-hidden="true">{t('requiredIndicator')}</span>
        </Label>
        <Input
          ref={nameRef}
          id="invite-name"
          aria-required="true"
          autoComplete="off"
          value={fullName}
          maxLength={NAME_INPUT_MAX}
          placeholder={t('namePlaceholder')}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? 'invite-name-error' : undefined}
          onChange={(event) => onName(event.target.value)}
        />
        {nameError && (
          <p id="invite-name-error" className="text-error-text text-sm">
            {nameError}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="invite-email">
          {t('emailLabel')}{' '}
          <span aria-hidden="true">{t('requiredIndicator')}</span>
        </Label>
        <div className="relative">
          <Mail
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            ref={emailRef}
            id="invite-email"
            aria-required="true"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            maxLength={EMAIL_MAX_LENGTH}
            placeholder={t('emailPlaceholder')}
            className="pl-9"
            aria-invalid={emailError ? true : undefined}
            aria-describedby={
              emailError
                ? 'invite-email-error invite-email-hint'
                : 'invite-email-hint'
            }
            onChange={(event) => onEmail(event.target.value)}
          />
        </div>
        {emailError && (
          <div id="invite-email-error" className="flex flex-col gap-1">
            <p className="text-error-text text-sm">{emailError}</p>
            {emailAction}
          </div>
        )}
        <p id="invite-email-hint" className="text-muted-foreground text-xs">
          {t('emailHint')}
        </p>
      </div>
    </div>
  );
}

export function InviteDialogFooter({
  pending,
  onCancel,
}: {
  pending: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations('settings.users.inviteDialog');
  const tCommon = useTranslations('settings.common');
  return (
    <div className="border-border flex flex-col gap-2 border-t pt-4 sm:flex-row sm:justify-between [&>button]:h-12 sm:[&>button]:h-10">
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={pending}
      >
        <XCircle aria-hidden="true" />
        {tCommon('cancel')}
      </Button>
      <Button type="submit" disabled={pending}>
        <Send aria-hidden="true" />
        {pending ? t('submitting') : t('submit')}
      </Button>
    </div>
  );
}
