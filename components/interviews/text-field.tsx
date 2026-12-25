'use client';

import { useState } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';

export function InterviewTextField({
  id,
  label,
  hint,
  value,
  max,
  error,
  readOnly,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  max: number;
  error: string | null;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const [left, setLeft] = useState(false);
  const length = value.trim().length;
  return (
    <FormField
      id={id}
      label={label}
      required
      hint={hint}
      error={error && (left || length > max) ? error : undefined}
      counter={{ count: length, max, warnFrom: Math.ceil(max * 0.9) }}
    >
      {(control) => (
        <Textarea
          {...control}
          value={value}
          readOnly={readOnly}
          aria-readonly={readOnly || undefined}
          onBlur={() => setLeft(true)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}
