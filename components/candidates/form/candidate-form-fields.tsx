'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { RichTextEditor } from '@/components/rich-text/rich-text-editor';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { FormGroup } from '@/components/ui/form-group';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  candidateFieldId,
  type CandidateFormField,
  type CandidateFormValues,
} from '@/lib/candidate-form';
import {
  CANDIDATE_FULL_NAME_MAX,
  CANDIDATE_FULL_NAME_MIN,
  CANDIDATE_PORTFOLIO_MAX,
  CANDIDATE_SOURCE_CHANNELS,
  CANDIDATE_TAGS_MAX,
  CANDIDATE_TAG_MAX,
  CANDIDATE_TEXT_MAX,
  CONSENT_DATE_MIN,
} from '@/lib/candidate-options';
import { kyivDate } from '@/lib/kyiv-date';
import type { RichTextDoc } from '@/lib/schemas/rich-text';
import { VACANCY_SALARY_CURRENCIES } from '@/lib/vacancy-options';
import type { CandidateFormHandle } from './use-candidate-form';

type TextField = Exclude<CandidateFormField, 'summary'>;

export function useCandidateFieldError() {
  const t = useTranslations('candidates.form.errors');
  return (code: string | undefined) =>
    code
      ? t(code as Parameters<typeof t>[0], {
          max: CANDIDATE_TAGS_MAX,
          tagMax: CANDIDATE_TAG_MAX,
          links: CANDIDATE_PORTFOLIO_MAX,
          nameMin: CANDIDATE_FULL_NAME_MIN,
          nameMax: CANDIDATE_FULL_NAME_MAX,
          textMax: CANDIDATE_TEXT_MAX,
        })
      : undefined;
}

export function CandidateFormFields({
  handle,
  pending,
  initialSummary,
  summaryKey = 0,
  identity,
}: {
  handle: CandidateFormHandle;
  pending: boolean;
  initialSummary: RichTextDoc | null;
  summaryKey?: number;
  identity: ReactNode;
}) {
  const t = useTranslations('candidates.form');
  const tSources = useTranslations('candidates.sources');
  const errorText = useCandidateFieldError();
  const {
    register,
    control,
    formState: { errors },
  } = handle.form;
  const consent = useWatch({ control, name: 'consent' });
  const [today] = useState(() => kyivDate(new Date()));

  const text = (
    name: TextField,
    label: string,
    options: {
      required?: boolean;
      hint?: string;
      inputMode?: 'email' | 'tel' | 'url' | 'decimal';
      autoComplete?: string;
    } = {},
  ) => (
    <FormField
      id={candidateFieldId(name)}
      label={label}
      required={options.required}
      hint={options.hint}
      error={errorText(errors[name as keyof CandidateFormValues]?.message)}
    >
      {(field) => (
        <Input
          {...field}
          {...register(name as keyof CandidateFormValues)}
          inputMode={options.inputMode}
          autoComplete={options.autoComplete ?? 'off'}
          disabled={pending}
        />
      )}
    </FormField>
  );

  return (
    <>
      <FormGroup id="candidate-group-main" title={t('groups.main')}>
        {identity}
        {text('fullName', t('fullName'), { required: true })}
        <div className="grid items-start gap-6 md:grid-cols-2">
          <FormField
            id={candidateFieldId('sourceChannel')}
            label={t('source')}
            error={errorText(errors.sourceChannel?.message)}
          >
            {(field) => (
              <Controller
                control={control}
                name="sourceChannel"
                render={({ field: { value, onChange, onBlur } }) => (
                  <Select
                    {...field}
                    value={value}
                    onValueChange={onChange}
                    onBlur={onBlur}
                    disabled={pending}
                    options={[
                      { value: '', label: t('notSet') },
                      ...CANDIDATE_SOURCE_CHANNELS.map((channel) => ({
                        value: channel,
                        label: tSources(channel),
                      })),
                    ]}
                  />
                )}
              />
            )}
          </FormField>
          {text('tags', t('tags'), {
            hint: t('tagsHint', {
              max: CANDIDATE_TAGS_MAX,
              tagMax: CANDIDATE_TAG_MAX,
            }),
          })}
        </div>
      </FormGroup>
      <FormGroup id="candidate-group-contacts" title={t('groups.contacts')}>
        <div className="grid items-start gap-6 md:grid-cols-2">
          {text('email', t('email'), { inputMode: 'email' })}
          {text('phone', t('phone'), { inputMode: 'tel' })}
          {text('telegram', t('telegram'), { hint: t('telegramHint') })}
          {text('linkedinUrl', t('linkedin'), {
            inputMode: 'url',
            hint: t('linkedinHint'),
          })}
        </div>
        <FormField
          id={candidateFieldId('portfolio')}
          label={t('portfolio')}
          hint={t('portfolioHint', { links: CANDIDATE_PORTFOLIO_MAX })}
          error={errorText(errors.portfolio?.message)}
        >
          {(field) => (
            <Textarea
              {...field}
              {...register('portfolio')}
              inputMode="url"
              disabled={pending}
            />
          )}
        </FormField>
      </FormGroup>
      <FormGroup id="candidate-group-work" title={t('groups.work')}>
        <div className="grid items-start gap-6 md:grid-cols-2">
          {text('currentCompany', t('currentCompany'))}
          {text('currentTitle', t('currentTitle'))}
        </div>
        {text('location', t('location'))}
        <div className="grid items-start gap-6 md:grid-cols-2">
          {text('salaryAmount', t('expectedSalary'), { inputMode: 'decimal' })}
          <FormField
            id={candidateFieldId('salaryCurrency')}
            label={t('currency')}
            error={errorText(errors.salaryCurrency?.message)}
          >
            {(field) => (
              <Controller
                control={control}
                name="salaryCurrency"
                render={({ field: { value, onChange, onBlur } }) => (
                  <Select
                    {...field}
                    value={value}
                    onValueChange={onChange}
                    onBlur={onBlur}
                    disabled={pending}
                    options={currencyOptions(value)}
                  />
                )}
              />
            )}
          </FormField>
        </div>
      </FormGroup>
      <FormGroup id="candidate-group-summary" title={t('groups.summary')}>
        <FormField
          id={candidateFieldId('summary')}
          layout="group"
          label={t('summary')}
          error={errorText(handle.summaryError)}
        >
          {(field) => (
            <RichTextEditor
              {...field}
              initialDocument={initialSummary}
              resetKey={String(summaryKey)}
              fieldLabel={t('summary')}
              disabled={pending}
              onChange={handle.onSummaryChange}
              onReadyChange={() => undefined}
            />
          )}
        </FormField>
      </FormGroup>
      <FormGroup id="candidate-group-consent" title={t('groups.consent')}>
        <FormField id="candidate-consent" layout="inline" label={t('consent')}>
          {(field) => (
            <Controller
              control={control}
              name="consent"
              render={({ field: { value, onChange } }) => (
                <Checkbox
                  {...field}
                  checked={value}
                  disabled={pending}
                  onCheckedChange={(checked) => {
                    onChange(checked);
                    if (checked && !handle.form.getValues('consentGivenOn'))
                      handle.form.setValue('consentGivenOn', today, {
                        shouldDirty: true,
                      });
                    if (!checked) handle.form.clearErrors('consentGivenOn');
                  }}
                />
              )}
            />
          )}
        </FormField>
        {consent && (
          <FormField
            id={candidateFieldId('consentGivenOn')}
            label={t('consentDate')}
            required
            error={errorText(errors.consentGivenOn?.message)}
          >
            {(field) => (
              <Input
                {...field}
                {...register('consentGivenOn')}
                type="date"
                min={CONSENT_DATE_MIN}
                max={today}
                disabled={pending}
              />
            )}
          </FormField>
        )}
      </FormGroup>
    </>
  );
}

function currencyOptions(current: string) {
  const known: readonly string[] = VACANCY_SALARY_CURRENCIES;
  return (known.includes(current) ? known : [...known, current]).map(
    (code) => ({
      value: code,
      label: code,
    }),
  );
}
