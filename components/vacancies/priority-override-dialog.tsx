'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { TeamDialogShell } from './team-dialog-shell';
import type { TeamDialogProps } from './use-team-write';

const PRIORITY = /^\d{1,2}$/;

export default function PriorityOverrideDialog({
  vacancy,
  onSave,
  onClose,
  onCloseAutoFocus,
}: {
  vacancy: VacancyDetail;
  onSave: (priority: number | null, seenVersion: number) => void;
  onClose: () => void;
  onCloseAutoFocus: TeamDialogProps['onCloseAutoFocus'];
}) {
  const t = useTranslations('vacancies.priorityOverride');
  const tCommon = useTranslations('common');
  const [opened] = useState(() => ({
    priority: vacancy.teamLeadPriority?.override ?? null,
    version: vacancy.version,
  }));
  const [text, setText] = useState(
    opened.priority === null ? '' : String(opened.priority),
  );
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const value = text.trim();
    if (value !== '' && !PRIORITY.test(value)) {
      setInvalid(true);
      inputRef.current?.focus();
      return;
    }
    const priority = value === '' ? null : Number(value);
    onClose();
    if (priority !== opened.priority) onSave(priority, opened.version);
  };

  return (
    <TeamDialogShell
      title={t('title')}
      vacancy={vacancy}
      pending={false}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      initialFocus={inputRef}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button onClick={() => submit()}>{t('save')}</Button>
        </>
      }
    >
      <form noValidate onSubmit={submit}>
        <FormField
          id="vacancy-priority-value"
          label={t('field')}
          hint={t('hint')}
          error={invalid ? t('invalid') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              ref={inputRef}
              inputMode="numeric"
              autoComplete="off"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setInvalid(false);
              }}
            />
          )}
        </FormField>
      </form>
    </TeamDialogShell>
  );
}
