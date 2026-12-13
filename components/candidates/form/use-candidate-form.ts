'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import {
  CANDIDATE_FORM_FIELDS,
  candidateFieldId,
  isEmptyDocument,
  type CandidateFormErrors,
  type CandidateFormField,
  type CandidateFormValues,
  type CandidateSummaryState,
} from '@/lib/candidate-form';
import { loadCandidateSend } from '@/lib/candidate-form-load';
import type { EditorDocumentResult } from '@/lib/rich-text-editor-document';
import type { RichTextDoc } from '@/lib/schemas/rich-text';

export interface CandidateInvalid {
  readonly attempt: number;
  readonly fields: readonly CandidateFormField[];
}

const toFieldErrors = (
  errors: CandidateFormErrors,
): FieldErrors<CandidateFormValues> =>
  Object.fromEntries(
    Object.entries(errors)
      .filter(([field]) => field !== 'summary')
      .map(([field, message]) => [field, { type: 'validate', message }]),
  );

export function useCandidateForm({
  defaultValues,
  initialSummary,
  sourcer,
}: {
  defaultValues: CandidateFormValues;
  initialSummary: RichTextDoc | null;
  sourcer: boolean;
}) {
  const [summaryState, setSummaryState] = useState<CandidateSummaryState>({
    document: initialSummary,
    invalid: false,
  });
  const summaryRef = useRef(summaryState);
  const [summaryError, setSummaryError] = useState<'summaryInvalid'>();
  const [invalid, setInvalid] = useState<CandidateInvalid>({
    attempt: 0,
    fields: [],
  });
  const lock = useSubmissionLock();

  const resolver: Resolver<CandidateFormValues> = async (values) => {
    try {
      const loaded = await loadCandidateSend();
      const parsed = loaded.parseCandidateForm(values, summaryRef.current, {
        sourcer,
        now: new Date(),
      });
      return parsed.ok
        ? { values, errors: {} }
        : { values: {}, errors: toFieldErrors(parsed.errors) };
    } catch {
      return { values, errors: {} };
    }
  };
  const form = useForm<CandidateFormValues>({
    resolver,
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues,
  });

  useEffect(() => {
    loadCandidateSend().catch(() => undefined);
  }, []);

  const clearSummaryList = useCallback(
    () =>
      setInvalid((current) =>
        current.fields.length === 0 ? current : { ...current, fields: [] },
      ),
    [],
  );

  const showErrors = (errors: CandidateFormErrors) => {
    const fields = CANDIDATE_FORM_FIELDS.filter((field) => errors[field]);
    form.clearErrors();
    for (const field of fields)
      if (field !== 'summary')
        form.setError(field, { type: 'server', message: errors[field] });
    setSummaryError(errors.summary ? 'summaryInvalid' : undefined);
    setInvalid((current) => ({ attempt: current.attempt + 1, fields }));
    const [first] = fields;
    if (first) document.getElementById(candidateFieldId(first))?.focus();
  };

  const onSummaryChange = (result: EditorDocumentResult) => {
    summaryRef.current =
      result.kind === 'valid'
        ? {
            document: isEmptyDocument(result.document) ? null : result.document,
            invalid: false,
          }
        : { document: summaryRef.current.document, invalid: true };
    setSummaryState(summaryRef.current);
    setSummaryError(undefined);
  };

  const summaryDirty =
    summaryState.invalid ||
    JSON.stringify(summaryState.document) !== JSON.stringify(initialSummary);

  const resetSummary = (next: RichTextDoc | null) => {
    summaryRef.current = { document: next, invalid: false };
    setSummaryState(summaryRef.current);
    setSummaryError(undefined);
  };

  return {
    form,
    sourcer,
    lock,
    summaryRef: summaryRef as RefObject<CandidateSummaryState>,
    summaryDirty,
    summaryError,
    onSummaryChange,
    resetSummary,
    invalid,
    showErrors,
    clearSummaryList,
  };
}

export type CandidateFormHandle = ReturnType<typeof useCandidateForm>;

export function candidateKeyDown(submit: () => void) {
  return (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      submit();
      return;
    }
    if (event.target instanceof HTMLInputElement) event.preventDefault();
  };
}
