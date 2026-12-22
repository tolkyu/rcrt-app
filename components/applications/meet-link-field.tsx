'use client';

import { ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode, type Ref } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { MEET_URL_PATTERN } from '@/lib/interview-options';

const MEET_URL = new RegExp(MEET_URL_PATTERN);

export const isMeetUrl = (value: string) => MEET_URL.test(value.trim());

export function MeetLinkField({
  id,
  label,
  value,
  onChange,
  hint,
  required = false,
  readOnly = false,
  serverError,
  inputRef,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  required?: boolean;
  readOnly?: boolean;
  serverError?: string | null;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const t = useTranslations('applications.pipeline.meet');
  const [touched, setTouched] = useState(false);
  const filled = value.trim() !== '';
  const valid = filled && isMeetUrl(value);
  const error =
    serverError ?? (touched && filled && !valid ? t('invalid') : undefined);
  return (
    <FormField
      id={id}
      label={label}
      required={required}
      hint={hint}
      error={error}
    >
      {(control) => (
        <div className="flex items-center gap-2">
          <Input
            {...control}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            ref={inputRef}
            value={value}
            readOnly={readOnly}
            aria-readonly={readOnly || undefined}
            placeholder="https://meet.google.com/abc-defg-hij"
            className="min-w-0 flex-1 text-base md:text-sm"
            onChange={(event) => onChange(event.target.value)}
            onBlur={() => setTouched(true)}
          />
          {valid && (
            <a
              href={value.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex min-h-11 shrink-0 items-center gap-1 text-sm underline underline-offset-4"
            >
              {t('open')}
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          )}
        </div>
      )}
    </FormField>
  );
}
