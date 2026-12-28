'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { OFFER_COMMENT_MAX } from '@/lib/offer-options';
import { reasonLength } from '@/lib/reason-length';

export function useOfferComment() {
  const t = useTranslations('applications.offer.errors');
  const tooLong = useTranslations('vacancyForm.errors');
  const [value, setValue] = useState('');
  const [refused, setRefused] = useState<'commentRequired' | null>(null);
  const [ref, chars] = useReasonChars(value.trim());
  const over = reasonLength(value) > OFFER_COMMENT_MAX;
  const error =
    chars.error ??
    (over ? tooLong('locationLong', { max: OFFER_COMMENT_MAX }) : undefined) ??
    (refused ? t(refused) : undefined);
  return {
    value,
    ref,
    error,
    change: (next: string) => {
      setValue(next);
      setRefused(null);
    },
    require: () => {
      setRefused('commentRequired');
      ref.current?.focus();
    },
    focusIfInvalid: () => {
      if (chars.focusIfInvalid()) return true;
      if (over) ref.current?.focus();
      return over;
    },
  };
}

export function OfferCommentField({
  id,
  comment,
  required,
  readOnly,
}: {
  id: string;
  comment: ReturnType<typeof useOfferComment>;
  required: boolean;
  readOnly: boolean;
}) {
  const t = useTranslations('applications.offer.fields');
  return (
    <FormField
      id={id}
      label={t('comment')}
      required={required}
      error={comment.error}
      counter={{
        count: reasonLength(comment.value),
        max: OFFER_COMMENT_MAX,
      }}
    >
      {(control) => (
        <Textarea
          {...control}
          ref={comment.ref}
          value={comment.value}
          readOnly={readOnly}
          onChange={(event) => comment.change(event.target.value)}
        />
      )}
    </FormField>
  );
}
