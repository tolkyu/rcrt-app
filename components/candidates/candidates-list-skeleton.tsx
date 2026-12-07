import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  CARD_PLACEHOLDER,
  CARDS_CLASS,
  PAGER_SLOT_CLASS,
  TABLE_CLASS,
  TABLE_ROW_PLACEHOLDER,
  TABLE_WRAPPER_CLASS,
  WIDE_CELL,
} from './candidates-list-geometry';
import { CandidatesTableHead } from './candidates-table-head';

function Line({ className }: { className: string }) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={cn('h-3 max-w-full', className)} />
    </div>
  );
}

function IdentityBar() {
  return (
    <div className="flex items-start gap-3">
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="min-w-0">
        <Line className="w-40" />
        <Line className="w-32" />
      </div>
    </div>
  );
}

function ChipBar() {
  return <Skeleton className="h-5.5 w-20 rounded-sm" />;
}

function ApplicationBars() {
  return (
    <div className="flex flex-col gap-2">
      {['w-32', 'w-24'].map((width) => (
        <div key={width} className="flex items-center gap-2">
          <ChipBar />
          <Skeleton className={cn('h-3 max-w-full', width)} />
        </div>
      ))}
    </div>
  );
}

function MetaLines() {
  return (
    <div className="flex flex-col gap-1">
      {['w-3/5', 'w-2/5', 'w-1/2'].map((width) => (
        <div key={width} className="flex h-4 items-center">
          <Skeleton className={cn('h-3 max-w-full', width)} />
        </div>
      ))}
    </div>
  );
}

export function CandidatesListSkeleton({ count = 8 }: { count?: number }) {
  const t = useTranslations('states');
  const placeholders = Array.from({ length: count }, (_, index) => index);
  return (
    <>
      <div
        aria-busy="true"
        data-slot="candidates-list-skeleton"
        className="skeleton-delayed"
      >
        <p role="status" className="sr-only">
          {t('loading')}
        </p>
        <div aria-hidden="true" className={TABLE_WRAPPER_CLASS}>
          <table className={TABLE_CLASS}>
            <CandidatesTableHead />
            <tbody>
              {placeholders.map((placeholder) => (
                <tr
                  key={placeholder}
                  className={cn(
                    'border-border border-b align-top',
                    TABLE_ROW_PLACEHOLDER,
                  )}
                >
                  <td className="px-4 py-3">
                    <IdentityBar />
                  </td>
                  <td className="px-4 py-3">
                    <ApplicationBars />
                  </td>
                  <td className="px-4 py-3">
                    <Line className="w-28" />
                  </td>
                  <td className={cn('px-4 py-3', WIDE_CELL)}>
                    <Line className="w-16" />
                  </td>
                  <td className={cn('px-4 py-3', WIDE_CELL)}>
                    <ChipBar />
                  </td>
                  <td className="px-4 py-3">
                    <Line className="w-20" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul aria-hidden="true" className={CARDS_CLASS}>
          {placeholders.map((placeholder) => (
            <li
              key={placeholder}
              className={cn('flex flex-col gap-3 px-4 py-3', CARD_PLACEHOLDER)}
            >
              <IdentityBar />
              <ApplicationBars />
              <MetaLines />
            </li>
          ))}
        </ul>
      </div>
      <div
        aria-hidden="true"
        data-slot="pager-slot"
        className={PAGER_SLOT_CLASS}
      />
    </>
  );
}
