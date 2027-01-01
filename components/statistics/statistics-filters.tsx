'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { STATISTICS_PERIODS } from '@/lib/statistics-filters';
import type { StatisticsOptions } from '@/lib/schemas/statistics';
import type { ApiFieldError } from '@/lib/api-client';

export function StatisticsFilters({
  initial,
  options,
  errors,
  busy,
  onApply,
}: {
  initial: Readonly<Record<string, string | string[]>>;
  options: StatisticsOptions | undefined;
  errors: readonly ApiFieldError[];
  busy: boolean;
  onApply: (input: Record<string, string>) => void;
}) {
  const t = useTranslations('statistics');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (errors.length)
      form.current
        ?.querySelector<HTMLInputElement>('[aria-invalid="true"]')
        ?.focus();
  }, [errors]);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(initial).flatMap(([key, value]) =>
        typeof value === 'string' ? [[key, value]] : [],
      ),
    ),
  );
  const period = draft.period ?? 'CURRENT_MONTH';
  const change = (key: string, value: string) =>
    setDraft((current) => {
      const next = { ...current, [key]: value };
      if (key === 'period' && value !== 'CUSTOM') {
        delete next.from;
        delete next.to;
      }
      if (key === 'verticalId') {
        delete next.positionId;
        delete next.teamLeadId;
        delete next.recruiterId;
      }
      return next;
    });
  const dateCode = (
    code: string,
  ):
    | 'after_end'
    | 'in_future'
    | 'too_long'
    | 'required'
    | 'too_early'
    | 'invalid' => {
    switch (code) {
      case 'after_end':
      case 'in_future':
      case 'too_long':
      case 'required':
      case 'too_early':
        return code;
      default:
        return 'invalid';
    }
  };
  const errorFor = (key: string) =>
    errors.find((error) => error.path === `query.${key}` || error.path === key);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy)
      onApply(
        Object.fromEntries(
          Object.entries(draft).filter(([, value]) => value !== ''),
        ),
      );
  };
  const groups: readonly {
    key: 'verticalId' | 'positionId' | 'teamLeadId' | 'recruiterId';
    items: { value: string; label: string }[];
  }[] = [
    {
      key: 'verticalId' as const,
      items:
        options?.verticals.map(({ id, name }) => ({
          value: id,
          label: name,
        })) ?? [],
    },
    {
      key: 'positionId' as const,
      items:
        options?.positions.map(({ id, name }) => ({
          value: id,
          label: name,
        })) ?? [],
    },
    {
      key: 'teamLeadId' as const,
      items:
        options?.teamLeads.map(({ id, fullName, isActive }) => ({
          value: id,
          label: isActive ? fullName : t('inactiveName', { name: fullName }),
        })) ?? [],
    },
    ...(options?.recruiters.length
      ? [
          {
            key: 'recruiterId' as const,
            items: options.recruiters.map(({ id, fullName, isActive }) => ({
              value: id,
              label: isActive
                ? fullName
                : t('inactiveName', { name: fullName }),
            })),
          },
        ]
      : []),
  ];
  return (
    <form
      ref={form}
      onSubmit={submit}
      className="mb-6 space-y-4"
      aria-label={t('filters')}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FilterSelectField
          id="statistics-period"
          label={t('period')}
          value={period}
          onChange={(value) => change('period', value)}
          options={STATISTICS_PERIODS.map((value) => ({
            value,
            label: t(`periods.${value}`),
          }))}
        />
        {period === 'CUSTOM' &&
          (['from', 'to'] as const).map((key) => {
            const error = errorFor(key);
            return (
              <div key={key} className="min-w-0 space-y-1">
                <Label htmlFor={`statistics-${key}`}>{t(key)}</Label>
                <Input
                  id={`statistics-${key}`}
                  type="date"
                  min="2020-01-01"
                  max="9999-12-31"
                  required
                  value={draft[key] ?? ''}
                  onChange={(event) => change(key, event.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={
                    error ? `statistics-${key}-error` : undefined
                  }
                />
                {error && (
                  <p
                    id={`statistics-${key}-error`}
                    className="text-error text-sm"
                  >
                    {t(`dateErrors.${dateCode(error.code)}`)}
                  </p>
                )}
              </div>
            );
          })}
      </div>
      <details className="rounded-lg border p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-medium">
          {t('filters')}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map(({ key, items }) => (
            <FilterSelectField
              key={key}
              id={`statistics-${key}`}
              label={t(`filterLabels.${key}`)}
              value={draft[key] ?? 'all'}
              onChange={(value) => change(key, value === 'all' ? '' : value)}
              options={[{ value: 'all', label: t('all') }, ...items]}
            />
          ))}
        </div>
      </details>
      {errors.some(
        (error) =>
          !['query.from', 'query.to', 'from', 'to'].includes(error.path),
      ) && (
        <p role="alert" className="text-error text-sm">
          {t('dateErrors.invalid')}
        </p>
      )}
      <Button type="submit" disabled={busy} className="min-h-11">
        {busy ? t('applying') : t('apply')}
      </Button>
    </form>
  );
}
