'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { hasOnlyReasonChars } from '@/lib/reason-text';

export function useReasonChars(
  value: string,
  refused: string | null = null,
  message?: string,
) {
  const t = useTranslations('common');
  const ref = useRef<HTMLTextAreaElement>(null);
  const invalid =
    !hasOnlyReasonChars(value) ||
    (refused !== null && value.trim() === refused.trim());
  useEffect(() => {
    if (refused !== null) ref.current?.focus();
  }, [refused]);
  const state = {
    invalid,
    error: invalid ? (message ?? t('invalidChars')) : undefined,
    focusIfInvalid: () => {
      if (invalid) ref.current?.focus();
      return invalid;
    },
  };
  return [ref, state] as const;
}
