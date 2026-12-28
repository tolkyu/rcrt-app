'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, FileText, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  RichTextEditor,
  type RichTextAvailability,
  type RichTextEditorHandle,
} from '@/components/rich-text/rich-text-editor';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { FormPageFooter } from '@/components/ui/form-page-frame';
import { Input } from '@/components/ui/input';
import { LeaveQuestion } from '@/components/ui/leave-question';
import { useLeaveGuard } from '@/components/ui/use-leave-guard';
import { ApiError, apiRequest } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import { OFFER_TEMPLATE_LINE_MAX } from '@/lib/offer-options';
import {
  OFFER_TEMPLATE_MAX_FIELDS,
  usesOfferField,
} from '@/lib/offer-template';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '@/lib/offer-template-default';
import {
  OFFER_TEMPLATE_FORM_FIELDS,
  offerBodyProblem,
  offerCompanyProblem,
  offerLineProblem,
  offerTemplateProblems,
  serverTemplateProblems,
  type OfferTemplateFormField,
  type OfferTemplateProblem,
  type OfferTemplateProblems,
} from '@/lib/offer-template-form';
import { openOfferTemplatePreview } from '@/lib/offer-template-preview';
import { queryKeys } from '@/lib/query-keys';
import type { EditorDocumentResult } from '@/lib/rich-text-editor-document';
import type {
  OfferTemplate,
  SaveOfferTemplateInput,
} from '@/lib/schemas/offer-template';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { useStickyFooter } from '@/lib/use-sticky-bar';
import { OfferFieldSlot } from './offer-field-slot';

type Banner =
  | 'conflict'
  | 'failed'
  | 'rateLimited'
  | 'mfa'
  | 'previewFailed'
  | 'previewLimited'
  | 'missing';

const IDS = {
  body: 'offer-template-body',
  companyName: 'offer-template-company',
  signerTitle: 'offer-template-signer',
} as const satisfies Record<OfferTemplateFormField, string>;

const loadTemplateSchema = async () =>
  (await import('@/lib/schemas/offer-template')).offerTemplateSchema;

export function OfferTemplateForm({ data }: { data: OfferTemplate | null }) {
  const t = useTranslations('settings.offerTemplate');
  const tSettings = useTranslations('settings');
  const tCommon = useTranslations('settings.common');
  const tShared = useTranslations('common');
  const tRequired = useTranslations('candidates.form.errors');
  const tContent = useTranslations('vacancies.contentEdit');
  const tLimit = useTranslations('applications.errors');
  const queryClient = useQueryClient();
  const [base, setBase] = useState(data);
  const [body, setBody] = useState<EditorDocumentResult | null>(null);
  const [companyName, setCompanyName] = useState(data?.companyName ?? '');
  const [signerTitle, setSignerTitle] = useState(
    data?.signerTitle ?? DEFAULT_OFFER_SIGNER_TITLE,
  );
  const [problems, setProblems] = useState<OfferTemplateProblems>({});
  const [banner, setBanner] = useState<Banner | null>(null);
  const [editor, setEditor] = useState<RichTextAvailability>('loading');
  const [previewing, setPreviewing] = useState(false);
  const previewHintId = useId();
  const [keys] = useState(() => createAttemptKeys());
  const lock = useRef(false);
  const previewLock = useRef(false);
  const mounted = useRef(true);
  const editorRef = useRef<RichTextEditorHandle>(null);
  const focusNext = useRef<OfferTemplateFormField | null>(null);
  const stickyFooter = useStickyFooter();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const baseBody = base?.body ?? DEFAULT_OFFER_BODY;
  const baseSigner = base?.signerTitle ?? DEFAULT_OFFER_SIGNER_TITLE;
  const currentBody: EditorDocumentResult = body ?? {
    kind: 'valid',
    document: baseBody,
  };
  const bodyDirty =
    body !== null &&
    (body.kind === 'invalid' ||
      JSON.stringify(body.document) !== JSON.stringify(baseBody));
  const dirty =
    bodyDirty ||
    companyName !== (base?.companyName ?? '') ||
    signerTitle !== baseSigner;

  const adopt = (next: OfferTemplate | null) => {
    setBase(next);
    setBody(null);
    setCompanyName(next?.companyName ?? '');
    setSignerTitle(next?.signerTitle ?? DEFAULT_OFFER_SIGNER_TITLE);
    setProblems({});
  };

  const showProblems = (found: OfferTemplateProblems) => {
    setProblems(found);
    focusNext.current =
      OFFER_TEMPLATE_FORM_FIELDS.find((field) => found[field]) ?? null;
  };

  const save = useMutation({
    mutationFn: ({
      input,
      key,
    }: {
      input: SaveOfferTemplateInput;
      key: string;
    }) =>
      apiRequest('/settings/offer-template', {
        method: 'PUT',
        body: input,
        headers: { 'Idempotency-Key': key },
        schema: loadTemplateSchema,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.settingsOfferTemplate(), saved);
      lock.current = false;
      if (!mounted.current) return;
      adopt(saved);
      toast.success(tContent('saved'));
    },
    onError: (error) => {
      lock.current = false;
      const code = error instanceof ApiError ? error.code : null;
      const fields =
        error instanceof ApiError
          ? serverTemplateProblems(error.fieldErrors)
          : {};
      if (Object.keys(fields).length) return showProblems(fields);
      if (code === 'OFFER_TEMPLATE_CHANGED') return setBanner('conflict');
      if (code === 'MFA_REQUIRED') return setBanner('mfa');
      setBanner(code === 'RATE_LIMITED' ? 'rateLimited' : 'failed');
    },
  });
  const pending = save.isPending;
  const conflict = banner === 'conflict';

  if (
    (data?.version ?? 0) > (base?.version ?? 0) &&
    !dirty &&
    !pending &&
    !conflict
  )
    adopt(data);

  const guard = useLeaveGuard(dirty);

  useEffect(() => {
    const field = focusNext.current;
    if (!field || pending) return;
    focusNext.current = null;
    if (field === 'body') editorRef.current?.focus();
    else document.getElementById(IDS[field])?.focus();
  }, [problems, pending]);

  const unchanged = base !== null && !dirty;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current || unchanged || conflict) return;
    setBanner(null);
    const found = offerTemplateProblems({
      body: currentBody,
      companyName,
      signerTitle,
    });
    showProblems(found);
    if (currentBody.kind !== 'valid' || Object.keys(found).length) return;
    lock.current = true;
    const input = {
      expectedVersion: base?.version ?? 0,
      body: currentBody.document,
      companyName,
      signerTitle,
    };
    save.mutate({ input, key: keys.keyFor(input) });
  };

  const shortcut = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.requestSubmit();
  };

  const preview = async () => {
    if (previewLock.current) return;
    previewLock.current = true;
    setPreviewing(true);
    setBanner((current) => (current === 'conflict' ? current : null));
    try {
      await openOfferTemplatePreview();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const failure: Banner =
        code === 'MFA_REQUIRED'
          ? 'mfa'
          : code === 'RATE_LIMITED'
            ? 'previewLimited'
            : code === 'OFFER_TEMPLATE_MISSING'
              ? 'missing'
              : 'previewFailed';
      if (mounted.current)
        setBanner((current) => (current === 'conflict' ? current : failure));
    } finally {
      previewLock.current = false;
      if (mounted.current) setPreviewing(false);
    }
  };

  const errorText = (problem: OfferTemplateProblem | undefined) => {
    switch (problem) {
      case undefined:
        return undefined;
      case 'required':
        return tRequired('required');
      case 'tooLong':
        return tRequired('tooLong', { textMax: OFFER_TEMPLATE_LINE_MAX });
      case 'invalidChars':
        return tShared('invalidChars');
      case 'unknownField':
        return t('errors.unknownField');
      case 'tooManyFields':
        return t('errors.tooManyFields', { max: OFFER_TEMPLATE_MAX_FIELDS });
      case 'bodyTooLarge':
        return tContent('errors.too_large');
      case 'invalidLink':
        return tContent('errors.invalid_link');
      case 'invalid':
        return tContent('errors.invalid');
    }
  };

  const recheck = (
    field: OfferTemplateFormField,
    problem: OfferTemplateProblem | null,
  ) => {
    if (problems[field])
      setProblems((current) => ({
        ...current,
        [field]: problem ?? undefined,
      }));
  };

  const bannerText = (value: Exclude<Banner, 'mfa'>) =>
    ({
      conflict: t('conflict'),
      failed: tCommon('saveFailed'),
      rateLimited: tLimit('rateLimited'),
      previewFailed: t('previewFailed'),
      previewLimited: tLimit('rateLimited'),
      missing: t('empty'),
    })[value];

  const lines = [
    ['companyName', companyName, setCompanyName],
    ['signerTitle', signerTitle, setSignerTitle],
  ] as const;

  return (
    <>
      {base === null && (
        <p className="border-border text-muted-foreground mb-6 flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm">
          <FileText className="text-brand size-5 shrink-0" aria-hidden="true" />
          {t('empty')}
        </p>
      )}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- only keys that bubble up from the form's own fields arrive here */}
      <form
        noValidate
        aria-label={t('title')}
        onSubmit={submit}
        onKeyDown={shortcut}
        className="flex flex-col gap-4"
      >
        <div className="flex justify-end">
          <OfferFieldSlot
            disabled={editor !== 'available' || pending}
            onInsert={(token) => editorRef.current?.insertText(token)}
          />
        </div>
        <FormField
          id={IDS.body}
          layout="group"
          label={t('title')}
          required
          error={errorText(problems.body)}
        >
          {(control) => (
            <RichTextEditor
              {...control}
              ref={editorRef}
              initialDocument={baseBody}
              resetKey={String(base?.version ?? 0)}
              fieldLabel={t('title')}
              disabled={pending}
              onChange={(result) => {
                setBody(result);
                recheck('body', offerBodyProblem(result));
                recheck(
                  'companyName',
                  offerCompanyProblem(companyName, result),
                );
              }}
              onReadyChange={() => {}}
              onAvailabilityChange={setEditor}
            />
          )}
        </FormField>
        {lines.map(([field, value, set]) => (
          <FormField
            key={field}
            id={IDS[field]}
            label={t(field)}
            required={
              field === 'signerTitle' ||
              (currentBody.kind === 'valid' &&
                usesOfferField(currentBody.document, 'companyName'))
            }
            error={errorText(problems[field])}
            counter={{
              count: serverTextLength(value),
              max: OFFER_TEMPLATE_LINE_MAX,
            }}
          >
            {(control) => (
              <Input
                {...control}
                value={value}
                autoComplete="off"
                readOnly={pending}
                className="h-11 md:h-10"
                onChange={(event) => {
                  set(event.target.value);
                  recheck(
                    field,
                    field === 'companyName'
                      ? offerCompanyProblem(event.target.value, currentBody)
                      : offerLineProblem(event.target.value),
                  );
                }}
              />
            )}
          </FormField>
        ))}
        <FormPageFooter stickyRef={stickyFooter}>
          {banner === 'mfa' && (
            <div className="flex-[1_0_100%]!">
              <MfaRequiredAlert
                message={tSettings('mfaRequired')}
                next="/settings/offer-template"
              />
            </div>
          )}
          {banner && banner !== 'mfa' && (
            <div
              role="alert"
              className="bg-warning-subtle text-warning-text flex flex-[1_0_100%]! items-start gap-2 rounded-lg p-3 text-sm"
            >
              <TriangleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {bannerText(banner)}
            </div>
          )}
          {base !== null && (
            <p
              id={previewHintId}
              className="text-muted-foreground flex-[1_0_100%]! text-sm"
            >
              {t('previewHint')}
            </p>
          )}
          {base !== null && (
            <Button
              type="button"
              variant="outline"
              className="h-11 md:h-10"
              aria-disabled={previewing || undefined}
              aria-busy={previewing || undefined}
              aria-describedby={previewHintId}
              onClick={() => void preview()}
            >
              <Eye aria-hidden="true" />
              {t('preview')}
            </Button>
          )}
          <Button
            type="submit"
            className="h-11 md:h-10"
            disabled={unchanged}
            aria-disabled={pending || conflict || undefined}
          >
            {pending ? tCommon('saving') : t('save')}
          </Button>
        </FormPageFooter>
      </form>
      {guard.asking && (
        <LeaveQuestion onStay={guard.stay} onLeave={guard.confirm} />
      )}
    </>
  );
}
