'use client';

import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RESCHEDULE_SLOTS_MAX } from '@/lib/interview-options';
import { kyivInputToIso } from '@/lib/kyiv-datetime';

export interface Slot {
  readonly key: string;
  readonly value: string;
  readonly left?: boolean;
}

export const emptySlot = (): Slot => ({ key: crypto.randomUUID(), value: '' });

export type SlotError = 'empty' | 'skipped' | 'past' | 'repeated';

export function slotErrors(
  slots: readonly Slot[],
  now: number,
): readonly (SlotError | null)[] {
  return slots.map(({ value }, index) => {
    const iso = kyivInputToIso(value);
    if (iso === null) return value === '' ? 'empty' : 'skipped';
    if (Date.parse(iso) <= now) return 'past';
    return slots.slice(0, index).some((earlier) => earlier.value === value)
      ? 'repeated'
      : null;
  });
}

export function SlotFields({
  id,
  slots,
  now,
  readOnly = false,
  onChange,
}: {
  id: string;
  slots: readonly Slot[];
  now: number;
  readOnly?: boolean;
  onChange: (slots: readonly Slot[]) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    inputs.current.get(focusNext.current)?.focus();
    focusNext.current = null;
  }, [slots]);
  const errors = slotErrors(slots, now);
  const text = {
    empty: t('slots.needTime'),
    skipped: t('error.timeSkipped'),
    past: t('error.timeInPast'),
    repeated: t('slots.repeated'),
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">{t('slots.legend')}</legend>
      <p className="text-muted-foreground text-sm">
        {t('start.scheduledHint')}
      </p>
      {slots.map((slot, index) => {
        const error = errors[index];
        const shown =
          error && (error !== 'empty' || slot.left) ? text[error] : undefined;
        return (
          <div key={slot.key} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <FormField
                id={`${id}-${slot.key}`}
                label={t('slots.option', { n: index + 1 })}
                error={shown}
              >
                {(control) => (
                  <Input
                    {...control}
                    ref={(element) => {
                      if (element) inputs.current.set(slot.key, element);
                      else inputs.current.delete(slot.key);
                    }}
                    type="datetime-local"
                    value={slot.value}
                    readOnly={readOnly}
                    aria-readonly={readOnly || undefined}
                    className="h-12 text-base md:h-10 md:text-sm"
                    onBlur={() => {
                      if (!slot.left)
                        onChange(
                          slots.map((item) =>
                            item.key === slot.key
                              ? { ...item, left: true }
                              : item,
                          ),
                        );
                    }}
                    onChange={(event) =>
                      onChange(
                        slots.map((item) =>
                          item.key === slot.key
                            ? { ...item, value: event.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                )}
              </FormField>
            </div>
            {index > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="mt-6 size-11 shrink-0"
                aria-label={t('slots.remove', { n: index + 1 })}
                aria-disabled={readOnly || undefined}
                onClick={() => {
                  if (readOnly) return;
                  focusNext.current = slots[index - 1]!.key;
                  onChange(slots.filter((item) => item.key !== slot.key));
                }}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            )}
          </div>
        );
      })}
      {slots.length < RESCHEDULE_SLOTS_MAX && (
        <Button
          type="button"
          variant="outline"
          className="h-11 self-start"
          aria-disabled={readOnly || undefined}
          onClick={() => {
            if (readOnly) return;
            const slot = emptySlot();
            focusNext.current = slot.key;
            onChange([...slots, slot]);
          }}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('slots.add')}
        </Button>
      )}
    </fieldset>
  );
}
