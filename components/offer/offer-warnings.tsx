'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { OfferView } from '@/lib/schemas/offer-read';

export function OfferWarnings({
  warnings,
}: {
  warnings: OfferView['warnings'];
}) {
  const t = useTranslations('applications.offer.warnings');
  return warnings.map((warning) => (
    <p
      key={warning}
      role="note"
      className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3 text-sm"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {t(warning)}
    </p>
  ));
}
