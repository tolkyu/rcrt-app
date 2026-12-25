'use client';

import { TriangleAlert } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { DATE_ONLY } from '@/lib/format';
import type { PendingWarnings } from '@/lib/routing-warning-errors';

export function RoutingWarnings({
  id,
  warnings,
}: {
  id: string;
  warnings: PendingWarnings;
}) {
  const t = useTranslations('applications.routing');
  const format = useFormatter();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.scrollIntoView?.({ block: 'nearest' });
  }, [warnings]);
  return (
    <div
      ref={strip}
      id={id}
      role="alert"
      className="bg-warning-subtle text-warning-text flex w-full items-start gap-2 rounded-lg p-3 text-sm"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <ul className="min-w-0 break-words">
        {warnings.codes.map((code) => (
          <li key={code}>
            {code === 'ACTIVE_IN_OTHER_GROUP'
              ? t('activeElsewhere')
              : t('rejectedRecently', {
                  date: warnings.rejectedOn
                    ? format.dateTime(new Date(warnings.rejectedOn), {
                        ...DATE_ONLY,
                        timeZone: 'UTC',
                      })
                    : '',
                })}
          </li>
        ))}
      </ul>
    </div>
  );
}
