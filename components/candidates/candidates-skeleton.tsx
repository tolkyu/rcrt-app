import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { CandidatesTableHead } from './candidates-table-head';

function Line({
  height,
  className,
}: {
  height: 'h-4' | 'h-5' | 'h-6';
  className: string;
}) {
  return (
    <div className={cn('flex items-center', height)}>
      <Skeleton className={cn('h-3 max-w-full', className)} />
    </div>
  );
}

function IdentityBar() {
  return (
    <div className="flex items-start gap-3">
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="min-w-0">
        <Line height="h-5" className="w-40" />
        <Line height="h-4" className="w-32" />
      </div>
    </div>
  );
}

function ChipBar() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Skeleton className="h-5.5 w-20 rounded-sm" />
      <Line height="h-4" className="w-32" />
    </div>
  );
}

/** Loading twin of `CandidatesList`: shares the real thead, paddings and avatar box so content replaces it without a shift. */
export function CandidatesSkeleton({ count = 8 }: { count?: number }) {
  const t = useTranslations('states');
  const rows = Array.from({ length: count }, (_, index) => index);
  return (
    <div
      role="status"
      data-slot="candidates-skeleton"
      className="skeleton-delayed"
    >
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden="true">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <CandidatesTableHead />
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row}
                  className="border-border border-b align-top last:border-0"
                >
                  <td className="px-4 py-3">
                    <IdentityBar />
                  </td>
                  <td className="px-4 py-3">
                    <ChipBar />
                  </td>
                  <td className="px-4 py-3">
                    <Line height="h-5" className="w-28" />
                  </td>
                  <td className="hidden px-4 py-3 xl:table-cell">
                    <Line height="h-5" className="w-16" />
                  </td>
                  <td className="hidden px-4 py-3 xl:table-cell">
                    <Skeleton className="h-5.5 w-20 rounded-sm" />
                  </td>
                  <td className="px-4 py-3">
                    <Line height="h-5" className="w-20" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-border divide-y md:hidden">
          {rows.map((row) => (
            <li key={row} className="flex flex-col gap-3 p-4">
              <IdentityBar />
              <ChipBar />
              <Line height="h-5" className="w-2/3" />
              <Line height="h-4" className="w-1/3" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
