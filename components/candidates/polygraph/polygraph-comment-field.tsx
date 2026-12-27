'use client';

import { useTranslations } from 'next-intl';
import { useId, type Ref } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { reasonLength } from '@/lib/reason-length';
import { hasOnlyReasonChars } from '@/lib/reason-text';
import { hasVisibleChar } from '@/lib/visible-text';

export function useCommentBlocker(
  comment: string,
  max: number,
  required: boolean,
) {
  const close = useTranslations('candidates.close');
  const form = useTranslations('candidates.form.errors');
  if (required && !hasVisibleChar(comment)) return close('needComment');
  if (!hasOnlyReasonChars(comment)) return form('invalidChars');
  return reasonLength(comment) > max ? close('commentTooLong', { max }) : null;
}

export function PolygraphCommentField({
  value,
  onChange,
  max,
  required,
  pending,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  max: number;
  required: boolean;
  pending: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}) {
  const close = useTranslations('candidates.close');
  const id = useId();
  return (
    <FormField
      id={id}
      label={close('comment')}
      required={required}
      counter={{
        count: reasonLength(value),
        max,
        warnFrom: Math.ceil(max * 0.9),
      }}
    >
      {(control) => (
        <Textarea
          {...control}
          ref={ref}
          value={value}
          readOnly={pending}
          aria-readonly={pending || undefined}
          className="text-base md:text-sm"
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}
