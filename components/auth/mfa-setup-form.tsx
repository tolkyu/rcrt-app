'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, apiRequest, isSessionLoss } from '@/lib/api-client';
import type { MfaEnrollment } from '@/lib/schemas/auth';
import { AUTH_BUTTON, AuthCard, FormMessage, Spinner } from './auth-card';
import { TotpCodeForm } from './totp-code-form';

const enrollSchema = async () =>
  (await import('@/lib/schemas/auth')).mfaEnrollResponseSchema;

type Mode = 'required' | 'backup' | 'optional';
const TITLES = {
  required: 'setupTitle',
  backup: 'secondTitle',
  optional: 'optionalTitle',
} as const;
const INTROS = {
  required: 'setupIntro',
  backup: 'secondIntro',
  optional: 'optionalIntro',
} as const;

export function MfaSetupForm({
  mode,
  next,
  canSkip,
}: {
  mode: Mode;
  next: string | null;
  canSkip: boolean;
}) {
  const t = useTranslations('auth');
  const tCommon = useTranslations('common');
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [failed, setFailed] = useState<'enrollFailed' | 'unavailable' | null>(
    null,
  );
  const [copyState, setCopyState] = useState<
    'idle' | 'copying' | 'copied' | 'failed'
  >('idle');

  const enroll = useCallback(async () => {
    setFailed(null);
    try {
      setEnrollment(
        await apiRequest('/auth/mfa/enroll', {
          method: 'POST',
          schema: enrollSchema,
        }),
      );
    } catch (error) {
      if (isSessionLoss(error)) window.location.replace('/session-expired');
      else
        setFailed(
          error instanceof ApiError && error.code === 'AUTH_UNAVAILABLE'
            ? 'unavailable'
            : 'enrollFailed',
        );
    }
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void enroll();
  }, [enroll]);

  return (
    <AuthCard
      title={t(`mfa.${TITLES[mode]}`)}
      description={t(`mfa.${INTROS[mode]}`)}
    >
      {failed ? (
        <>
          <FormMessage tone="error">{t(`mfa.${failed}`)}</FormMessage>
          <Button variant="secondary" className={AUTH_BUTTON} onClick={enroll}>
            {t('retry')}
          </Button>
        </>
      ) : !enrollment ? (
        <Spinner label={t('mfa.preparing')} />
      ) : (
        <TotpCodeForm factorId={enrollment.factorId} next={next}>
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- Supabase returns the QR as an SVG data URI, which next/image cannot serve; white backing keeps it scannable in dark mode. */}
            <img
              src={enrollment.qrCode}
              alt={t('mfa.qrAlt')}
              width={192}
              height={192}
              className="border-border order-2 rounded-lg border bg-white p-2 md:order-1"
            />
            <div className="order-1 flex w-full flex-col gap-2 text-center md:order-2">
              <span className="text-muted-foreground text-xs">
                {t('mfa.secretLabel')}
              </span>
              <code className="bg-surface-muted text-foreground rounded-md px-2 py-1 font-mono text-sm select-all">
                {enrollment.secret.match(/.{1,4}/g)?.join(' ') ??
                  enrollment.secret}
              </code>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={copyState === 'copying'}
                onClick={async () => {
                  setCopyState('copying');
                  try {
                    await navigator.clipboard.writeText(enrollment.secret);
                    setCopyState('copied');
                  } catch {
                    setCopyState('failed');
                  }
                }}
              >
                {t('mfa.copySecret')}
              </Button>
              {copyState === 'copied' || copyState === 'failed' ? (
                <p role="status" className="text-muted-foreground text-xs">
                  {t(
                    copyState === 'copied'
                      ? 'mfa.secretCopied'
                      : 'mfa.copyFailed',
                  )}
                </p>
              ) : null}
              <a
                className="text-link inline-flex min-h-11 items-center justify-center text-sm font-medium hover:underline md:hidden"
                href={`otpauth://totp/Hiring?secret=${encodeURIComponent(enrollment.secret)}&issuer=Hiring`}
              >
                {t('mfa.openAuthenticator')}
              </a>
            </div>
          </div>
        </TotpCodeForm>
      )}
      {mode !== 'required' ? (
        <Button asChild variant="secondary" className={`${AUTH_BUTTON} w-full`}>
          <Link href="/profile">
            {mode === 'optional' ? t('mfa.later') : tCommon('cancel')}
          </Link>
        </Button>
      ) : canSkip ? (
        <Link
          href="/"
          className="text-link inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
        >
          {t('mfa.skip')}
        </Link>
      ) : null}
    </AuthCard>
  );
}
