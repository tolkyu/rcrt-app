'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, apiRequest } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import {
  changedPlaceFields,
  createPlaceBody,
  PLACE_FIELD_MAX,
  PLACE_FIELDS,
  placeFieldLength,
  placeProblem,
  placeProblems,
  placeValues,
  rebasePlaceValues,
  type PlaceField,
  type PlaceProblems,
} from '@/lib/polygraph-place-form';
import type { PolygraphLocation } from '@/lib/schemas/polygraph-location';
import { toast } from '@/lib/toast';
import {
  fetchFreshPlace,
  isOutcomeUnknown,
  loadPlaceSchema,
  refreshPlaces,
  storePlace,
} from './polygraph-place-write';

type Banner = 'conflict' | 'failed' | 'unconfirmed' | 'rateLimited' | 'mfa';

interface SaveInput {
  readonly path: string;
  readonly method: 'POST' | 'PATCH';
  readonly body: object;
  readonly key: string;
}

export function PolygraphPlaceDialog({
  target,
  onClose,
  onCloseAutoFocus,
}: {
  target: PolygraphLocation | null;
  onClose: (focusKey?: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('settings.polygraphPlaces');
  const tCommon = useTranslations('settings.common');
  const tSettings = useTranslations('settings');
  const tClose = useTranslations('common');
  const queryClient = useQueryClient();
  const [base, setBase] = useState(target);
  const [values, setValues] = useState(() => placeValues(target));
  const [problems, setProblems] = useState<PlaceProblems>({});
  const [banner, setBanner] = useState<Banner | null>(null);
  const [keys] = useState(() => createAttemptKeys());
  const lock = useRef(false);
  const mounted = useRef(true);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const focusField = (field: PlaceField) =>
    form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();

  const fail = async (error: unknown) => {
    const code = error instanceof ApiError ? error.code : null;
    if (code === 'LOCATION_NAME_TAKEN') {
      setProblems({ name: 'duplicate' });
      void refreshPlaces(queryClient);
      return focusField('name');
    }
    if (code === 'STALE_STATE' && base) {
      const fresh = await fetchFreshPlace(queryClient, base.id);
      if (fresh && mounted.current) {
        setValues((current) =>
          rebasePlaceValues(placeValues(base), current, placeValues(fresh)),
        );
        setBase(fresh);
      }
      return setBanner(fresh ? 'conflict' : 'failed');
    }
    if (code === 'MFA_REQUIRED') return setBanner('mfa');
    if (isOutcomeUnknown(error)) {
      void refreshPlaces(queryClient);
      return setBanner('unconfirmed');
    }
    setBanner(code === 'RATE_LIMITED' ? 'rateLimited' : 'failed');
  };

  const save = useMutation({
    mutationFn: ({ path, method, body, key }: SaveInput) =>
      apiRequest(path, {
        method,
        body,
        headers: { 'Idempotency-Key': key },
        schema: loadPlaceSchema,
      }),
    onSuccess: (saved) => {
      storePlace(queryClient, saved);
      void refreshPlaces(queryClient);
      if (!mounted.current) return;
      toast.success(
        t(base ? 'toast.saved' : 'toast.created', { name: saved.name }),
      );
      onClose(`edit:${saved.id}`);
    },
    onError: async (error) => {
      await fail(error);
      lock.current = false;
    },
  });

  const changes = base ? changedPlaceFields(placeValues(base), values) : null;
  const unchanged = changes !== null && Object.keys(changes).length === 0;
  const pending = save.isPending;
  const initial = placeValues(base);
  const dirty = PLACE_FIELDS.some((field) => values[field] !== initial[field]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current || unchanged) return;
    setBanner(null);
    const found = placeProblems(values);
    setProblems(found);
    const first = PLACE_FIELDS.find((field) => found[field]);
    if (first) return focusField(first);
    lock.current = true;
    const body = base
      ? { expectedVersion: base.version, ...changes }
      : createPlaceBody(values);
    save.mutate({
      path: base
        ? `/settings/polygraph-locations/${base.id}`
        : '/settings/polygraph-locations',
      method: base ? 'PATCH' : 'POST',
      body,
      key: keys.keyFor(body),
    });
  };

  const change = (field: PlaceField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    if (problems[field])
      setProblems((current) => ({
        ...current,
        [field]: placeProblem(field, value) ?? undefined,
      }));
  };

  const errorText = (field: PlaceField) => {
    const problem = problems[field];
    if (!problem) return undefined;
    if (problem === 'tooLong')
      return t('dialog.errors.tooLong', { max: PLACE_FIELD_MAX[field] });
    if (problem === 'required')
      return field === 'directions'
        ? undefined
        : t(`dialog.errors.${field}Required`);
    return t(`dialog.errors.${problem}`);
  };

  const bannerText = {
    conflict: tCommon('conflict'),
    failed: tCommon('saveFailed'),
    unconfirmed: t('unconfirmed'),
    rateLimited: t('rateLimited'),
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent
        size="md"
        closeLabel={tClose('close')}
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        onInteractOutside={(event) => {
          if (dirty) event.preventDefault();
        }}
      >
        <DialogTitle>
          {t(target ? 'dialog.editTitle' : 'dialog.createTitle')}
        </DialogTitle>
        <form
          ref={form}
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4"
        >
          {PLACE_FIELDS.map((field) => (
            <FormField
              key={field}
              id={`polygraph-place-${field}`}
              label={t(`columns.${field}`)}
              required={field !== 'directions'}
              error={errorText(field)}
              counter={{
                count: placeFieldLength(field, values[field]),
                max: PLACE_FIELD_MAX[field],
              }}
            >
              {(control) => {
                const props = {
                  ...control,
                  name: field,
                  value: values[field],
                  autoComplete: 'off',
                  readOnly: pending,
                };
                return field === 'directions' ? (
                  <Textarea
                    {...props}
                    onChange={(event) => change(field, event.target.value)}
                  />
                ) : (
                  <Input
                    {...props}
                    onChange={(event) => change(field, event.target.value)}
                  />
                );
              }}
            </FormField>
          ))}
          {banner === 'mfa' && (
            <MfaRequiredAlert
              message={tSettings('mfaRequired')}
              next="/settings/polygraph-places"
            />
          )}
          {banner && banner !== 'mfa' && (
            <div
              role="alert"
              className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3 text-sm"
            >
              <TriangleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {bannerText[banner]}
            </div>
          )}
          {unchanged && (
            <p className="text-muted-foreground text-sm">
              {t('dialog.unchanged')}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end [&>button]:h-12 sm:[&>button]:h-10">
            <Button
              type="button"
              variant="outline"
              onClick={() => onClose()}
              disabled={pending}
            >
              {tCommon('cancel')}
            </Button>
            <Button type="submit" disabled={unchanged} aria-disabled={pending}>
              {pending
                ? tCommon('saving')
                : t(target ? 'dialog.editSubmit' : 'dialog.createSubmit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
