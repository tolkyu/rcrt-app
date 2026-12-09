import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

export function CandidateCardFrame({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const t = useTranslations('candidates.card');
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link
        href={href}
        prefetch={false}
        className="text-link focus-visible:ring-ring -ml-2 inline-flex min-h-11 items-center gap-2 self-start rounded-md px-2 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t('back')}
      </Link>
      {children}
    </div>
  );
}
