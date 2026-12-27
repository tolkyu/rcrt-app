'use client';

import { useReasonChars } from '@/components/ui/use-reason-chars';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { DeleteTargetField } from './delete-target-field';
import type { VacancyDeletePreview } from '@/lib/schemas/vacancy-delete';
import {
  choiceFor,
  decidable,
  moveOf,
  POOL_CHOICE,
  readOnly,
  type DeleteChoice,
  type DeleteDraft,
} from '@/lib/vacancy-delete-plan';

type Reason = VacancyDeletePreview['rejectionReasons'][number];

const POOL_OPTION = 'pool';
const MOVE_OPTION = 'move';

const rejectOf = (reasonCode: string, comment: string): DeleteChoice => ({
  action: 'REJECT',
  reasonCode,
  comment,
});

function CommentField({
  id,
  value,
  required,
  refused,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  required: boolean;
  refused: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('vacancies.deleteDialog');
  const [charsRef, chars] = useReasonChars(value.trim(), refused);
  const [held, setHeld] = useState(false);
  const shown = required || value !== '' || held;
  if (shown && !held) setHeld(true);
  if (!shown) return null;
  return (
    <FormField
      id={id}
      label={t('commentLabel')}
      required={required}
      hint={required ? t('commentRequiredHint') : undefined}
      error={chars.error}
    >
      {(control) => (
        <Textarea
          {...control}
          ref={charsRef}
          value={value}
          maxLength={APPLICATION_CLOSE_COMMENT_MAX}
          readOnly={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}

function ReasonFields({
  idPrefix,
  choice,
  reasons,
  label,
  disabled,
  refused,
  onChange,
}: {
  idPrefix: string;
  refused: string | null;
  choice: Extract<DeleteChoice, { action: 'REJECT' }>;
  reasons: readonly Reason[];
  label: string;
  disabled: boolean;
  onChange: (choice: DeleteChoice) => void;
}) {
  const t = useTranslations('vacancies.deleteDialog');
  const selected = reasons.find(({ code }) => code === choice.reasonCode);
  return (
    <div className="flex flex-col gap-3 ps-8">
      <FormField id={`${idPrefix}-reason`} label={label} required>
        {(control) => (
          <Select
            {...control}
            value={choice.reasonCode}
            disabled={disabled}
            placeholder={t('reasonPlaceholder')}
            options={reasons.map(({ code, label: text }) => ({
              value: code,
              label: text,
            }))}
            onValueChange={(code) => onChange(rejectOf(code, choice.comment))}
          />
        )}
      </FormField>
      <CommentField
        id={`${idPrefix}-comment`}
        value={choice.comment}
        required={selected?.requiresComment === true}
        refused={refused}
        disabled={disabled}
        onChange={(comment) => onChange(rejectOf(choice.reasonCode, comment))}
      />
    </div>
  );
}

function Overrides({
  preview,
  draft,
  disabled,
  refused,
  onChange,
}: {
  preview: VacancyDeletePreview;
  draft: DeleteDraft;
  disabled: boolean;
  refused: string | null;
  onChange: (draft: DeleteDraft) => void;
}) {
  const t = useTranslations('vacancies.deleteDialog');
  const options = [
    { value: POOL_OPTION, label: t('toPool') },
    {
      value: MOVE_OPTION,
      label: t('toMove'),
      disabled: preview.moveTargets.length === 0,
    },
    ...preview.rejectionReasons.map(({ code, label }) => ({
      value: code,
      label: `${t('reject')}: ${label}`,
    })),
  ];
  const setChoice = (id: string, choice: DeleteChoice) =>
    onChange({ ...draft, overrides: { ...draft.overrides, [id]: choice } });
  return (
    <ul className="flex flex-col gap-3" data-testid="delete-overrides">
      {decidable(preview).map((application) => {
        const choice = choiceFor(draft, application.id);
        const idPrefix = `delete-app-${application.id}`;
        return (
          <li
            key={application.id}
            className="border-border flex flex-col gap-2 rounded-lg border p-3"
          >
            <span className="text-sm font-medium [overflow-wrap:anywhere]">
              {application.candidate.fullName}
            </span>
            <span className="text-muted-foreground-strong text-sm [overflow-wrap:anywhere]">
              {t('ownerLine', { name: application.owner.fullName })}
            </span>
            <Select
              id={`${idPrefix}-choice`}
              aria-label={t('perApplication', {
                name: application.candidate.fullName,
              })}
              disabled={disabled}
              options={options}
              value={
                choice.action === 'REJECT'
                  ? choice.reasonCode
                  : choice.action === 'MOVE'
                    ? MOVE_OPTION
                    : POOL_OPTION
              }
              onValueChange={(value) =>
                setChoice(
                  application.id,
                  value === POOL_OPTION
                    ? POOL_CHOICE
                    : value === MOVE_OPTION
                      ? moveOf(
                          draft.shared.action === 'MOVE'
                            ? draft.shared.targetVacancyId
                            : '',
                        )
                      : rejectOf(
                          value,
                          choice.action === 'REJECT' ? choice.comment : '',
                        ),
                )
              }
            />
            {choice.action === 'MOVE' && (
              <DeleteTargetField
                id={`${idPrefix}-target`}
                value={choice.targetVacancyId}
                targets={preview.moveTargets}
                disabled={disabled}
                onChange={(target) => setChoice(application.id, moveOf(target))}
              />
            )}
            {choice.action === 'REJECT' && (
              <CommentField
                id={`${idPrefix}-comment`}
                value={choice.comment}
                required={
                  preview.rejectionReasons.find(
                    ({ code }) => code === choice.reasonCode,
                  )?.requiresComment === true
                }
                refused={refused}
                disabled={disabled}
                onChange={(comment) =>
                  setChoice(
                    application.id,
                    rejectOf(choice.reasonCode, comment),
                  )
                }
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function DeleteDecisionFields({
  preview,
  draft,
  disabled,
  refused,
  onChange,
}: {
  preview: VacancyDeletePreview;
  draft: DeleteDraft;
  disabled: boolean;
  refused: string | null;
  onChange: (draft: DeleteDraft) => void;
}) {
  const t = useTranslations('vacancies.deleteDialog');
  const groupId = useId();
  const decided = decidable(preview);
  const others = readOnly(preview);
  if (preview.applications.length === 0) return null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm font-medium" data-testid="delete-count">
        {t('count', { count: preview.applications.length })}
      </p>
      {decided.length > 0 && (
        <>
          <FormField
            id={`${groupId}-choice`}
            label={t('choiceLabel')}
            layout="group"
          >
            {(control) => (
              <RadioGroup
                {...control}
                value={
                  draft.shared.action === 'REJECT'
                    ? 'reject'
                    : draft.shared.action === 'MOVE'
                      ? MOVE_OPTION
                      : POOL_OPTION
                }
                disabled={disabled}
                onValueChange={(value) =>
                  onChange({
                    ...draft,
                    custom: false,
                    shared:
                      value === POOL_OPTION
                        ? POOL_CHOICE
                        : value === MOVE_OPTION
                          ? moveOf('')
                          : rejectOf('', ''),
                  })
                }
              >
                <RadioGroupItem
                  id={`${groupId}-pool`}
                  value={POOL_OPTION}
                  label={t('toPool')}
                />
                {draft.shared.action === 'POOL' && (
                  <p className="text-muted-foreground-strong ps-8 text-sm">
                    {t('toPoolHint')}
                  </p>
                )}
                <RadioGroupItem
                  id={`${groupId}-move`}
                  value={MOVE_OPTION}
                  label={t('toMove')}
                  disabled={preview.moveTargets.length === 0}
                  aria-describedby={
                    preview.moveTargets.length === 0
                      ? `${groupId}-no-targets`
                      : undefined
                  }
                />
                {preview.moveTargets.length === 0 && (
                  <p
                    id={`${groupId}-no-targets`}
                    className="text-muted-foreground-strong ps-8 text-sm"
                  >
                    {t('noTargets')}
                  </p>
                )}
                <RadioGroupItem
                  id={`${groupId}-reject`}
                  value="reject"
                  label={t('reject')}
                />
              </RadioGroup>
            )}
          </FormField>
          {draft.shared.action === 'MOVE' && (
            <div className="ps-8">
              <DeleteTargetField
                id={`${groupId}-shared-target`}
                value={draft.shared.targetVacancyId}
                targets={preview.moveTargets}
                disabled={disabled}
                onChange={(target) =>
                  onChange({ ...draft, shared: moveOf(target) })
                }
              />
            </div>
          )}
          {draft.shared.action === 'REJECT' && (
            <ReasonFields
              idPrefix={`${groupId}-shared`}
              choice={draft.shared}
              reasons={preview.rejectionReasons}
              label={t('reasonLabel')}
              disabled={disabled}
              refused={refused}
              onChange={(shared) => onChange({ ...draft, shared })}
            />
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start px-0 underline-offset-4 hover:bg-transparent hover:underline"
            aria-expanded={draft.custom}
            disabled={disabled}
            onClick={() => onChange({ ...draft, custom: !draft.custom })}
          >
            {draft.custom ? t('customizeHide') : t('customize')}
          </Button>
          {draft.custom && (
            <Overrides
              preview={preview}
              draft={draft}
              disabled={disabled}
              refused={refused}
              onChange={onChange}
            />
          )}
        </>
      )}
      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t('othersHeading')}</h3>
          <p className="text-muted-foreground-strong text-sm">
            {t('othersNote')}
          </p>
          <ul className="text-sm [overflow-wrap:anywhere]">
            {others.map((application) => (
              <li key={application.id}>{application.candidate.fullName}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
