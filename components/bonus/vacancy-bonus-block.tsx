'use client';

import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, useRef, useState } from 'react';
import { SectionError } from '@/components/states/section-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { Skeleton } from '@/components/ui/skeleton';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import { ApiError } from '@/lib/api-client';
import { mayChangeVacancyBonus, type BonusViewer } from '@/lib/bonus-access';
import { formatBonusDollars } from '@/lib/bonus-amount';
import { vacancyBonusQuery } from '@/lib/queries/bonus';
import type { VacancyBonus } from '@/lib/schemas/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { isoDay } from './bonus-day';
import { BonusDecisionHost } from './bonus-decision-host';
import { BonusPending } from './bonus-pending';
import { useBonusDecision } from './use-bonus-decision';
import { useBonusTerms } from './use-bonus-terms';

const VacancyBonusDialog = lazy(() =>
  import('./vacancy-bonus-dialog').then((module) => ({
    default: module.VacancyBonusDialog,
  })),
);

const HEADING_ID = 'vacancy-bonus';

function BonusLine({ bonus }: { bonus: VacancyBonus }) {
  const t = useTranslations('bonus');
  const { terms, source } = bonus;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium tabular-nums">
        {terms
          ? t('value', {
              amount: formatBonusDollars(terms.amountMinor),
              scheme: t(`schemeShort.${terms.scheme}`),
            })
          : t('none')}
      </span>
      {terms && source === 'VACANCY' && (
        <Badge tone="brand">{t('vacancy.own')}</Badge>
      )}
    </p>
  );
}

export function VacancyBonusBlock({
  vacancy,
  viewer,
}: {
  vacancy: VacancyDetail;
  viewer: BonusViewer;
}) {
  const t = useTranslations('bonus');
  const tEdit = useTranslations('settings.polygraphPlaces');
  const [open, setOpen] = useState(false);
  const withdrawal = useBonusDecision(() =>
    (buttonRef.current ?? headingRef.current)?.focus(),
  );
  const { proposed } = useBonusTerms();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const positionId = vacancy.position?.id ?? null;
  const query = useQuery(vacancyBonusQuery(vacancy.id, positionId));
  const canChange = mayChangeVacancyBonus(viewer);
  const bonus = query.data;
  const lost = query.error instanceof ApiError && query.error.status === 404;

  if (lost) return null;
  const proposes = !canChange && bonus?.editing !== undefined;
  const pending = bonus?.pendingChange;
  if (!bonus && !canChange && !query.isError) return null;
  if (bonus && !bonus.terms && !canChange && !proposes && !pending) return null;

  const limit = bonus?.nextChangeFrom
    ? t('limit', { date: isoDay(bonus.nextChangeFrom) })
    : null;
  const editable =
    (canChange || (proposes && pending === null)) &&
    bonus?.editing !== undefined &&
    (vacancy.status === 'OPEN' || vacancy.status === 'ON_HOLD');
  const blocked = bonus?.editing?.correction ? null : limit;
  const button = (
    <Button
      ref={buttonRef}
      variant="outline"
      className="h-11"
      aria-label={tEdit('actionLabel', {
        action: canChange ? tEdit('edit') : t('request.propose'),
        name: t('vacancy.title'),
      })}
      onClick={() => setOpen(true)}
    >
      {canChange && <Pencil aria-hidden="true" />}
      {canChange ? tEdit('edit') : t('request.propose')}
    </Button>
  );

  return (
    <section aria-labelledby={HEADING_ID} className="flex flex-col gap-2">
      <h2
        ref={headingRef}
        id={HEADING_ID}
        tabIndex={-1}
        className="text-sm font-semibold focus:outline-none"
      >
        {t('vacancy.title')}
      </h2>
      {bonus ? (
        <BonusLine bonus={bonus} />
      ) : query.isError ? (
        <SectionError
          title={t('loadError')}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          className="py-3"
        />
      ) : (
        <Skeleton aria-hidden="true" className="h-11" />
      )}
      {pending && (
        <BonusPending
          pending={pending}
          name={t('vacancy.title')}
          showReason
          focusKey={`withdraw:${vacancy.id}`}
          onWithdraw={(trigger) =>
            withdrawal.decide(
              {
                action: 'withdraw',
                request: {
                  id: pending.id,
                  summary: `${vacancy.title}: ${proposed(pending)}`,
                  needsScheme: false,
                  vacancyId: vacancy.id,
                },
              },
              trigger,
            )
          }
        />
      )}
      {editable && blocked ? (
        <DisabledReason reason={blocked} helper={false}>
          {button}
        </DisabledReason>
      ) : (
        editable && <div>{button}</div>
      )}
      {limit && <p className="text-muted-foreground text-sm">{limit}</p>}
      {bonus?.editing && (
        <LazyDialog
          open={open}
          failedMessage={t('loadError')}
          onFailed={() => setOpen(false)}
        >
          <VacancyBonusDialog
            vacancy={vacancy}
            bonus={bonus}
            request={!canChange}
            onClose={() => setOpen(false)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (buttonRef.current ?? headingRef.current)?.focus();
            }}
          />
        </LazyDialog>
      )}
      <BonusDecisionHost {...withdrawal} />
    </section>
  );
}
