import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import {
  SEGMENTED_GROUP_CLASS,
  SEGMENTED_ITEM_CLASS,
} from '@/components/ui/segmented-classes';
import { cn } from '@/lib/utils';

const LINK_CLASS = cn(
  SEGMENTED_ITEM_CLASS,
  'focus-visible:ring-ring inline-flex min-w-24 items-center justify-center whitespace-nowrap outline-none focus-visible:ring-2',
);
const CURRENT_CLASS =
  'border-border bg-surface text-link dark:bg-primary-subtle';

export async function CandidatesViewSwitch({
  current,
}: {
  current: 'table' | 'board';
}) {
  const t = await getTranslations('candidates.board.switch');
  const item = (view: 'table' | 'board', href: string) => (
    <Link
      href={href}
      aria-current={current === view ? 'page' : undefined}
      className={cn(LINK_CLASS, current === view && CURRENT_CLASS)}
    >
      {t(view)}
    </Link>
  );
  return (
    <nav aria-label={t('label')} className="mb-4 flex">
      <div className={cn(SEGMENTED_GROUP_CLASS, 'w-fit')}>
        {item('table', '/candidates')}
        {item('board', '/candidates/board')}
      </div>
    </nav>
  );
}
