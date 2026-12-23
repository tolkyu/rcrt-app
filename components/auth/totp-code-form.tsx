'use client';

import { useTranslations } from 'next-intl';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, apiRequest, isSessionLoss } from '@/lib/api-client';
import { AUTH_BUTTON, FormMessage } from './auth-card';
import { totpFallback } from './fallback-validation';
import { lazyValidation, useWarmOnIdle } from './lazy-resolver';
import type { TotpValues } from './totp-validation';

const loadValidation = () => import('./totp-validation');
const { resolver, warm } = lazyValidation<TotpValues>(
  async () => (await loadValidation()).totpResolver,
  totpFallback,
);
const redirectSchema = async () =>
  (await loadValidation()).redirectResponseSchema;

export function TotpCodeForm({
  factorId,
  next,
  children,
}: {
  factorId: string;
  next: string | null;
  children?: ReactNode;
}) {
  const t = useTranslations('auth');
  const [failure, setFailure] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useWarmOnIdle(warm);
  const form = useForm<TotpValues>({
    resolver,
    defaultValues: { code: '' },
  });
  const invalid = Boolean(form.formState.errors.code);

  const submit = (event: FormEvent<HTMLFormElement>) =>
    form.handleSubmit(async ({ code }) => {
      setFailure(null);
      const controller = new AbortController();
      request.current = controller;
      try {
        const { redirectTo } = await apiRequest('/auth/mfa/verify', {
          method: 'POST',
          body: { factorId, code, ...(next ? { next } : {}) },
          schema: redirectSchema,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        window.location.replace(redirectTo);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isSessionLoss(error)) {
          window.location.replace('/session-expired');
          return;
        }
        form.resetField('code');
        form.setFocus('code');
        const code = error instanceof ApiError ? error.code : null;
        setFailure(
          code === 'RATE_LIMITED'
            ? t('mfa.locked')
            : code === 'AUTH_RATE_LIMITED'
              ? t('rateLimited')
              : code === 'MFA_CODE_INVALID'
                ? t('mfa.invalidCode')
                : code === 'NOT_FOUND'
                  ? t('mfa.noFactor')
                  : code === 'AUTH_UNAVAILABLE'
                    ? t('mfa.unavailable')
                    : t('genericError'),
        );
      }
    })(event);

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      {children}
      <div className="flex flex-col gap-2">
        <Label htmlFor="totp-code">{t('mfa.codeLabel')}</Label>
        <Input
          id="totp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className="tracking-[0.3em] tabular-nums"
          aria-invalid={invalid ? true : undefined}
          aria-describedby="totp-code-hint"
          onFocus={warm}
          {...form.register('code')}
        />
        <p
          id="totp-code-hint"
          className={
            invalid
              ? 'text-error-text text-sm'
              : 'text-muted-foreground text-xs'
          }
        >
          {invalid ? t('mfa.codeInvalidFormat') : t('mfa.codeHint')}
        </p>
      </div>
      {failure ? <FormMessage tone="error">{failure}</FormMessage> : null}
      <Button
        type="submit"
        className={AUTH_BUTTON}
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? t('mfa.submitting') : t('mfa.submit')}
      </Button>
    </form>
  );
}
